-- Μητρώο τηλεοράσεων: κάθε TV δηλώνει μόνη της DUID/MAC/IP/μοντέλο όταν ανοίγει η εφαρμογή,
-- και η διαχείριση την αντιστοιχίζει σε δωμάτιο (χωρίς PIN στην τηλεόραση).
create table if not exists public.screen_devices (
  device_hash text primary key,                 -- sha256 του DUID (ή 'mac:<mac>' για προκαταχώριση)
  mac text, ip text, model text, label text,
  room_id bigint references public.rooms(id) on delete set null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz
);
alter table public.screen_devices enable row level security;
create unique index if not exists screen_devices_mac_idx on public.screen_devices (lower(mac)) where mac is not null;

create or replace function public.screen_norm_mac(p text) returns text language sql immutable as $$
  select nullif(lower(regexp_replace(coalesce(p, ''), '[^0-9a-fA-F]', '', 'g')), '')
$$;

-- Νέο token για συσκευή→δωμάτιο (οι παλιές συνδέσεις της ίδιας συσκευής ανακαλούνται).
create or replace function public.screen_issue(p_room bigint, p_dev text) returns text
language plpgsql security definer set search_path to '' as $$
declare v_token text;
begin
  update public.room_screens set revoked_at = now() where device_hash = p_dev and revoked_at is null;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.room_screens (token_hash, room_id, last_seen, device_hash)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_room, now(), p_dev);
  return v_token;
end $$;
revoke all on function public.screen_issue(bigint, text) from public, anon, authenticated;

-- Η τηλεόραση «χαιρετά» σε κάθε άνοιγμα. Αν έχει δωμάτιο, παίρνει token.
create or replace function public.screen_hello(p_device text, p_mac text default null, p_ip text default null, p_model text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_dev text; v_mac text; v_room bigint; v_pre text; v_paired bigint;
begin
  if length(coalesce(p_device, '')) < 8 then return jsonb_build_object('assigned', false); end if;
  v_dev := encode(extensions.digest('splendour-screen:' || p_device, 'sha256'), 'hex');
  v_mac := public.screen_norm_mac(p_mac);
  if not exists (select 1 from public.screen_devices where device_hash = v_dev) then
    -- προκαταχώριση από τη διαχείριση με MAC → γίνεται αυτή η συσκευή
    select device_hash, room_id into v_pre, v_room from public.screen_devices
      where device_hash like 'mac:%' and lower(mac) = v_mac limit 1;
    if v_pre is not null then
      update public.screen_devices set device_hash = v_dev where device_hash = v_pre;
    else
      if v_mac is not null then update public.screen_devices set mac = null where lower(mac) = v_mac; end if;
      insert into public.screen_devices (device_hash, mac) values (v_dev, v_mac);
    end if;
  end if;
  update public.screen_devices set mac = coalesce(v_mac, mac), ip = left(p_ip, 64), model = left(p_model, 64), last_seen = now()
    where device_hash = v_dev returning room_id into v_room;
  if v_room is null then
    -- παλιά σύνδεση με PIN: τη γράφουμε στο μητρώο
    select room_id into v_paired from public.room_screens where device_hash = v_dev and revoked_at is null order by created_at desc limit 1;
    if v_paired is not null then update public.screen_devices set room_id = v_paired where device_hash = v_dev; v_room := v_paired; end if;
  end if;
  if v_room is null then
    return jsonb_build_object('assigned', false, 'mac', v_mac, 'ip', p_ip);
  end if;
  return jsonb_build_object('assigned', true, 'token', public.screen_issue(v_room, v_dev));
end $$;

-- Η σύνδεση με PIN γράφει και στο μητρώο.
create or replace function public.screen_pair_dev(p_room text, p_pin text, p_device text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_token text; v_dev text; v_room bigint;
begin
  v_token := public.screen_pair(p_room, p_pin);
  if v_token is null then return null; end if;
  if length(coalesce(p_device, '')) >= 8 then
    v_dev := encode(extensions.digest('splendour-screen:' || p_device, 'sha256'), 'hex');
    select room_id into v_room from public.room_screens where token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex');
    update public.room_screens set revoked_at = now() where device_hash = v_dev and revoked_at is null;
    update public.room_screens set device_hash = v_dev where token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex');
    insert into public.screen_devices (device_hash, room_id, last_seen) values (v_dev, v_room, now())
      on conflict (device_hash) do update set room_id = excluded.room_id, last_seen = now();
  end if;
  return v_token;
end $$;

-- Επανασύνδεση χωρίς αλλαγή πρωτεύοντος κλειδιού (για σωστό συγχρονισμό με τον τοπικό server).
create or replace function public.screen_resume(p_device text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_dev text; v_room bigint;
begin
  if length(coalesce(p_device, '')) < 8 then return null; end if;
  v_dev := encode(extensions.digest('splendour-screen:' || p_device, 'sha256'), 'hex');
  select room_id into v_room from public.screen_devices where device_hash = v_dev;
  if v_room is null then
    select room_id into v_room from public.room_screens where device_hash = v_dev and revoked_at is null order by created_at desc limit 1;
  end if;
  if v_room is null then return null; end if;
  return public.screen_issue(v_room, v_dev);
end $$;

-- Διαχείριση
create or replace function public.admin_screen_devices() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.device_hash, 'mac', d.mac, 'ip', d.ip, 'model', d.model, 'label', d.label,
      'room_id', d.room_id, 'room', r.number, 'first_seen', d.first_seen, 'last_seen', d.last_seen,
      'pending', d.device_hash like 'mac:%')
    order by r.number nulls first, d.last_seen desc nulls last)
    from public.screen_devices d left join public.rooms r on r.id = d.room_id), '[]'::jsonb);
end $$;

create or replace function public.admin_screen_assign(p_id text, p_room bigint) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  update public.screen_devices set room_id = p_room where device_hash = p_id;
  if not found then raise exception 'Η συσκευή δεν βρέθηκε'; end if;
  -- η τηλεόραση παίρνει νέο token για το νέο δωμάτιο στο επόμενο άνοιγμα
  update public.room_screens set revoked_at = now() where device_hash = p_id and revoked_at is null;
end $$;

create or replace function public.admin_screen_add(p_mac text, p_room bigint, p_label text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare v_mac text := public.screen_norm_mac(p_mac);
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  if v_mac is null or length(v_mac) <> 12 then raise exception 'Μη έγκυρη MAC (π.χ. 64:1C:AE:12:34:56)'; end if;
  if exists (select 1 from public.screen_devices where lower(mac) = v_mac) then
    update public.screen_devices set room_id = p_room, label = coalesce(p_label, label) where lower(mac) = v_mac;
    update public.room_screens set revoked_at = now() where revoked_at is null
      and device_hash = (select device_hash from public.screen_devices where lower(mac) = v_mac);
  else
    insert into public.screen_devices (device_hash, mac, room_id, label) values ('mac:' || v_mac, v_mac, p_room, p_label);
  end if;
end $$;

create or replace function public.admin_screen_remove(p_id text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  update public.room_screens set revoked_at = now() where device_hash = p_id and revoked_at is null;
  delete from public.screen_devices where device_hash = p_id;
end $$;

revoke all on function public.screen_hello(text, text, text, text) from public;
grant execute on function public.screen_hello(text, text, text, text) to anon, authenticated;
grant execute on function public.screen_resume(text) to anon, authenticated;
grant execute on function public.screen_pair_dev(text, text, text) to anon, authenticated;
revoke all on function public.admin_screen_devices() from public, anon;
revoke all on function public.admin_screen_assign(text, bigint) from public, anon;
revoke all on function public.admin_screen_add(text, bigint, text) from public, anon;
revoke all on function public.admin_screen_remove(text) from public, anon;
grant execute on function public.admin_screen_devices() to authenticated;
grant execute on function public.admin_screen_assign(text, bigint) to authenticated;
grant execute on function public.admin_screen_add(text, bigint, text) to authenticated;
grant execute on function public.admin_screen_remove(text) to authenticated;
select public.sync_install_triggers();

-- «Αποσύνδεση» δωματίου: βγάζει και τις τηλεοράσεις του από την αντιστοίχιση.
create or replace function public.admin_tablet_unpair(p_room bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  update public.tablets set token_hash = null, pairing_code = null, pairing_expires = null, paired_at = null
  where room_id = p_room;
  update public.room_screens set revoked_at = now() where room_id = p_room and revoked_at is null;
  update public.screen_devices set room_id = null where room_id = p_room;
end $$;

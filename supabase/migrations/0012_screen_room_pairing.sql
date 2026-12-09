-- Σύνδεση τηλεόρασης / tablet με αριθμό δωματίου + PIN εγκατάστασης.
-- Ο PIN είναι ένας για όλο το ξενοδοχείο, τον ξέρει μόνο το προσωπικό και κρατάμε μόνο το hash του.
-- Κάθε δωμάτιο μπορεί να έχει πολλές οθόνες (τηλεόραση + tablet) χωρίς να «πετάει» η μία την άλλη.

create table if not exists public.screen_config (
  id int primary key default 1 check (id = 1),
  pin_hash text
);
insert into public.screen_config (id) values (1) on conflict do nothing;
alter table public.screen_config enable row level security;   -- καμία πολιτική: μόνο μέσω των συναρτήσεων

create table if not exists public.room_screens (
  token_hash text primary key,
  room_id bigint not null references public.rooms(id),
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  revoked_at timestamptz
);
create index if not exists room_screens_room on public.room_screens(room_id);
alter table public.room_screens enable row level security;
create policy "room_screens: admin read" on public.room_screens for select to authenticated using ((select public.is_admin()));

create table if not exists public.screen_pair_failures (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
create index if not exists screen_pair_failures_at on public.screen_pair_failures(at);
alter table public.screen_pair_failures enable row level security;

-- Ο διαχειριστής ορίζει τον PIN (4–8 ψηφία).
create or replace function public.admin_set_screen_pin(p_pin text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then raise exception 'Ο PIN πρέπει να είναι 4 έως 8 ψηφία'; end if;
  update public.screen_config set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')) where id = 1;
end $$;

create or replace function public.admin_screen_pin_set() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() and (select pin_hash is not null from public.screen_config where id = 1)
$$;

-- Σύνδεση οθόνης. Λάθος στοιχεία: επιστρέφει null (ώστε να μείνει καταγεγραμμένη η αποτυχία).
create or replace function public.screen_pair(p_room text, p_pin text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_room bigint; v_hash text; v_token text;
begin
  if (select count(*) from public.screen_pair_failures where at > now() - interval '15 minutes') >= 10 then
    raise exception 'ERR_LOCKED';
  end if;
  select pin_hash into v_hash from public.screen_config where id = 1;
  if v_hash is null then raise exception 'ERR_NO_PIN'; end if;
  select id into v_room from public.rooms
  where lower(trim(number)) = lower(trim(coalesce(p_room, ''))) and active;
  if v_room is null or extensions.crypt(coalesce(p_pin, ''), v_hash) <> v_hash then
    insert into public.screen_pair_failures default values;
    return null;
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.room_screens (token_hash, room_id, last_seen)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_room, now());
  return v_token;
end $$;

-- Αναγνώριση συσκευής: tablet (παλιός τρόπος), οθόνη δωματίου ή πελάτης από QR.
create or replace function public.tablet_room(p_token text) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare v_room bigint; v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex'); v_s record;
begin
  select room_id into v_room from public.tablets where token_hash = v_hash;
  if found then return v_room; end if;
  select room_id into v_room from public.room_screens where token_hash = v_hash and revoked_at is null;
  if found then
    update public.room_screens set last_seen = now() where token_hash = v_hash and (last_seen is null or last_seen < now() - interval '5 minutes');
    return v_room;
  end if;
  select s.room_id, s.reservation_id into v_s from public.guest_sessions s
  join public.reservations r on r.id = s.reservation_id
  where s.token_hash = v_hash and r.status = 'checked_in' and r.room_id = s.room_id;
  if not found then raise exception 'ERR_TABLET'; end if;
  update public.guest_sessions set last_seen = now() where token_hash = v_hash and last_seen < now() - interval '5 minutes';
  return v_s.room_id;
end $$;

-- «Αποσύνδεση» δωματίου: φεύγουν και οι οθόνες του.
create or replace function public.admin_tablet_unpair(p_room bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  update public.tablets set token_hash = null, pairing_code = null, pairing_expires = null, paired_at = null
  where room_id = p_room;
  update public.room_screens set revoked_at = now() where room_id = p_room and revoked_at is null;
end $$;

revoke all on function public.admin_set_screen_pin(text), public.admin_screen_pin_set(), public.screen_pair(text, text) from public;
grant execute on function public.screen_pair(text, text) to anon, authenticated;
grant execute on function public.admin_set_screen_pin(text), public.admin_screen_pin_set() to authenticated;

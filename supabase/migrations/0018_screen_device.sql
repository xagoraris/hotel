-- Η τηλεόραση μένει δεμένη με το δωμάτιο μέσω του μοναδικού κωδικού της (DUID),
-- ώστε να μη ζητάει ξανά δωμάτιο/PIN μετά από σβήσιμο, επανεκκίνηση ή καθάρισμα δεδομένων.
alter table public.room_screens add column if not exists device_hash text;
create index if not exists room_screens_device_idx on public.room_screens (device_hash) where revoked_at is null;

create or replace function public.screen_pair_dev(p_room text, p_pin text, p_device text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_token text; v_dev text;
begin
  v_token := public.screen_pair(p_room, p_pin);
  if v_token is null then return null; end if;
  if length(coalesce(p_device, '')) >= 8 then
    v_dev := encode(extensions.digest('splendour-screen:' || p_device, 'sha256'), 'hex');
    update public.room_screens set revoked_at = now()
      where device_hash = v_dev and revoked_at is null;
    update public.room_screens set device_hash = v_dev
      where token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex');
  end if;
  return v_token;
end $$;

-- Επανασύνδεση: νέο token για την ίδια (μη ανακληθείσα) σύνδεση της συσκευής.
create or replace function public.screen_resume(p_device text)
returns text language plpgsql security definer set search_path to '' as $$
declare v_token text; v_dev text; v_old text;
begin
  if length(coalesce(p_device, '')) < 8 then return null; end if;
  v_dev := encode(extensions.digest('splendour-screen:' || p_device, 'sha256'), 'hex');
  select token_hash into v_old from public.room_screens
    where device_hash = v_dev and revoked_at is null order by created_at desc limit 1;
  if v_old is null then return null; end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.room_screens set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'), last_seen = now()
    where token_hash = v_old;
  return v_token;
end $$;

revoke all on function public.screen_pair_dev(text, text, text) from public;
revoke all on function public.screen_resume(text) from public;
grant execute on function public.screen_pair_dev(text, text, text) to anon, authenticated;
grant execute on function public.screen_resume(text) to anon, authenticated;

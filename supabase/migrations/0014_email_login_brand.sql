-- 1) Σύνδεση πελάτη από QR με το email της κράτησης (ή επώνυμο / λέξη ονόματος / κωδικό κράτησης).
-- 2) Ταυτότητα Splendour (χρώματα, λογότυπο, φωτογραφίες από splendoursantorini.com, στο /img/brand).
create or replace function public.guest_login(p_qr text, p_secret text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_room bigint; v_res record; v_token text; v_secret text := trim(coalesce(p_secret, '')); v_ok boolean;
begin
  select id into v_room from public.rooms where qr_code = upper(trim(coalesce(p_qr, ''))) and active;
  if not found then raise exception 'ERR_QR'; end if;
  if (select count(*) from public.guest_login_failures where room_id = v_room and at > now() - interval '15 minutes') >= 8 then
    raise exception 'ERR_LOCKED';
  end if;
  select r.id, r.code, g.last_name, g.first_name, g.email into v_res
  from public.reservations r join public.guests g on g.id = r.guest_id
  where r.room_id = v_room and r.status = 'checked_in'
  order by r.check_in desc limit 1;
  if not found then raise exception 'ERR_NO_GUEST'; end if;
  v_ok := length(v_secret) >= 2 and (
       (position('@' in v_secret) > 0 and lower(v_secret) = lower(trim(coalesce(v_res.email, ''))))
    or public.norm_name(v_secret) = public.norm_name(v_res.last_name)
    or upper(replace(v_secret, ' ', '')) = v_res.code
    or (length(public.norm_name(v_secret)) >= 3 and exists (
          select 1 from regexp_split_to_table(coalesce(v_res.first_name, '') || ' ' || coalesce(v_res.last_name, ''), '\s+') w
          where public.norm_name(w) = public.norm_name(v_secret))));
  if not v_ok then
    insert into public.guest_login_failures (room_id) values (v_room);
    return null;
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.guest_sessions (token_hash, reservation_id, room_id)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_res.id, v_room);
  return v_token;
end $$;

update public.settings set
  hotel_name = 'Splendour Hotel & Suites', address = 'Firostefani, Santorini 84700', phone = '+30 22860 21604',
  email = 'reception@splendoursantorini.com',
  welcome_el = 'Καλώς ήρθατε στο Splendour Hotel & Suites, πάνω από το Αιγαίο, ανάμεσα σε Φηρά και Ημεροβίγλι.',
  welcome_en = 'Welcome to Splendour Hotel & Suites, above the Aegean Sea between Fira and Imerovigli.',
  cover_image_url = 'https://hotel-azure-nu.vercel.app/img/brand/cover-pool.jpg',
  logo_url = 'https://hotel-azure-nu.vercel.app/img/brand/logo-white.png',
  brand_color = '#222221', accent_color = '#2a7fa6'
where id = 1;
update public.services set image_url = 'https://hotel-azure-nu.vercel.app/img/brand/restaurant.jpg' where kind = 'restaurant' and image_url is null;
update public.services set image_url = 'https://hotel-azure-nu.vercel.app/img/brand/yacht.jpg' where kind = 'yachting' and image_url is null;

-- Εισαγωγή κρατήσεων από το Hotelizer (αναφορά «Accommodations: Active» σε Excel).
-- Το Hotelizer μένει η «αλήθεια»: κάθε νέα εισαγωγή ενημερώνει τις ίδιες κρατήσεις, δεν φτιάχνει διπλές.

alter table public.room_types add column if not exists code text;
create unique index if not exists room_types_code on public.room_types(code) where code is not null;

create or replace function public.admin_import_hotelizer(p_rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  x jsonb;
  n jsonb := jsonb_build_object('inserted', 0, 'updated', 0, 'unchanged', 0, 'old', 0, 'no_room', 0,
                                'rooms_created', 0, 'types_created', 0, 'errors', 0);
  errs jsonb := '[]'::jsonb;
  v_type bigint; v_room bigint; v_guest bigint; v_ex record; v_id bigint;
  v_status text; v_src text; v_ci date; v_co date; v_name text; v_first text; v_last text;
  v_adults int; v_children int; v_total numeric;
  bump text;
begin
  if not public.is_admin() then raise exception 'Δεν έχεις πρόσβαση'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Λάθος μορφή δεδομένων'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Πάρα πολλές γραμμές (όριο 20.000)'; end if;

  for x in select value from jsonb_array_elements(p_rows) loop
    begin
      v_ci := (x->>'arrival')::date;
      v_co := (x->>'departure')::date;
      if v_ci is null or v_co is null or v_co <= v_ci or coalesce(x->>'key', '') = '' then
        raise exception 'Λείπουν ημερομηνίες ή στοιχεία κράτησης';
      end if;

      v_status := case lower(trim(coalesce(x->>'status', '')))
        when 'in house' then 'checked_in' when 'checked out' then 'checked_out'
        when 'cancelled' then 'cancelled' when 'canceled' then 'cancelled'
        when 'no show' then 'no_show' when 'no-show' then 'no_show'
        when 'unconfirmed' then 'pending' when 'pending' then 'pending'
        else 'confirmed' end;

      select id, status, guest_id, room_id, room_type_id, check_in, check_out into v_ex
      from public.reservations where channel = 'hotelizer' and external_id = x->>'key';

      -- Παλιές διαμονές: μόνο ενημέρωση αν τις έχουμε ήδη.
      if v_ex.id is null and v_co < current_date - 1 then
        n := jsonb_set(n, '{old}', to_jsonb((n->>'old')::int + 1)); continue;
      end if;

      -- Τύπος δωματίου με τον κωδικό του Hotelizer.
      v_type := null;
      if coalesce(trim(x->>'type'), '') <> '' then
        select id into v_type from public.room_types where code = upper(trim(x->>'type'));
        if v_type is null then
          insert into public.room_types (name, code, capacity)
          values (upper(trim(x->>'type')), upper(trim(x->>'type')),
                  least(20, greatest(2, coalesce((x->>'adults')::int, 2) + coalesce((x->>'children')::int, 0))))
          returning id into v_type;
          n := jsonb_set(n, '{types_created}', to_jsonb((n->>'types_created')::int + 1));
        end if;
      end if;
      v_type := coalesce(v_type, v_ex.room_type_id, (select id from public.room_types order by sort, id limit 1));
      if v_type is null then raise exception 'Δεν υπάρχει τύπος δωματίου'; end if;

      -- Δωμάτιο με τον αριθμό του Hotelizer.
      v_room := null;
      if coalesce(trim(x->>'room'), '') <> '' then
        select id into v_room from public.rooms where lower(number) = lower(trim(x->>'room'));
        if v_room is null then
          insert into public.rooms (number, room_type_id) values (trim(x->>'room'), v_type) returning id into v_room;
          n := jsonb_set(n, '{rooms_created}', to_jsonb((n->>'rooms_created')::int + 1));
        end if;
      end if;

      -- Check-in / check-out χωρίς δωμάτιο δεν γίνεται: μένει «επιβεβαιωμένη» ή παραλείπεται.
      if v_status in ('checked_in', 'checked_out') and v_room is null then
        n := jsonb_set(n, '{no_room}', to_jsonb((n->>'no_room')::int + 1));
        if v_status = 'checked_out' and v_ex.id is null then continue; end if;
        if v_status = 'checked_in' then v_status := 'confirmed'; else v_status := v_ex.status; end if;
        v_room := v_ex.room_id;
      end if;

      v_src := case when x->>'source' ilike '%booking%' then 'booking' when x->>'source' ilike '%airbnb%' then 'airbnb'
                    when x->>'source' ilike '%expedia%' then 'expedia'
                    when x->>'source' ilike any (array['%phone%', '%τηλ%']) then 'phone'
                    when x->>'source' ilike any (array['%mail%']) then 'email'
                    when x->>'source' ilike any (array['%direct%', '%walk%', '%reception%', '%front desk%']) then 'direct'
                    when x->>'source' ilike any (array['%website%', '%webhotelier%', '%booking engine%']) then 'online'
                    else 'other' end;

      -- Όνομα: το Hotelizer το δίνει σε ένα πεδίο, συνήθως «ΕΠΩΝΥΜΟ ΟΝΟΜΑ».
      v_name := regexp_replace(trim(coalesce(x->>'guest', '')), '\s+', ' ', 'g');
      if v_name = '' then v_name := coalesce(nullif(trim(x->>'title'), ''), '—'); end if;
      v_last := split_part(v_name, ' ', 1);
      v_first := coalesce(nullif(trim(substr(v_name, length(v_last) + 1)), ''), '—');

      v_adults := least(20, greatest(1, coalesce((x->>'adults')::int, 2)));
      v_children := least(20, greatest(0, coalesce((x->>'children')::int, 0)));
      v_total := greatest(0, coalesce((x->>'total')::numeric, 0));

      if v_ex.id is null then
        insert into public.guests (first_name, last_name, email) values (v_first, v_last, nullif(lower(trim(x->>'email')), '')) returning id into v_guest;
        begin
          insert into public.reservations (guest_id, room_type_id, room_id, check_in, check_out, adults, children, status, source,
                                           total_price, channel, external_id, ota_code, notes,
                                           checked_in_at, checked_out_at)
          values (v_guest, v_type, v_room, v_ci, v_co, v_adults, v_children, v_status, v_src, v_total, 'hotelizer', x->>'key',
                  nullif(trim(x->>'source'), ''), nullif(trim(x->>'title'), ''),
                  case when v_status in ('checked_in', 'checked_out') then now() end,
                  case when v_status = 'checked_out' then now() end)
          returning id into v_id;
        exception when exclusion_violation then
          -- Το δωμάτιο είναι πιασμένο εκείνες τις μέρες από άλλη κράτηση της εφαρμογής.
          raise exception 'Το δωμάτιο % είναι ήδη κρατημένο %–% από άλλη κράτηση', x->>'room', v_ci, v_co;
        end;
        n := jsonb_set(n, '{inserted}', to_jsonb((n->>'inserted')::int + 1));
      else
        update public.guests set first_name = v_first, last_name = v_last, email = coalesce(nullif(lower(trim(x->>'email')), ''), email)
        where id = v_ex.guest_id and (first_name, last_name, email) is distinct from (v_first, v_last, coalesce(nullif(lower(trim(x->>'email')), ''), email));
        begin
          update public.reservations set
            room_type_id = v_type, room_id = v_room, check_in = v_ci, check_out = v_co,
            adults = v_adults, children = v_children, status = v_status, source = v_src, total_price = v_total,
            ota_code = nullif(trim(x->>'source'), ''),
            checked_in_at = case when v_status in ('checked_in', 'checked_out') then coalesce(checked_in_at, now()) else checked_in_at end,
            checked_out_at = case when v_status = 'checked_out' then coalesce(checked_out_at, now()) else checked_out_at end
          where id = v_ex.id
            and (room_type_id, room_id, check_in, check_out, adults, children, status, source, total_price)
                is distinct from (v_type, v_room, v_ci, v_co, v_adults, v_children, v_status, v_src, v_total);
        exception when exclusion_violation then
          raise exception 'Το δωμάτιο % είναι ήδη κρατημένο %–% από άλλη κράτηση', x->>'room', v_ci, v_co;
        end;
        bump := case when found then 'updated' else 'unchanged' end;
        n := jsonb_set(n, array[bump], to_jsonb((n->>bump)::int + 1));
      end if;
    exception when others then
      n := jsonb_set(n, '{errors}', to_jsonb((n->>'errors')::int + 1));
      if jsonb_array_length(errs) < 30 then
        errs := errs || jsonb_build_object('row', coalesce(x->>'title', x->>'guest', '?'), 'error', sqlerrm);
      end if;
    end;
  end loop;
  return n || jsonb_build_object('error_list', errs);
end $$;

revoke all on function public.admin_import_hotelizer(jsonb) from public;
grant execute on function public.admin_import_hotelizer(jsonb) to authenticated;

-- Σύνδεση πελάτη από QR: δεκτό το επώνυμο, οποιαδήποτε λέξη του ονόματος (3+ γράμματα) ή ο κωδικός κράτησης.
-- (Το Hotelizer δίνει το όνομα σε ένα πεδίο, οπότε δεν ξέρουμε με βεβαιότητα ποιο είναι το επώνυμο.)
create or replace function public.guest_login(p_qr text, p_secret text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_room bigint; v_res record; v_token text; v_secret text := trim(coalesce(p_secret, '')); v_ok boolean;
begin
  select id into v_room from public.rooms where qr_code = upper(trim(coalesce(p_qr, ''))) and active;
  if not found then raise exception 'ERR_QR'; end if;
  if (select count(*) from public.guest_login_failures where room_id = v_room and at > now() - interval '15 minutes') >= 8 then
    raise exception 'ERR_LOCKED';
  end if;
  select r.id, r.code, g.last_name, g.first_name into v_res
  from public.reservations r join public.guests g on g.id = r.guest_id
  where r.room_id = v_room and r.status = 'checked_in'
  order by r.check_in desc limit 1;
  if not found then raise exception 'ERR_NO_GUEST'; end if;
  v_ok := length(v_secret) >= 2 and (
       public.norm_name(v_secret) = public.norm_name(v_res.last_name)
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

-- Υπηρεσία «Τραπέζι στο εστιατόριο» (κράτηση τραπεζιού από tablet / TV / κινητό).
insert into public.services (kind, name_el, name_en, description_el, description_en, price_unit, max_persons, sort)
select 'restaurant', 'Τραπέζι στο εστιατόριο', 'Table at the restaurant',
  'Κλείστε τραπέζι στο εστιατόριο του ξενοδοχείου. Θα σας επιβεβαιώσουμε τη διαθεσιμότητα.',
  'Book a table at the hotel restaurant. We will confirm availability.', 'on_request', 12, 10
where not exists (select 1 from public.services where kind = 'restaurant');

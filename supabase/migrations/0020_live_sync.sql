-- Συγχρονισμός με τη ζωντανή βάση: εκδόσεις που είχαν εφαρμοστεί απευθείας (billing στο tablet_home,
-- paid/balance στην εισαγωγή Hotelizer), ώστε το setup.sql να φτιάχνει ακριβώς την ίδια βάση.

CREATE OR REPLACE FUNCTION public.tablet_home(p_token text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_room bigint; v_res bigint;
begin
  v_room := public.tablet_room(p_token);
  update public.tablets set last_seen = now()
  where room_id = v_room and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  v_res := public.tablet_reservation(v_room);
  return json_build_object(
    'room', (select number from public.rooms where id = v_room),
    'hotel', (select json_build_object('name', hotel_name, 'address', address, 'phone', phone, 'email', email,
               'check_in_time', check_in_time, 'check_out_time', check_out_time,
               'welcome_el', welcome_el, 'welcome_en', welcome_en, 'wifi_name', wifi_name, 'wifi_password', wifi_password,
               'cover_image_url', cover_image_url, 'brand_color', brand_color, 'accent_color', accent_color, 'logo_url', logo_url)
              from public.settings where id = 1),
    'guest', (select json_build_object('first_name', g.first_name, 'last_name', g.last_name, 'check_out', r.check_out)
              from public.reservations r join public.guests g on g.id = r.guest_id where r.id = v_res),
    'sections', coalesce((select json_agg(s order by s.sort, s.id) from
              (select id, icon, title_el, title_en, body_el, body_en, sort from public.info_sections where active) s), '[]'::json),
    'services', coalesce((select json_agg(s order by s.sort, s.id) from
              (select id, kind, slug, name_el, name_en, description_el, description_en, image_url, gallery, duration_el, duration_en,
                      price, price_unit, max_persons, sort
               from public.services where active) s), '[]'::json),
    'billing', (select json_build_object(
                  'stay', r.total_price, 'paid', r.paid, 'extras', r.extras,
                  'balance', coalesce(r.hz_balance, greatest(0, r.total_price - r.paid)) ,
                  'from_pms', r.channel = 'hotelizer', 'hz_balance_known', r.hz_balance is not null,
                  'charges', coalesce((select json_agg(json_build_object('description', c.description, 'amount', c.amount, 'at', c.created_at) order by c.created_at)
                                       from public.reservation_charges c where c.reservation_id = r.id), '[]'::json))
              from public.reservations r where r.id = v_res),
    'requests', coalesce((select json_agg(q order by q.created_at desc) from
              (select q.id, q.service_id, s.name_el, s.name_en, q.request_date, q.request_time, q.persons, q.status, q.price, q.created_at
               from public.service_requests q join public.services s on s.id = q.service_id
               where v_res is not null and q.reservation_id = v_res) q), '[]'::json),
    'dining', coalesce((select json_agg(o order by o.sort, o.id) from (
              select mo.id, mo.name_el, mo.name_en, mo.icon, mo.hours_el, mo.hours_en, mo.description_el, mo.description_en,
                     mo.accepts_orders, mo.deliver_room, mo.deliver_pool, mo.sort,
                     coalesce((select json_agg(c order by c.sort, c.id) from (
                       select mc.id, mc.name_el, mc.name_en, mc.sort,
                              coalesce((select json_agg(i order by i.sort, i.id) from (
                                select mi.id, mi.name_el, mi.name_en, mi.description_el, mi.description_en, mi.price, mi.image_url,
                                       mi.allergens, mi.tags, mi.available, mi.sort
                                from public.menu_items mi where mi.category_id = mc.id and mi.active) i), '[]'::json) as items
                       from public.menu_categories mc where mc.outlet_id = mo.id and mc.active) c), '[]'::json) as categories
              from public.menu_outlets mo where mo.active) o), '[]'::json),
    'orders', coalesce((select json_agg(x order by x.created_at desc) from (
              select o.id, o.outlet_id, mo.name_el as outlet_el, mo.name_en as outlet_en, o.deliver_to, o.location, o.total,
                     o.charge_to_room, o.status, o.created_at,
                     (select json_agg(json_build_object('name_el', oi.name_el, 'name_en', oi.name_en, 'qty', oi.qty) order by oi.id)
                      from public.order_items oi where oi.order_id = o.id) as items
              from public.orders o join public.menu_outlets mo on mo.id = o.outlet_id
              where v_res is not null and o.reservation_id = v_res) x), '[]'::json)
  );
end $function$
;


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
      if x ? 'paid' or x ? 'balance' then
        update public.reservations set
          paid = coalesce(greatest(0, (x->>'paid')::numeric), paid),
          hz_balance = coalesce((x->>'balance')::numeric, hz_balance)
        where channel = 'hotelizer' and external_id = x->>'key';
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

-- Καθαρισμός παλιών αλλαγών συγχρονισμού κάθε νύχτα (όπως στη ζωντανή βάση).
select cron.schedule('sync-prune', '17 4 * * *', $cron$ select public.sync_prune(); $cron$);

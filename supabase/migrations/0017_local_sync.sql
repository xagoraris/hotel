-- Τοπικός server ξενοδοχείου: ροή αλλαγών cloud → τοπικός και εφαρμογή αλλαγών τοπικός → cloud.
-- Ο τοπικός server πιστοποιείται με ένα μυστικό κλειδί (κρατάμε μόνο το hash του) και καλεί μόνο τις sync_* συναρτήσεις.

create table if not exists public.sync_keys (
  id int primary key default 1 check (id = 1),
  key_hash text not null
);
alter table public.sync_keys enable row level security;

create table if not exists public.sync_changes (
  id bigint generated always as identity primary key,
  tbl text not null,
  op text not null,            -- I / U / D
  pk jsonb not null,
  row jsonb,
  at timestamptz not null default now()
);
create index if not exists sync_changes_at on public.sync_changes(at);
alter table public.sync_changes enable row level security;

-- Καταγραφή κάθε αλλαγής (τα ονόματα των στηλών του πρωτεύοντος κλειδιού δίνονται ως ορίσματα του trigger).
create or replace function public.sync_capture() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_row jsonb; v_pk jsonb;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  select jsonb_object_agg(c, v_row -> c) into v_pk from unnest(tg_argv) c;
  insert into public.sync_changes (tbl, op, pk, row)
  values (tg_table_name, left(tg_op, 1), v_pk, case when tg_op = 'DELETE' then null else v_row end);
  return null;
end $$;

-- Βάζει το trigger καταγραφής σε όλους τους πίνακες του public (εκτός από τους sync_*). Ξανατρέχει με ασφάλεια.
create or replace function public.sync_install_triggers() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_pk text; n int := 0;
begin
  for r in select c.oid, c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname = 'public' and c.relkind = 'r' and c.relname not like 'sync\_%' loop
    select string_agg(quote_literal(a.attname), ', ' order by array_position(i.indkey::int[], a.attnum::int)) into v_pk
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = r.oid and i.indisprimary;
    if v_pk is null then continue; end if;
    execute format('drop trigger if exists zz_sync_capture on public.%I', r.relname);
    execute format('create trigger zz_sync_capture after insert or update or delete on public.%I for each row execute function public.sync_capture(%s)', r.relname, v_pk);
    n := n + 1;
  end loop;
  return n;
end $$;
select public.sync_install_triggers();

create or replace function public.sync_check(p_key text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.sync_keys where id = 1 and key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex')) then
    raise exception 'ERR_SYNC_KEY';
  end if;
end $$;

-- Τελευταίος αριθμός αλλαγής (για συνεπές αρχικό αντίγραφο).
create or replace function public.sync_head(p_key text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.sync_check(p_key);
  return coalesce((select max(id) from public.sync_changes), 0);
end $$;

-- Αλλαγές μετά από έναν αριθμό.
create or replace function public.sync_pull(p_key text, p_after bigint, p_limit int default 1000) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.sync_check(p_key);
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from (
    select id, tbl, op, pk, row from public.sync_changes where id > p_after order by id limit least(greatest(p_limit, 1), 5000)) c), '[]'::jsonb);
end $$;

-- Σελίδα από έναν πίνακα (για το αρχικό αντίγραφο).
create or replace function public.sync_snapshot(p_key text, p_tbl text, p_offset int, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_oid oid; v_order text; v_out jsonb;
begin
  perform public.sync_check(p_key);
  select c.oid into v_oid from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind = 'r' and c.relname = p_tbl and c.relname not like 'sync\_%';
  if v_oid is null then raise exception 'ERR_TABLE'; end if;
  select string_agg(quote_ident(a.attname), ', ') into v_order
  from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
  where i.indrelid = v_oid and i.indisprimary;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from public.%I order by %s offset %s limit %s) t',
                 p_tbl, coalesce(v_order, '1'), greatest(p_offset, 0), least(greatest(p_limit, 1), 5000)) into v_out;
  return v_out;
end $$;

-- Χρήστες προσωπικού (μόνο id και email, για τα foreign keys του τοπικού).
create or replace function public.sync_users(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.sync_check(p_key);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email)) from auth.users), '[]'::jsonb);
end $$;

-- Περιγραφή του σχήματος (πίνακες, περιορισμοί, συναρτήσεις, triggers, πολιτικές) για να το στήσει ο τοπικός.
create or replace function public.sync_schema(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.sync_check(p_key);
  select jsonb_build_object(
    'tables', (select jsonb_agg(jsonb_build_object(
        'name', c.relname, 'rls', c.relrowsecurity,
        'columns', (select jsonb_agg(jsonb_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
                       'notnull', a.attnotnull, 'identity', a.attidentity,
                       'default', case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end,
                       'generated', case when a.attgenerated <> '' then pg_get_expr(d.adbin, d.adrelid) end) order by a.attnum)
                    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)) order by c.relname)
      from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind = 'r' and c.relname not like 'sync\_%'),
    'constraints', (select jsonb_agg(jsonb_build_object('tbl', c.relname, 'name', k.conname, 'type', k.contype, 'def', pg_get_constraintdef(k.oid))
        order by case k.contype when 'p' then 0 when 'u' then 1 when 'c' then 2 when 'x' then 3 else 4 end, c.relname)
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relname not like 'sync\_%' and k.contype in ('p','u','c','f','x')),
    'indexes', (select jsonb_agg(pg_get_indexdef(i.indexrelid))
      from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relname not like 'sync\_%'
        and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)),
    'functions', (select jsonb_agg(jsonb_build_object('sig', p.oid::regprocedure::text, 'def', pg_get_functiondef(p.oid),
        'grants', (select jsonb_agg(distinct r.rolname) from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                   join pg_roles r on r.oid = x.grantee where x.privilege_type = 'EXECUTE' and r.rolname in ('anon','authenticated','service_role')),
        'public', exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0)))
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public' and p.prokind = 'f' and p.proname not like 'sync\_%'),
    'triggers', (select jsonb_agg(jsonb_build_object('tbl', c.relname, 'name', t.tgname, 'def', pg_get_triggerdef(t.oid)))
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and not t.tgisinternal and t.tgname <> 'zz_sync_capture'),
    'policies', (select jsonb_agg(jsonb_build_object('tbl', tablename, 'name', policyname, 'permissive', permissive, 'roles', roles,
                   'cmd', cmd, 'qual', qual, 'check', with_check))
      from pg_policies where schemaname = 'public' and tablename not like 'sync\_%')
  ) into v;
  return v;
end $$;

-- Εφαρμογή αλλαγών που έγιναν στον τοπικό όσο δεν υπήρχε internet.
-- p_ops: [{tbl, op: I|U|D, pk, row}]. Γραμμές με id >= 10^12 είναι τοπικές: παίρνουν νέο id στο cloud
-- και οι αναφορές σε αυτές (foreign keys) μεταφράζονται με το p_map {πίνακας: {τοπικό id: id cloud}}.
create or replace function public.sync_apply(p_key text, p_ops jsonb, p_map jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  base constant numeric := 1000000000000;
  o jsonb; v_tbl text; v_oid oid; v_row jsonb; v_pk jsonb; fk record; v_val text; v_local text; v_new text;
  v_cols text; v_set text; v_where text; v_pkcols text[]; v_ident text; v_conf text;
  v_map jsonb := coalesce(p_map, '{}'::jsonb); v_errs jsonb := '[]'::jsonb; v_done int := 0; n int := 0;
begin
  perform public.sync_check(p_key);
  for o in select value from jsonb_array_elements(p_ops) loop
    n := n + 1;
    begin
      v_tbl := o->>'tbl';
      select c.oid into v_oid from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relkind = 'r' and c.relname = v_tbl and c.relname not like 'sync\_%';
      if v_oid is null then raise exception 'ERR_TABLE %', v_tbl; end if;
      v_row := coalesce(o->'row', '{}'::jsonb);
      v_pk := coalesce(o->'pk', '{}'::jsonb);
      select array_agg(a.attname::text order by a.attnum) into v_pkcols
      from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = v_oid and i.indisprimary;
      select a.attname into v_ident from pg_attribute a where a.attrelid = v_oid and a.attidentity <> '' limit 1;

      -- Μετάφραση foreign keys προς τοπικές γραμμές.
      for fk in select a.attname::text as col, r.relname::text as ref
                from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
                join pg_class r on r.oid = k.confrelid
                where k.conrelid = v_oid and k.contype = 'f' and array_length(k.conkey, 1) = 1 loop
        v_val := v_row ->> fk.col;
        if v_val ~ '^[0-9]+$' and v_val::numeric >= base then
          v_new := v_map -> fk.ref ->> v_val;
          if v_new is null then raise exception 'ERR_MAP %.% %', v_tbl, fk.col, v_val; end if;
          v_row := jsonb_set(v_row, array[fk.col], to_jsonb(v_new::bigint));
        end if;
      end loop;
      -- Το ίδιο το κλειδί, αν είναι τοπικό id που έχει ήδη σταλεί.
      if v_ident is not null and (v_pk ->> v_ident) ~ '^[0-9]+$' and (v_pk ->> v_ident)::numeric >= base and v_map -> v_tbl ? (v_pk ->> v_ident) then
        v_pk := jsonb_set(v_pk, array[v_ident], to_jsonb((v_map -> v_tbl ->> (v_pk ->> v_ident))::bigint));
        v_row := jsonb_set(v_row, array[v_ident], v_pk -> v_ident);
      end if;
      select string_agg(format('%I = %L', k, v_pk ->> k), ' and ') into v_where from jsonb_object_keys(v_pk) k;

      if o->>'op' = 'I' and v_ident is not null and (v_row ->> v_ident) ~ '^[0-9]+$' and (v_row ->> v_ident)::numeric >= base then
        v_local := v_row ->> v_ident;
        v_row := v_row - v_ident;
        select string_agg(quote_ident(a.attname), ', ') into v_cols from pg_attribute a
        where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and v_row ? a.attname;
        execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning %I::text',
                       v_tbl, v_cols, v_cols, v_tbl, v_ident) using v_row into v_new;
        v_map := jsonb_set(v_map, array[v_tbl], coalesce(v_map -> v_tbl, '{}'::jsonb) || jsonb_build_object(v_local, v_new::bigint));
      elsif o->>'op' in ('I', 'U') then
        select string_agg(quote_ident(a.attname), ', '),
               string_agg(format('%I = excluded.%I', a.attname, a.attname), ', ') filter (where not (a.attname = any(v_pkcols)))
          into v_cols, v_set
        from pg_attribute a where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and v_row ? a.attname
          and (a.attidentity = '' or a.attname = any(v_pkcols));
        v_conf := (select string_agg(quote_ident(x), ', ') from unnest(v_pkcols) x);
        execute format('insert into public.%I (%s) %s select %s from jsonb_populate_record(null::public.%I, $1) on conflict (%s) do %s',
                       v_tbl, v_cols, case when v_ident is not null and v_ident = any(v_pkcols) then 'overriding system value' else '' end,
                       v_cols, v_tbl, v_conf, case when v_set is null then 'nothing' else 'update set ' || v_set end) using v_row;
      elsif o->>'op' = 'D' then
        if v_where is not null then execute format('delete from public.%I where %s', v_tbl, v_where); end if;
      end if;
      v_done := v_done + 1;
    exception when others then
      v_errs := v_errs || jsonb_build_object('n', n, 'tbl', v_tbl, 'op', o->>'op', 'pk', o->'pk', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'map', v_map, 'errors', v_errs);
end $$;

-- Καθαρισμός παλιών αλλαγών (ο τοπικός τις παίρνει μέσα σε δευτερόλεπτα· κρατάμε 7 ημέρες για μεγάλες διακοπές).
create or replace function public.sync_prune() returns void
language sql security definer set search_path = '' as $$
  delete from public.sync_changes where at < now() - interval '7 days';
$$;

revoke all on function public.sync_capture(), public.sync_install_triggers(), public.sync_check(text), public.sync_head(text),
  public.sync_pull(text, bigint, int), public.sync_snapshot(text, text, int, int), public.sync_users(text), public.sync_schema(text),
  public.sync_apply(text, jsonb, jsonb), public.sync_prune() from public, anon, authenticated;
grant execute on function public.sync_head(text), public.sync_pull(text, bigint, int), public.sync_snapshot(text, text, int, int),
  public.sync_users(text), public.sync_schema(text), public.sync_apply(text, jsonb, jsonb) to anon, authenticated;

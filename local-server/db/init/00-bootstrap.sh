#!/bin/sh
# Πρώτη εκκίνηση της τοπικής βάσης: ρόλοι, σχήματα και «κενές» εκδοχές όσων υπάρχουν μόνο στο cloud.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password '${AUTHENTICATOR_PASSWORD}';
grant anon, authenticated, service_role to authenticator;

alter database ${POSTGRES_DB} set search_path = "\$user", public, extensions;

create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
create extension if not exists btree_gist schema extensions;
create extension if not exists unaccent schema extensions;
create extension if not exists "uuid-ossp" schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;

-- Ελάχιστο auth (οι λογαριασμοί του προσωπικού έρχονται από το cloud· η σύνδεση επαληθεύεται από τον gateway).
create schema if not exists auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create function auth.jwt() returns jsonb language sql stable as \$\$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb \$\$;
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(auth.jwt() ->> 'sub', '')::uuid \$\$;
create function auth.role() returns text language sql stable as \$\$ select auth.jwt() ->> 'role' \$\$;
create function auth.email() returns text language sql stable as \$\$ select auth.jwt() ->> 'email' \$\$;
grant usage on schema auth to anon, authenticated, service_role;
grant select on auth.users to authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Λειτουργίες που υπάρχουν μόνο στο cloud (cron, http, vault): εδώ δεν κάνουν τίποτα.
create schema if not exists net;
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language sql as \$\$ select 0::bigint \$\$;
create function net.http_get(url text, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language sql as \$\$ select 0::bigint \$\$;
create schema if not exists cron;
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as \$\$ select 0::bigint \$\$;
create function cron.unschedule(job_name text) returns boolean language sql as \$\$ select true \$\$;
create schema if not exists vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as \$\$
  insert into vault.secrets (name, secret) values (new_name, new_secret) returning id \$\$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null) returns void language sql as \$\$
  update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name) where id = secret_id \$\$;

-- Κατάσταση συγχρονισμού και αλλαγές που έγιναν τοπικά όσο δεν υπήρχε internet.
create schema if not exists sync;
create table sync.state (k text primary key, v jsonb);
create table sync.outbox (id bigint generated always as identity primary key, tbl text not null, op text not null, pk jsonb not null, row jsonb, at timestamptz not null default now());
create function sync.capture() returns trigger language plpgsql security definer set search_path = pg_catalog as \$\$
declare v_row jsonb; v_pk jsonb;
begin
  -- Μόνο αλλαγές που έκανε η εφαρμογή· όσες προκύπτουν από άλλα triggers θα τις ξαναφτιάξει το cloud.
  if pg_trigger_depth() > 1 then return null; end if;
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  select jsonb_object_agg(c, v_row -> c) into v_pk from unnest(tg_argv) c;
  insert into sync.outbox (tbl, op, pk, row) values (tg_table_name, left(tg_op, 1), v_pk, case when tg_op = 'DELETE' then null else v_row end);
  return null;
end \$\$;
grant usage on schema sync to anon, authenticated, service_role;
grant insert on sync.outbox to anon, authenticated, service_role;
SQL

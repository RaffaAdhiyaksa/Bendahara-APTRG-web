import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

export const BASE = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322";
export const TEST_DB = "aptrg_test";

/** Database uji terpisah di Postgres lokal. Skema auth dan storage memakai tiruan minimal dari Supabase. */
export default async function setup() {
  const admin = new pg.Client(`${BASE}/postgres`);
  await admin.connect();
  await admin.query(`drop database if exists ${TEST_DB} with (force)`);
  await admin.query(`create database ${TEST_DB}`);
  await admin.end();
  const db = new pg.Client(`${BASE}/${TEST_DB}`);
  await db.connect();
  await db.query(`
    create schema extensions; create extension pgcrypto with schema extensions;
    create schema auth; grant usage on schema auth to authenticated, service_role;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create schema storage;
    create table storage.objects (bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    grant usage on schema public to anon, authenticated, service_role;`);
  for (const f of readdirSync("supabase/migrations").sort()) await db.query(readFileSync(`supabase/migrations/${f}`, "utf8"));
  await db.end();
}

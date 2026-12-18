-- 0001 — core tables
-- Sumber: docs/Migration.md (AL-0002). Append-only: jangan edit setelah dijalankan.

create extension if not exists pgcrypto with schema extensions;

create type public.session_status as enum ('draft','open','closed');

create table public.vote_sessions (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  title       text not null,
  question    text not null,
  status      public.session_status not null default 'draft',
  is_test     boolean not null default false,
  total_votes int not null default 0 check (total_votes >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.vote_options (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.vote_sessions(id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9_-]{2,30}$'),
  label       text not null,
  description text,
  sort_order  int not null default 0,
  unique (session_id, key),
  unique (id, session_id)
);

create table public.votes (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null,
  option_id    uuid not null,
  voter_token  uuid not null,
  is_simulated boolean not null default false,
  created_at   timestamptz not null default now(),
  constraint votes_option_fk foreign key (option_id, session_id)
    references public.vote_options (id, session_id) on delete cascade,
  constraint votes_one_per_device unique (session_id, voter_token)
);
create index votes_session_option_idx on public.votes (session_id, option_id);

create table public.admin_config (
  id              int primary key check (id = 1),
  passphrase_hash text not null
);

create table public.admin_actions (
  id         bigint generated always as identity primary key,
  action     text not null,
  session_id uuid,
  payload    jsonb,
  created_at timestamptz not null default now()
);

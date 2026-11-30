-- Client Detail Tracker — database setup.
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Change 'brand2d.com' below if your team's email domain is different.

create or replace function public.is_agency() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') ilike '%@brand2d.com'
$$;

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text default '#888888',
  created_at timestamptz default now()
);

create table if not exists public.rules (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  role text not null check (role in ('copy','design','cs','all')),
  category text,
  text text not null,
  why text,
  source text,
  job_types text[] not null default '{}',
  auto_check jsonb,
  created_at timestamptz default now()
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  job_type text not null,
  title text not null,
  due date,
  owner text,
  approver text,
  backup_approver text,
  formats text[] not null default '{}',
  status text not null default 'open',
  created_by text,
  created_at timestamptz default now()
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  role text not null,
  kind text,
  text text not null,
  why text,
  format text,
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  text text not null,
  added_by text,
  created_at timestamptz default now()
);

-- Only signed-in people with an agency email can read or change anything.
do $$
declare t text;
begin
  foreach t in array array['clients','rules','jobs','items','feedback'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists agency_all on public.%I', t);
    execute format('create policy agency_all on public.%I for all to authenticated using (public.is_agency()) with check (public.is_agency())', t);
  end loop;
end $$;

-- Live updates: everyone sees ticks as they happen.
do $$
declare t text;
begin
  foreach t in array array['clients','rules','jobs','items','feedback'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- Focusday: accounts and sync.
--
-- Paste this whole file into the Supabase SQL editor and press Run. It is safe
-- to run more than once.
--
-- Model: each task is one row. The app keeps the whole task as JSON in `data`
-- (the shape is src/model/task.ts in the app), so new task fields need no
-- migration. Sync is "newest change wins" per task, judged by the time the
-- change was made on the device (`client_updated_at`). `updated_at` is set by
-- the server and is what devices use to ask "what changed since I last looked".
-- Deleting a task keeps a row with `deleted = true` so other devices learn
-- about the delete.
--
-- Sharing is not built yet. `task_members` is here so that co-responsibles can
-- later be real accounts: a member can already read a task they are added to.

-- ---------------------------------------------------------------- tables

create table if not exists public.tasks (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  deleted boolean not null default false,
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists tasks_owner_updated_idx on public.tasks (owner_id, updated_at);

create table if not exists public.task_members (
  task_id text not null references public.tasks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'co_responsible' check (role in ('co_responsible', 'viewer')),
  done boolean not null default false,
  added_at timestamptz not null default now(),
  primary key (task_id, user_id)
);

create index if not exists task_members_user_idx on public.task_members (user_id);

create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null,
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- newest change wins

-- Runs before every insert and update. Stamps the server time, keeps the owner
-- fixed, and ignores an update that is older than what is already stored (a
-- device that was offline for a while sending a stale copy).
create or replace function public.sync_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.client_updated_at < old.client_updated_at then
      return old;
    end if;
    if tg_table_name = 'tasks' then
      new.owner_id := old.owner_id;
    else
      new.user_id := old.user_id;
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists tasks_sync_guard on public.tasks;
create trigger tasks_sync_guard
  before insert or update on public.tasks
  for each row execute function public.sync_guard();

drop trigger if exists user_settings_sync_guard on public.user_settings;
create trigger user_settings_sync_guard
  before insert or update on public.user_settings
  for each row execute function public.sync_guard();

-- ---------------------------------------------------------------- helpers for the rules

-- These read the tables without row level security, so the rules below do not
-- call each other in a loop.
create or replace function public.owns_task(p_task_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tasks t where t.id = p_task_id and t.owner_id = auth.uid());
$$;

create or replace function public.is_task_member(p_task_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.task_members m where m.task_id = p_task_id and m.user_id = auth.uid());
$$;

revoke all on function public.owns_task(text) from public;
revoke all on function public.is_task_member(text) from public;
grant execute on function public.owns_task(text) to authenticated;
grant execute on function public.is_task_member(text) to authenticated;

-- ---------------------------------------------------------------- row level security

alter table public.tasks enable row level security;
alter table public.task_members enable row level security;
alter table public.user_settings enable row level security;

revoke all on public.tasks, public.task_members, public.user_settings from anon;
grant select, insert, update, delete on public.tasks, public.task_members, public.user_settings to authenticated;

-- Tasks: the owner does everything; a member can read.
drop policy if exists "tasks: owner or member reads" on public.tasks;
create policy "tasks: owner or member reads" on public.tasks
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_task_member(id));

drop policy if exists "tasks: owner inserts" on public.tasks;
create policy "tasks: owner inserts" on public.tasks
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "tasks: owner updates" on public.tasks;
create policy "tasks: owner updates" on public.tasks
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "tasks: owner deletes" on public.tasks;
create policy "tasks: owner deletes" on public.tasks
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Members: the task's owner adds and removes people; people see their own
-- memberships and the owner sees everyone on the task.
drop policy if exists "members: read" on public.task_members;
create policy "members: read" on public.task_members
  for select to authenticated
  using (user_id = (select auth.uid()) or public.owns_task(task_id));

drop policy if exists "members: owner adds" on public.task_members;
create policy "members: owner adds" on public.task_members
  for insert to authenticated
  with check (public.owns_task(task_id));

drop policy if exists "members: owner or self updates" on public.task_members;
create policy "members: owner or self updates" on public.task_members
  for update to authenticated
  using (user_id = (select auth.uid()) or public.owns_task(task_id))
  with check (user_id = (select auth.uid()) or public.owns_task(task_id));

drop policy if exists "members: owner or self removes" on public.task_members;
create policy "members: owner or self removes" on public.task_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.owns_task(task_id));

-- Settings: each person only their own row.
drop policy if exists "settings: own row" on public.user_settings;
create policy "settings: own row" on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- live updates

-- Lets an open app hear about changes made on another device right away.
-- Row level security still applies to what each person receives.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
      alter publication supabase_realtime add table public.tasks;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'user_settings') then
      alter publication supabase_realtime add table public.user_settings;
    end if;
  end if;
end;
$$;

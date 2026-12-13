-- Relay: shifts and the entries logged during them.
-- One owner per row; supervisors read only their own workspace in this version.

create table public.shifts (
  id           text primary key,
  owner_id     text not null default auth.uid(),
  area         text not null,
  shift_label  text not null,
  technician   text,
  started_at   timestamptz not null,
  ended_at     timestamptz,
  created_at   timestamptz not null default now()
);

create index shifts_owner_started_idx on public.shifts (owner_id, started_at desc);

alter table public.shifts enable row level security;

create policy "shifts_select_own" on public.shifts for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "shifts_insert_own" on public.shifts for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "shifts_update_own" on public.shifts for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "shifts_delete_own" on public.shifts for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.shifts to authenticated;

create table public.entries (
  id            text primary key,
  owner_id      text not null default auth.uid(),
  shift_id      text not null references public.shifts (id) on delete cascade,
  body          text not null,
  kind          text not null default 'issue'
                check (kind in ('issue', 'change', 'safety', 'quality', 'note')),
  equipment     text,
  station       text,
  symptom       text,
  action_taken  text,
  status        text not null default 'open'
                check (status in ('open', 'monitoring', 'closed')),
  severity      integer not null default 1 check (severity between 1 and 3),
  tags          text[] not null default '{}',
  resolution    text,
  occurred_at   timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create index entries_owner_occurred_idx on public.entries (owner_id, occurred_at desc);
create index entries_shift_idx on public.entries (shift_id);

alter table public.entries enable row level security;

create policy "entries_select_own" on public.entries for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "entries_insert_own" on public.entries for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "entries_update_own" on public.entries for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "entries_delete_own" on public.entries for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.entries to authenticated;

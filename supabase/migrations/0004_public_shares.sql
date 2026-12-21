-- Phase 9: public share links for verified briefs (/s/<token>). Spec: docs/STORAGE_DESIGN.md §9,
-- docs/API_CONTRACT.md §16. Idempotent: safe to re-run. No seed data, no secrets.
--
-- Saved articles ("Xem sau") reuse public.collections / public.collection_articles from 0001_init.sql.
-- Their RLS was audited for Phase 9 and needs no change: a user may attach only a shared article
-- (owner_id IS NULL) or their own article, and only to a collection they own (STORAGE_DESIGN §6).
--
-- This migration adds no policy or grant on public.runs: anonymous readers only ever see the
-- scrubbed payload copied into shared_runs at share time.

create table if not exists public.shared_runs (
    token      text primary key check (token ~ '^[A-Za-z0-9_-]{32}$'),   -- secrets.token_urlsafe(24)
    run_id     text not null unique references public.runs (run_id) on delete cascade,
    owner_id   uuid not null references auth.users (id) on delete cascade,
    payload    jsonb not null check (jsonb_typeof(payload) = 'object'),  -- services share projection, no private fields
    created_at timestamptz not null default now()
);
comment on table public.shared_runs is
    'Capability links to a scrubbed copy of a completed, verified user run. Deleting the row revokes the link.';

create index if not exists shared_runs_owner_idx on public.shared_runs (owner_id);

alter table public.shared_runs enable row level security;

-- Supabase grants new public tables to anon by default; anon has no policy, and gets no privilege either.
revoke all on public.shared_runs from anon;
grant select, insert, delete on public.shared_runs to authenticated;
grant select on public.shared_runs to veribrief_reader;

-- Owner: read, create and revoke own links. No update policy: re-sharing after a revoke mints a new row.
drop policy if exists shared_runs_owner_select on public.shared_runs;
create policy shared_runs_owner_select on public.shared_runs for select to authenticated
    using (owner_id = (select auth.uid()));

drop policy if exists shared_runs_owner_insert on public.shared_runs;
create policy shared_runs_owner_insert on public.shared_runs for insert to authenticated
    with check (
        owner_id = (select auth.uid())
        and exists (select 1 from public.runs r
                    where r.run_id = shared_runs.run_id and r.owner_id = (select auth.uid()))
    );

drop policy if exists shared_runs_owner_delete on public.shared_runs;
create policy shared_runs_owner_delete on public.shared_runs for delete to authenticated
    using (owner_id = (select auth.uid()));

-- Anonymous reader role: the backend looks a link up by its token only (GET /api/share/{token}).
drop policy if exists shared_runs_reader_select on public.shared_runs;
create policy shared_runs_reader_select on public.shared_runs for select to veribrief_reader
    using (true);

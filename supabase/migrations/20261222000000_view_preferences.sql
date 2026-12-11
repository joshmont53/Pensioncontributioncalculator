-- FAT-184: the Cards / Table / Visual view each adviser last chose on each
-- tab of the workspace, so the tab opens that way next time.
--
-- One row per adviser per view key. Keys are dotted names chosen by the
-- screens (e.g. 'facts.income', 'drill.assets'). Written only by
-- set_view_preference, which stamps the database's clock.

create table public.view_preferences (
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  view_key    text not null constraint view_preferences_key_format check (view_key ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  view        text not null constraint view_preferences_view_known check (view in ('cards', 'table', 'visual')),
  updated_at  timestamptz not null default now(),
  primary key (owner_id, view_key)
);
comment on table public.view_preferences is 'The view (cards, table or visual) each adviser last chose on each workspace tab. Written by set_view_preference.';

alter table public.view_preferences enable row level security;
revoke all on public.view_preferences from anon;
create policy view_preferences_select_own on public.view_preferences
  for select to authenticated using (owner_id = (select auth.uid()));
create policy view_preferences_insert_own on public.view_preferences
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy view_preferences_update_own on public.view_preferences
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Saves the signed-in adviser's view for one tab. Runs as the caller, so
-- row-level security keeps it to their own rows.
create or replace function public.set_view_preference(p_view_key text, p_view text)
returns public.view_preferences
language sql
security invoker
set search_path = ''
as $$
  insert into public.view_preferences (view_key, view)
  values (p_view_key, p_view)
  on conflict (owner_id, view_key) do update set view = excluded.view, updated_at = now()
  returning *;
$$;
comment on function public.set_view_preference(text, text) is 'Saves the caller''s view (cards, table or visual) for one workspace tab.';
revoke execute on function public.set_view_preference(text, text) from public, anon;
grant execute on function public.set_view_preference(text, text) to authenticated;

-- FAT-152: when the adviser last opened each client, for the Clients table's
-- "Last opened" column and Home's "Recently opened" (FAT-156).
--
-- Kept in its own table, not on clients, so opening a client doesn't touch
-- clients.updated_at (shown as "Last updated"). One row per client, written
-- only by mark_client_opened, which stamps the database's clock.

create table public.client_opens (
  client_id       uuid primary key,
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  last_opened_at  timestamptz not null default now(),
  -- the client belongs to the same adviser; the row goes when the client does
  foreign key (client_id, owner_id) references public.clients (id, owner_id) on delete cascade
);
comment on table public.client_opens is 'When the adviser last opened each client. Written by mark_client_opened.';

create index client_opens_owner_idx on public.client_opens (owner_id, last_opened_at desc);

alter table public.client_opens enable row level security;
revoke all on public.client_opens from anon;
create policy client_opens_select_own on public.client_opens
  for select to authenticated using (owner_id = (select auth.uid()));
create policy client_opens_insert_own on public.client_opens
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy client_opens_update_own on public.client_opens
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Records that the signed-in adviser opened a client, now. Runs as the caller,
-- so row-level security and the foreign key keep it to their own clients.
create or replace function public.mark_client_opened(p_client_id uuid)
returns public.client_opens
language sql
security invoker
set search_path = ''
as $$
  insert into public.client_opens (client_id)
  values (p_client_id)
  on conflict (client_id) do update set last_opened_at = now()
  returning *;
$$;
comment on function public.mark_client_opened(uuid) is 'Stamps client_opens.last_opened_at with now() for one of the caller''s clients.';
revoke execute on function public.mark_client_opened(uuid) from public, anon;
grant execute on function public.mark_client_opened(uuid) to authenticated;

-- FAT-45: household rules that a single-row check constraint can't express.
--
--   people_max_two_clients               at most two current (not archived) clients per household;
--                                        the engine models a single person or a couple
--   relationships_one_current_partner    a person has at most one current spouse, civil partner
--                                        or cohabiting partner (no end date)
--   relationships_one_parent_child_per_pair
--                                        "Ann is the parent of Ben" is the same fact as "Ben is
--                                        the child of Ann", and contradicts "Ben is the parent of
--                                        Ann": only one parent/child row per pair of people
--
-- Each trigger raises check_violation (23514) with the rule name in the
-- message as `constraint "<name>"`, which the repository maps to a friendly
-- message (src/app/cashflow/data/errors.ts). The forms check the same rules
-- first (packages/core/src/cashflow/household.ts) so users rarely see these.
--
-- SECURITY INVOKER: they only see the caller's own rows (RLS), which is all
-- they need because both rows always belong to the same household.
-- A transaction-level advisory lock per household stops two concurrent saves
-- from each passing the check.

create or replace function public.check_people_max_two_clients()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.is_client and new.archived_at is null then
    perform pg_advisory_xact_lock(hashtextextended('household:' || new.client_id::text, 0));
    if (
      select count(*)
      from public.people p
      where p.client_id = new.client_id
        and p.id <> new.id
        and p.is_client
        and p.archived_at is null
    ) >= 2 then
      raise exception using
        errcode = 'check_violation',
        message = 'new row violates constraint "people_max_two_clients": a household can have at most two clients';
    end if;
  end if;
  return new;
end;
$$;

create trigger people_max_two_clients
  before insert or update of is_client, client_id, archived_at on public.people
  for each row execute function public.check_people_max_two_clients();

create or replace function public.check_relationship_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('household:' || new.client_id::text, 0));

  if new.relationship_type in ('spouse', 'civil_partner', 'cohabiting_partner') and new.end_date is null then
    if exists (
      select 1
      from public.relationships r
      where r.id <> new.id
        and r.client_id = new.client_id
        and r.relationship_type in ('spouse', 'civil_partner', 'cohabiting_partner')
        and r.end_date is null
        and (r.person_id in (new.person_id, new.related_person_id)
             or r.related_person_id in (new.person_id, new.related_person_id))
        -- an exact repeat (same couple, same type) is left to the unique index
        -- relationships_symmetric_once, whose message says "already recorded"
        and not (r.relationship_type = new.relationship_type
                 and least(r.person_id, r.related_person_id) = least(new.person_id, new.related_person_id)
                 and greatest(r.person_id, r.related_person_id) = greatest(new.person_id, new.related_person_id))
    ) then
      raise exception using
        errcode = 'check_violation',
        message = 'new row violates constraint "relationships_one_current_partner": a person can have only one current partner';
    end if;
  end if;

  if new.relationship_type in ('parent', 'child') then
    if exists (
      select 1
      from public.relationships r
      where r.id <> new.id
        and r.client_id = new.client_id
        and r.relationship_type in ('parent', 'child')
        and least(r.person_id, r.related_person_id) = least(new.person_id, new.related_person_id)
        and greatest(r.person_id, r.related_person_id) = greatest(new.person_id, new.related_person_id)
    ) then
      raise exception using
        errcode = 'check_violation',
        message = 'new row violates constraint "relationships_one_parent_child_per_pair": these two people already have a parent/child relationship';
    end if;
  end if;

  return new;
end;
$$;

create trigger relationships_rules
  before insert or update on public.relationships
  for each row execute function public.check_relationship_rules();

-- Trigger functions are only called by their triggers.
revoke execute on function public.check_people_max_two_clients() from public, anon, authenticated;
revoke execute on function public.check_relationship_rules() from public, anon, authenticated;

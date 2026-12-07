-- FAT-52: set or clear an override for a range of tax years in one step.
--
-- One setting has at most one override per level per year
-- (assumption_overrides_no_overlap). Changing some years inside an existing
-- override therefore means splitting it. These functions do that atomically:
--
--   set_assumption_override(...)    paint a value over [from, to]: existing
--                                   rows at this level are trimmed or split,
--                                   the new row inserted, and neighbours with
--                                   the same value and note joined back up.
--   clear_assumption_override(...)  remove this level's override for
--                                   [from, to] (back to the inherited value),
--                                   splitting rows that run past the range.
--
-- null from/to = no limit (stored as null; 2000 and 2100 internally).
-- security invoker: RLS applies, so only the caller's own rows are touched.

create or replace function public._paint_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint,
  p_set          boolean,
  p_value        numeric,
  p_note         text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  lo   int := coalesce(p_from, 2000);
  hi   int := coalesce(p_to, 2100);
  r         record;
  prev      record;
  have_prev boolean := false;
begin
  if lo > hi then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "assumption_overrides_years": the last year is before the first year';
  end if;

  -- 1. Cut the range out of this level's rows for the key.
  for r in
    select o.*, coalesce(o.from_tax_year, 2000) as rlo, coalesce(o.to_tax_year, 2100) as rhi
    from public.assumption_overrides o
    where o.scope = p_scope
      and o.case_id is not distinct from p_case_id
      and o.scenario_id is not distinct from p_scenario_id
      and o.key = p_key
      and coalesce(o.from_tax_year, 2000) <= hi
      and coalesce(o.to_tax_year, 2100) >= lo
    for update
  loop
    delete from public.assumption_overrides where id = r.id;
    if r.rlo < lo then
      insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note)
      values (r.scope, r.case_id, r.scenario_id, r.key, r.from_tax_year, (lo - 1)::smallint, r.value, r.note);
    end if;
    if r.rhi > hi then
      insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note)
      values (r.scope, r.case_id, r.scenario_id, r.key, (hi + 1)::smallint, r.to_tax_year, r.value, r.note);
    end if;
  end loop;

  if not p_set then
    return;
  end if;

  -- 2. The new value.
  insert into public.assumption_overrides (scope, case_id, scenario_id, key, from_tax_year, to_tax_year, value, note)
  values (p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, p_value, nullif(btrim(p_note), ''));

  -- 3. Join touching rows with the same value and note.
  for r in
    select o.*, coalesce(o.from_tax_year, 2000) as rlo, coalesce(o.to_tax_year, 2100) as rhi
    from public.assumption_overrides o
    where o.scope = p_scope
      and o.case_id is not distinct from p_case_id
      and o.scenario_id is not distinct from p_scenario_id
      and o.key = p_key
    order by coalesce(o.from_tax_year, 2000)
  loop
    -- (nested: prev's fields can't be read before it is first assigned)
    if have_prev then
      if prev.rhi + 1 = r.rlo and prev.value = r.value and prev.note is not distinct from r.note then
        delete from public.assumption_overrides where id = r.id;
        update public.assumption_overrides set to_tax_year = r.to_tax_year where id = prev.id;
        prev.rhi := r.rhi;
        prev.to_tax_year := r.to_tax_year;
        continue;
      end if;
    end if;
    prev := r;
    have_prev := true;
  end loop;
end;
$$;

create or replace function public.set_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint,
  p_value        numeric,
  p_note         text default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public._paint_assumption_override(p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, true, p_value, p_note);
$$;

create or replace function public.clear_assumption_override(
  p_scope        text,
  p_case_id      uuid,
  p_scenario_id  uuid,
  p_key          text,
  p_from         smallint,
  p_to           smallint
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select public._paint_assumption_override(p_scope, p_case_id, p_scenario_id, p_key, p_from, p_to, false, null, null);
$$;

comment on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text)
  is 'Sets a value for a range of tax years at one level, replacing (splitting) that level''s existing overrides for those years. Runs as the caller.';
comment on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint)
  is 'Removes one level''s override for a range of tax years (back to the inherited value), splitting rows that run past it. Runs as the caller.';

-- the shared worker: callable by signed-in users only (it runs as them, under RLS, like the wrappers)
revoke execute on function public._paint_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean, numeric, text) from public, anon;
grant execute on function public._paint_assumption_override(text, uuid, uuid, text, smallint, smallint, boolean, numeric, text) to authenticated;
revoke execute on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text) from public, anon;
revoke execute on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint) from public, anon;
grant execute on function public.set_assumption_override(text, uuid, uuid, text, smallint, smallint, numeric, text) to authenticated;
grant execute on function public.clear_assumption_override(text, uuid, uuid, text, smallint, smallint) to authenticated;

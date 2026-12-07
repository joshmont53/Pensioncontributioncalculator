-- FAT-68: a withdrawal plan with no age passed scenario_events_dc_withdrawal,
-- because a check that comes out null (unknown) counts as met. Each part is
-- now true or false.

alter table public.scenario_events drop constraint scenario_events_dc_withdrawal;
alter table public.scenario_events add constraint scenario_events_dc_withdrawal check (
  event_type not in ('dc_drawdown', 'dc_ufpls', 'dc_tfc_only')
  or (dc_pension_id is not null and state_pension_id is null and db_pension_id is null
      and trigger_kind is not distinct from 'age' and coalesce(trigger_value between 40 and 100, false)));

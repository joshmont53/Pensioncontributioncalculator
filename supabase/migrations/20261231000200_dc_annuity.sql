-- FAT-200: buy an annuity from a DC pension, a scenario decision on the pot
-- (scenario_events, event_type 'dc_annuity'). It names the pot and is bought
-- at the start of a tax year, given as the member's age (trigger_kind 'age',
-- 40 to 100) or the year itself ('tax_year', 2000 to 2100); at most one per
-- pot per scenario. params are checked by DcAnnuityParamsSchema (Zod) on save
-- and when the engine reads them. The rates come from the new annuity rate
-- settings (economic.annuityLevel55 … economic.annuityRising85), stored as
-- assumption overrides like every setting: no schema change for them.
-- clone_case and duplicate_scenario already copy every scenario event.

alter table public.scenario_events drop constraint scenario_events_event_type_check;
alter table public.scenario_events add constraint scenario_events_event_type_check
  check (event_type in ('defer_state_pension', 'take_db_pension', 'dc_drawdown', 'dc_ufpls', 'dc_tfc_only', 'dc_small_pot', 'investment_sale', 'property_sale', 'bond_withdrawal', 'investment_subscription', 'transfer', 'spending_change', 'liability_change', 'account_payment', 'bond_top_up', 'protection_change', 'asset_sale', 'dc_annuity'));

alter table public.scenario_events add constraint scenario_events_dc_annuity check (
  event_type <> 'dc_annuity'
  or (dc_pension_id is not null
      and state_pension_id is null and db_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and asset_id is null and target_asset_id is null and outgoing_id is null and liability_id is null and policy_id is null
      and ((trigger_kind = 'age' and coalesce(trigger_value between 40 and 100, false))
        or (trigger_kind = 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)))));

create unique index scenario_events_one_annuity on public.scenario_events (scenario_id, dc_pension_id) where event_type = 'dc_annuity';

comment on constraint scenario_events_dc_annuity on public.scenario_events is
  'An annuity bought from a DC pension (FAT-200): the pot, and an age (40 to 100) or a tax year (2000 to 2100).';

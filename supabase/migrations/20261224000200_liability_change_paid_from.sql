-- FAT-101: params are camelCase JSON, as every event type's (blockTransfer, endTaxYear): the check reads paidFrom, not
-- paid_from. Otherwise as in 20261224000100.

alter table public.scenario_events drop constraint scenario_events_liability_change;
alter table public.scenario_events add constraint scenario_events_liability_change check (
  event_type <> 'liability_change'
  or (liability_id is not null
      and state_pension_id is null and db_pension_id is null and dc_pension_id is null and investment_id is null and property_id is null and bond_id is null
      and asset_id is null and target_asset_id is null and outgoing_id is null
      and trigger_kind is not distinct from 'tax_year' and coalesce(trigger_value between 2000 and 2100, false)
      and coalesce(params->>'change' in ('pay_off', 'overpay', 'remortgage', 'move_with_home'), false)
      and (params->>'change' <> 'overpay' or coalesce(jsonb_typeof(params->'amount') = 'number' and (params->>'amount')::numeric > 0, false))
      and (params->>'change' <> 'remortgage' or coalesce(jsonb_typeof(params->'rate') = 'number' and (params->>'rate')::numeric between 0 and 1, false))
      and (params->>'change' not in ('pay_off', 'overpay') or coalesce(params->>'paidFrom' in ('cash', 'investments'), false))));

-- FAT-103: scenario_events_asset_only (FAT-173) let only a transfer name plans. A payment into an account or a bond
-- top-up names the plan it's paid into (target_asset_id), with no source plan (asset_id).

alter table public.scenario_events drop constraint scenario_events_asset_only;
alter table public.scenario_events add constraint scenario_events_asset_only check (
  (asset_id is null and target_asset_id is null) or event_type = 'transfer'
  or (event_type in ('account_payment', 'bond_top_up') and asset_id is null));

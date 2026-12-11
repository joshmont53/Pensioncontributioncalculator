-- FAT-174: transfers between investments, and between a cash ISA and an ISA. The FAT-173 transfer rules are extended:
-- ISA to ISA (a cash ISA too), Lifetime ISA to Lifetime ISA or ISA, GIA to GIA (params.method: in specie or in cash)
-- and GIA to ISA (Bed and ISA). The same pairs as transferKind() in packages/core/src/cashflow/transfers/investmentTransfers.ts.
-- Owners: GIA to GIA the same people and shares; Bed and ISA the ISA's owner is one of the GIA's; ISAs the same owner.
-- VCT, EIS and SEIS can't be transferred; cash to cash and bonds are FAT-175.

create or replace function public.check_transfer_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e    public.scenario_events;
  src  public.assets;
  tgt  public.assets;
  sw   text;
  tw   text;
  kind text;
begin
  select * into e from public.scenario_events where id = new.id;
  if not found or e.event_type <> 'transfer' then return null; end if;
  select * into src from public.assets where id = e.asset_id;
  select * into tgt from public.assets where id = e.target_asset_id;

  if exists (select 1 from public.dc_pension_details where asset_id = src.id)
     and exists (select 1 from public.dc_pension_details where asset_id = tgt.id) then
    -- FAT-173: DC pension to DC pension, of the same person
    if (select person_id from public.asset_ownership where asset_id = src.id limit 1)
       is distinct from (select person_id from public.asset_ownership where asset_id = tgt.id limit 1) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_pot_holder": a pension can only be transferred to another pension of the same person';
    end if;
  else
    -- FAT-174: each side's wrapper (an investment's, or a cash account: a cash ISA or not)
    sw := coalesce((select wrapper from public.investment_details where asset_id = src.id),
                   (select case when is_cash_isa then 'cash_isa' else 'cash' end from public.cash_details where asset_id = src.id));
    tw := coalesce((select wrapper from public.investment_details where asset_id = tgt.id),
                   (select case when is_cash_isa then 'cash_isa' else 'cash' end from public.cash_details where asset_id = tgt.id));
    kind := case
      when sw in ('isa', 'cash_isa') and tw in ('isa', 'cash_isa') then 'isa_to_isa'
      when sw = 'lisa' and tw = 'lisa' then 'lisa_to_lisa'
      when sw = 'lisa' and tw in ('isa', 'cash_isa') then 'lisa_to_isa'
      when sw = 'gia' and tw = 'gia' then 'gia_to_gia'
      when sw = 'gia' and tw = 'isa' then 'bed_and_isa'
    end;
    if kind is null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_kind": these plans can''t be transferred between';
    end if;
    if (kind = 'gia_to_gia' and (
          (select count(*) from public.asset_ownership where asset_id = src.id) <> (select count(*) from public.asset_ownership where asset_id = tgt.id)
          or exists (select 1 from public.asset_ownership s where s.asset_id = src.id and not exists (
            select 1 from public.asset_ownership t where t.asset_id = tgt.id and t.person_id = s.person_id and abs(t.share - s.share) < 0.000001))))
       or (kind = 'bed_and_isa' and not exists (
          select 1 from public.asset_ownership t join public.asset_ownership s on s.person_id = t.person_id
          where t.asset_id = tgt.id and s.asset_id = src.id))
       or (kind not in ('gia_to_gia', 'bed_and_isa') and (
          (select count(*) from public.asset_ownership where asset_id = src.id) <> 1
          or (select person_id from public.asset_ownership where asset_id = src.id limit 1)
             is distinct from (select person_id from public.asset_ownership where asset_id = tgt.id limit 1))) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_owners": the plans'' owners don''t allow this transfer';
    end if;
  end if;
  -- each plan is a case plan or this scenario's own (FAT-172)
  if (src.scenario_id is not null and src.scenario_id <> e.scenario_id) or (tgt.scenario_id is not null and tgt.scenario_id <> e.scenario_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_scenario": a transfer can only use the case''s plans and its scenario''s own';
  end if;
  -- a block transfer keeps protections only into a new plan
  if coalesce((e.params->>'blockTransfer')::boolean, false) and tgt.scenario_id is null then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "scenario_events_transfer_block": a block transfer must go into a new plan in the scenario';
  end if;
  return null;
end;
$$;

-- GIA to GIA: in specie (or null, the same) or in cash
alter table public.scenario_events add constraint scenario_events_transfer_method
  check (event_type <> 'transfer' or params->'method' is null or jsonb_typeof(params->'method') = 'null' or params->>'method' in ('in_specie', 'cash'));

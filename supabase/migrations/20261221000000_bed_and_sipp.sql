-- FAT-177: Bed and SIPP. A GIA can be transferred into a DC pension: enough of it is sold to make a net relief at source
-- contribution (transferKind() 'bed_and_sipp' in packages/core/src/cashflow/transfers/investmentTransfers.ts). The pot's
-- holder must own the GIA, alone or jointly; there's no method, segments or contributions following. Everything else in
-- the transfer rules is as FAT-175 left them.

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
  elsif exists (select 1 from public.dc_pension_details where asset_id = tgt.id) then
    -- FAT-177: a GIA into a DC pension, Bed and SIPP: a net contribution, made by the pot's holder, who owns the GIA
    if (select wrapper from public.investment_details where asset_id = src.id) is distinct from 'gia'
       or e.params->>'method' is not null or e.params->>'segments' is not null
       or coalesce((e.params->>'redirectContributions')::boolean, false) or coalesce((e.params->>'blockTransfer')::boolean, false) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_kind": these plans can''t be transferred between';
    end if;
    if not exists (select 1 from public.asset_ownership t join public.asset_ownership s on s.person_id = t.person_id
                   where t.asset_id = tgt.id and s.asset_id = src.id) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_owners": the plans'' owners don''t allow this transfer';
    end if;
  elsif exists (select 1 from public.bond_details where asset_id = src.id)
        or exists (select 1 from public.bond_details where asset_id = tgt.id) then
    -- FAT-175: bond to bond, always everything, surrendered or assigned to a spouse
    if not (exists (select 1 from public.bond_details where asset_id = src.id) and exists (select 1 from public.bond_details where asset_id = tgt.id))
       or coalesce(e.params->>'method', '') not in ('surrender', 'assign_to_spouse') then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_kind": these plans can''t be transferred between';
    end if;
    if e.params->>'amount' is distinct from 'all' then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_bond_all": a bond is transferred whole';
    end if;
    if e.params->>'method' = 'surrender' and (
         (select count(*) from public.asset_ownership where asset_id = src.id) <> (select count(*) from public.asset_ownership where asset_id = tgt.id)
         or exists (select 1 from public.asset_ownership s where s.asset_id = src.id and not exists (
           select 1 from public.asset_ownership t where t.asset_id = tgt.id and t.person_id = s.person_id and abs(t.share - s.share) < 0.000001))) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_owners": the plans'' owners don''t allow this transfer';
    end if;
    if e.params->>'method' = 'assign_to_spouse' and (
         (select count(*) from public.asset_ownership where asset_id = src.id) <> 1
         or (select count(*) from public.asset_ownership where asset_id = tgt.id) <> 1
         or (select person_id from public.asset_ownership where asset_id = src.id) = (select person_id from public.asset_ownership where asset_id = tgt.id)
         or not exists (select 1 from public.asset_ownership o join public.people p on p.id = o.person_id where o.asset_id = src.id and p.is_client)
         or not exists (select 1 from public.asset_ownership o join public.people p on p.id = o.person_id where o.asset_id = tgt.id and p.is_client)
         or tgt.scenario_id is distinct from e.scenario_id
         or exists (select 1 from public.bond_premiums where asset_id = tgt.id)
         or exists (select 1 from public.scenario_events x where x.event_type = 'transfer' and x.target_asset_id = tgt.id and x.id <> e.id)) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_assign": a bond is assigned from one client to a new bond of the other client''s in the scenario, with no premiums and nothing else transferred into it';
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
      when sw = 'cash' and tw = 'cash' then 'cash_to_cash'
      when sw = 'cash' and tw in ('isa', 'cash_isa') then 'cash_to_isa'
    end;
    if kind is null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "scenario_events_transfer_kind": these plans can''t be transferred between';
    end if;
    if (kind in ('gia_to_gia', 'cash_to_cash') and (
          (select count(*) from public.asset_ownership where asset_id = src.id) <> (select count(*) from public.asset_ownership where asset_id = tgt.id)
          or exists (select 1 from public.asset_ownership s where s.asset_id = src.id and not exists (
            select 1 from public.asset_ownership t where t.asset_id = tgt.id and t.person_id = s.person_id and abs(t.share - s.share) < 0.000001))))
       or (kind in ('bed_and_isa', 'cash_to_isa') and not exists (
          select 1 from public.asset_ownership t join public.asset_ownership s on s.person_id = t.person_id
          where t.asset_id = tgt.id and s.asset_id = src.id))
       or (kind not in ('gia_to_gia', 'cash_to_cash', 'bed_and_isa', 'cash_to_isa') and (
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

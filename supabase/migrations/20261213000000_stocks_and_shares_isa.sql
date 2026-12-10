-- FAT-167: stocks and shares ISAs, as investments alongside general investment
-- accounts (FAT-89). Agreed with the adviser on 2026-12-10 (moved from Phase 5 into
-- Phase 3j):
--
--   asset_types         + isa (category investment, growth from economic.investmentReturn)
--   investment_details  wrapper may be 'isa'. An ISA's base cost is saved as 0: its
--                       sales make no capital gain and its income isn't taxed.
--   check_asset_rules   an investment's details must match its type (the wrapper is
--                       the asset_type), and a stocks and shares ISA has exactly one
--                       owner, as a cash ISA does (FAT-73).
--
-- save_investment() already writes the wrapper as the asset type on create, and
-- leaves both alone on update (the type can't be changed once saved). clone_case
-- and duplicate_scenario copy the details and sales unchanged. Otherwise
-- check_asset_rules is unchanged from 20261212000000_investment_bonds.sql.

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('isa', 'investment', 'Stocks and shares ISA', 'economic.investmentReturn', 410);

alter table public.investment_details drop constraint investment_details_wrapper_check;
alter table public.investment_details add constraint investment_details_wrapper_check check (wrapper in ('gia', 'isa'));
comment on column public.investment_details.wrapper is 'The tax wrapper: gia (FAT-89) or isa, a stocks and shares ISA (FAT-167). Matches the asset''s type.';
comment on column public.investment_details.base_cost is 'The section 104 pool''s allowable cost on the valuation date (TCGA 1992 s104), for capital gains tax on sales; 0 for an ISA.';

create or replace function public.check_asset_rules()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  aid     uuid;
  a       public.assets;
  owners  integer;
  total   numeric;
  det     public.dc_pension_details;
  cash    public.cash_details;
  prop    public.property_details;
  bond    public.bond_details;
  inv     public.investment_details;
begin
  -- separate branches: a CASE expression reads both record fields, and an assets row has no asset_id
  if tg_table_name = 'assets' then
    aid := coalesce(new.id, old.id);
  else
    aid := coalesce(new.asset_id, old.asset_id);
  end if;
  select * into a from public.assets where id = aid;
  -- the asset itself was deleted (or cascaded): nothing to check
  if not found then
    return null;
  end if;

  select count(*), coalesce(sum(share), 0) into owners, total from public.asset_ownership where asset_id = aid;
  if total <> 1 then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "asset_ownership_total": an asset''s ownership shares must add up to 100 percent';
  end if;

  if a.category = 'pension' then
    if owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_pension_one_owner": a pension has exactly one owner';
    end if;
    select * into det from public.dc_pension_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_required": a pension needs its details';
    end if;
    if det.crystallised_value > a.current_value then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "dc_pension_details_crystallised": the crystallised amount is more than the value';
    end if;
  elsif a.category = 'cash' then
    select * into cash from public.cash_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_required": a cash account needs its details';
    end if;
    if a.growth_rate is not null or a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "cash_details_interest": a cash account''s interest rate is in its details, with no growth rate or charge';
    end if;
    if cash.is_cash_isa and owners <> 1 then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "asset_ownership_isa_one_owner": a cash ISA has exactly one owner';
    end if;
  elsif a.category = 'property' then
    select * into prop from public.property_details where asset_id = aid;
    if not found then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_required": a property needs its details';
    end if;
    if a.annual_charge is not null then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_no_charge": a property has no annual charge';
    end if;
    if prop.purchase_date is not null and prop.purchase_date > a.value_as_at then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_purchase_date": the purchase date can''t be after the valuation date';
    end if;
    if prop.joint_tenancy and (owners < 2 or (select max(x.share) - min(x.share) from public.asset_ownership x where x.asset_id = aid) > 0) then
      raise exception using errcode = 'check_violation',
        message = 'new row violates constraint "property_details_joint_tenancy": joint tenants own a property in equal shares, so it needs two or more owners with the same share';
    end if;
  elsif a.category = 'investment' then
    if a.asset_type in ('onshore_bond', 'offshore_bond') then
      select * into bond from public.bond_details where asset_id = aid;
      if not found then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_required": a bond needs its details';
      end if;
      if bond.wrapper <> a.asset_type then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_wrapper": a bond''s details must match its type';
      end if;
      if exists (select 1 from public.investment_details where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_only": a bond has bond details, not investment details';
      end if;
      if not exists (select 1 from public.bond_premiums where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_required": a bond needs at least one premium';
      end if;
      if exists (select 1 from public.bond_premiums where asset_id = aid and premium_date > a.value_as_at) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_premiums_date": a premium can''t be after the valuation date';
      end if;
    else
      select * into inv from public.investment_details where asset_id = aid;
      if not found then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "investment_details_required": an investment needs its details';
      end if;
      if inv.wrapper <> a.asset_type then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "investment_details_wrapper": an investment''s details must match its type';
      end if;
      if inv.wrapper = 'isa' and owners <> 1 then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "asset_ownership_isa_one_owner": a stocks and shares ISA has exactly one owner';
      end if;
      if exists (select 1 from public.bond_details where asset_id = aid) then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "bond_details_only": only a bond has bond details';
      end if;
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.check_asset_rules() from public, anon, authenticated;

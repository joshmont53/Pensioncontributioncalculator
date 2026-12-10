-- FAT-97: Lifetime ISAs, and contributions into them. Design:
-- docs/superpowers/specs/2026-12-10-lifetime-isa-design.md (agreed with the adviser, 10 Dec 2026).
--
--   asset_types         + lisa (category investment, growth from economic.investmentReturn)
--   investment_details  wrapper may be 'lisa'; base cost 0, as for an ISA
--   check_asset_rules   a Lifetime ISA has exactly one owner, as an ISA does
--   contributions       method personal_no_relief: paid by the client from their own net
--                       income, with no tax relief; for now only into a Lifetime ISA (Phase 4,
--                       FAT-103, widens it to ISAs and GIAs). The foreign key to
--                       dc_pension_details goes; contributions_check now checks what the asset
--                       is (contributions_asset_kind): a pension method into a DC pension,
--                       personal_no_relief into a Lifetime ISA. The (asset_id, case_id) key to
--                       assets still deletes them with the asset.
--
-- save_investment, clone_case and duplicate_scenario need no change: the wrapper is in the
-- details payload, clone_case maps contributions' asset_id through its asset map, and a
-- sale's reason is in its params. check_asset_rules is otherwise unchanged from
-- 20261213000000_stocks_and_shares_isa.sql; contributions_check from 20261208140000_gift_aid.sql.

insert into public.asset_types (code, category, label, default_growth_key, sort_order)
values ('lisa', 'investment', 'Lifetime ISA', 'economic.investmentReturn', 420);

alter table public.investment_details drop constraint investment_details_wrapper_check;
alter table public.investment_details add constraint investment_details_wrapper_check check (wrapper in ('gia', 'isa', 'lisa'));
comment on column public.investment_details.wrapper is 'The tax wrapper: gia (FAT-89), isa, a stocks and shares ISA (FAT-167), or lisa, a Lifetime ISA (FAT-97). Matches the asset''s type.';
comment on column public.investment_details.base_cost is 'The section 104 pool''s allowable cost on the valuation date (TCGA 1992 s104), for capital gains tax on sales; 0 for an ISA or a Lifetime ISA.';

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
      if inv.wrapper in ('isa', 'lisa') and owners <> 1 then
        raise exception using errcode = 'check_violation',
          message = 'new row violates constraint "asset_ownership_isa_one_owner": an ISA has exactly one owner';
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

-- ---------------------------------------------------------------------------
-- contributions: personal_no_relief, into a Lifetime ISA
-- ---------------------------------------------------------------------------
alter table public.contributions drop constraint contributions_asset_id_fkey;

alter table public.contributions drop constraint contributions_method_check;
alter table public.contributions add constraint contributions_method_check
  check (method in ('salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only', 'gift_aid', 'personal_no_relief'));

-- a personal contribution is an amount the client pays, with no employer part and no employment
alter table public.contributions add constraint contributions_personal_no_relief check (
  method <> 'personal_no_relief'
  or (employee_basis = 'amount' and not employee_amount_is_net and employer_basis is null and employment_income_id is null));

-- workplace methods, % of salary and employer money all need the employment; relief at source, Gift Aid and personal amounts don't
alter table public.contributions drop constraint contributions_needs_employment;
alter table public.contributions add constraint contributions_needs_employment check (
  employment_income_id is not null
  or (method in ('relief_at_source', 'gift_aid', 'personal_no_relief') and employee_basis = 'amount' and employer_basis is null));

comment on table public.contributions is 'Regular pension contributions into a DC pension (FAT-82), Gift Aid donations (FAT-83) and personal payments into a Lifetime ISA (FAT-97); ISA and GIA contributions from Phase 4 (FAT-103). Copied by clone_case.';
comment on column public.contributions.asset_id is 'What it''s paid into: a DC pension (pension methods) or a Lifetime ISA (personal_no_relief); null for Gift Aid.';

-- The contributor owns what it's paid into, which is the right kind of asset, and earns the employment, in the same case.
create or replace function public.contributions_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.asset_id is not null and not exists (select 1 from public.asset_ownership ao where ao.asset_id = new.asset_id and ao.person_id = new.person_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_pot_owner": contributions go into the contributor''s own pension or Lifetime ISA';
  end if;
  if new.method in ('salary_sacrifice', 'net_pay', 'relief_at_source', 'employer_only')
     and not exists (select 1 from public.dc_pension_details d where d.asset_id = new.asset_id) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_asset_kind": a pension contribution goes into a defined contribution pension';
  end if;
  if new.method = 'personal_no_relief'
     and not exists (select 1 from public.investment_details d where d.asset_id = new.asset_id and d.wrapper = 'lisa') then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_asset_kind": a personal contribution goes into a Lifetime ISA';
  end if;
  if new.employment_income_id is not null and not exists (
    select 1 from public.incomes i where i.id = new.employment_income_id and i.person_id = new.person_id and i.case_id = new.case_id
  ) then
    raise exception using errcode = 'check_violation',
      message = 'new row violates constraint "contributions_employment_owner": the employment must be the contributor''s, in the same case';
  end if;
  return new;
end;
$$;
revoke execute on function public.contributions_check() from public, anon, authenticated;

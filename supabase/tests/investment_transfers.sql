-- FAT-174: investment transfers. Which pairs of plans and owners the transfer rules allow, and that a transfer goes
-- with its receiving plan.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The transfer rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000f3', 'investment-transfers-test@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f3","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000031', 'Investment transfers household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000051', '96000000-0000-4000-a000-000000000031', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000052', '96000000-0000-4000-a000-000000000031', 'Bob', true, '1968-02-01', 'male'),
  ('97000000-0000-4000-a000-000000000053', '96000000-0000-4000-a000-000000000031', 'Carol', false, '1990-02-01', 'female');

do $$
declare
  c      public.cases;
  base   uuid;
  ann    constant uuid := '97000000-0000-4000-a000-000000000051';
  bob    constant uuid := '97000000-0000-4000-a000-000000000052';
  carol  constant uuid := '97000000-0000-4000-a000-000000000053';
  asset  jsonb;
  joint  jsonb;
  isa1   public.assets;
  isa2   public.assets;
  bobisa public.assets;
  carolisa public.assets;
  lisa   public.assets;
  cisa   public.assets;
  gia1   public.assets;
  gia2   public.assets;
  gia64  public.assets;
  vct    public.assets;
  pot    public.assets;
  n      integer;
  check_ text;
  all_   constant jsonb := '{"amount":"all"}';
  one_ann jsonb;
  one_bob jsonb;
  one_carol jsonb;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000031', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  one_ann := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));
  one_bob := jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1));
  one_carol := jsonb_build_array(jsonb_build_object('person_id', carol, 'share', 1));

  isa1  := public.save_investment(null, asset || '{"name":"ISA one","current_value":30000}', one_ann, '{"wrapper":"isa","base_cost":0}');
  isa2  := public.save_investment(null, asset || '{"name":"ISA two","current_value":0}', one_ann, '{"wrapper":"isa","base_cost":0}');
  bobisa := public.save_investment(null, asset || '{"name":"Bob ISA","current_value":0}', one_bob, '{"wrapper":"isa","base_cost":0}');
  carolisa := public.save_investment(null, asset || '{"name":"Carol ISA","current_value":0}', one_carol, '{"wrapper":"isa","base_cost":0}');
  lisa  := public.save_investment(null, asset || '{"name":"LISA","current_value":8000}', one_ann, '{"wrapper":"lisa","base_cost":0}');
  gia1  := public.save_investment(null, asset || '{"name":"GIA one","current_value":50000}', joint, '{"wrapper":"gia","base_cost":30000}');
  gia2  := public.save_investment(null, asset || '{"name":"GIA two","current_value":0}', joint, '{"wrapper":"gia","base_cost":0}');
  gia64 := public.save_investment(null, asset || '{"name":"GIA 60/40","current_value":0}',
             jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.6), jsonb_build_object('person_id', bob, 'share', 0.4)), '{"wrapper":"gia","base_cost":0}');
  vct   := public.save_investment(null, asset || '{"name":"VCT","current_value":10000}', one_ann, '{"wrapper":"vct","base_cost":10000}');
  cisa  := public.save_cash_account(null, asset || '{"name":"Cash ISA","current_value":5000}', one_ann, '{"is_cash_isa":true}');
  pot   := public.save_dc_pension(null, asset || '{"name":"Pension","current_value":10000}', ann, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;

  -- allowed: ISA to ISA, cash ISA to ISA, Lifetime ISA to ISA, GIA to GIA in specie (same shares), Bed and ISA from a joint GIA
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params) values
    (c.id, base, 'transfer', isa1.id, isa2.id, 'tax_year', 2027, all_),
    (c.id, base, 'transfer', cisa.id, isa2.id, 'tax_year', 2027, all_),
    (c.id, base, 'transfer', lisa.id, isa2.id, 'tax_year', 2027, all_),
    (c.id, base, 'transfer', gia1.id, gia2.id, 'tax_year', 2027, '{"amount":"all","method":"in_specie"}'),
    (c.id, base, 'transfer', gia1.id, bobisa.id, 'tax_year', 2028, '{"amount":20000}');
  set constraints all immediate;
  set constraints all deferred;

  -- refused at commit
  foreach check_ in array array['isa-gia', 'vct', 'pension', 'bed-and-isa-owner', 'gia-shares', 'method'] loop
    begin
      if check_ = 'isa-gia' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', isa1.id, gia2.id, 'tax_year', 2027, all_);
      elsif check_ = 'vct' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', vct.id, gia2.id, 'tax_year', 2027, all_);
      elsif check_ = 'pension' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', pot.id, isa1.id, 'tax_year', 2027, all_);
      elsif check_ = 'bed-and-isa-owner' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', gia1.id, carolisa.id, 'tax_year', 2027, all_);
      elsif check_ = 'gia-shares' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', gia1.id, gia64.id, 'tax_year', 2027, all_);
      else
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', gia1.id, gia2.id, 'tax_year', 2027, '{"amount":"all","method":"swap"}');
      end if;
      set constraints all immediate;
      raise exception 'FAIL: a transfer refused for % was saved', check_;
    exception when check_violation then
      if sqlerrm not like ('%scenario_events_transfer_' || (case when check_ in ('bed-and-isa-owner', 'gia-shares') then 'owners' when check_ = 'method' then 'method' else 'kind' end) || '%') then raise; end if;
    end;
    set constraints all deferred;
  end loop;

  -- deleting the receiving ISA deletes the transfers into it
  delete from public.assets where id = isa2.id;
  select count(*) into n from public.scenario_events where target_asset_id = isa2.id;
  if n <> 0 then raise exception 'FAIL: % transfers left into a deleted ISA', n; end if;
  select count(*) into n from public.scenario_events where event_type = 'transfer' and case_id = c.id;
  if n <> 2 then raise exception 'FAIL: expected the two GIA transfers left, found %', n; end if;
end $$;

select 'investment transfers tests: ALL PASSED' as result;

rollback;

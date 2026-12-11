-- FAT-177: Bed and SIPP. Which GIAs, pensions and owners the transfer rules allow.
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.
-- The transfer rules are deferred to commit, so checks run `set constraints all immediate` to see them now.

begin;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-a000-0000000000f5', 'bed-and-sipp-test@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f5","role":"authenticated"}', true);

insert into public.clients (id, name) values ('96000000-0000-4000-a000-000000000051', 'Bed and SIPP household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('97000000-0000-4000-a000-000000000071', '96000000-0000-4000-a000-000000000051', 'Ann', true, '1970-06-15', 'female'),
  ('97000000-0000-4000-a000-000000000072', '96000000-0000-4000-a000-000000000051', 'Bob', true, '1968-02-01', 'male');

do $$
declare
  c      public.cases;
  base   uuid;
  plan   public.scenarios;
  ann    constant uuid := '97000000-0000-4000-a000-000000000071';
  bob    constant uuid := '97000000-0000-4000-a000-000000000072';
  asset  jsonb;
  joint  jsonb;
  one_ann jsonb;
  one_bob jsonb;
  gia    public.assets;
  bobgia public.assets;
  isa    public.assets;
  pot    public.assets;
  sipp   public.assets;
  check_ text;
begin
  c := public.create_case('96000000-0000-4000-a000-000000000051', 'Model 2026', '2026-12-01', 2026::smallint);
  select id into base from public.scenarios where case_id = c.id and is_base;
  insert into public.scenarios (case_id, name, is_base, sort_order) values (c.id, 'Bed and SIPP', false, 1) returning * into plan;
  asset := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'value_as_at', '2026-11-01');
  joint := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 0.5), jsonb_build_object('person_id', bob, 'share', 0.5));
  one_ann := jsonb_build_array(jsonb_build_object('person_id', ann, 'share', 1));
  one_bob := jsonb_build_array(jsonb_build_object('person_id', bob, 'share', 1));

  gia    := public.save_investment(null, asset || '{"name":"Joint GIA","current_value":100000}', joint, '{"wrapper":"gia","base_cost":50000}');
  bobgia := public.save_investment(null, asset || '{"name":"Bob GIA","current_value":50000}', one_bob, '{"wrapper":"gia","base_cost":50000}');
  isa    := public.save_investment(null, asset || '{"name":"Ann ISA","current_value":20000}', one_ann, '{"wrapper":"isa","base_cost":0}');
  pot    := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Ann plan', 'current_value', 40000), ann, '{}'::jsonb);
  sipp   := public.save_dc_pension(null, asset || jsonb_build_object('name', 'Ann SIPP', 'current_value', 0, 'scenario_id', plan.id), ann, '{}'::jsonb);
  set constraints all immediate;
  set constraints all deferred;

  -- allowed: from a joint GIA into an existing pot, an amount; into a new SIPP, the most that gets relief
  insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params) values
    (c.id, base, 'transfer', gia.id, pot.id, 'tax_year', 2027, '{"amount":8000}'),
    (c.id, plan.id, 'transfer', gia.id, sipp.id, 'tax_year', 2028, '{"amount":"all","method":null,"segments":null}');
  set constraints all immediate;
  set constraints all deferred;

  -- refused at commit
  foreach check_ in array array['isa', 'owner', 'method', 'block', 'follow', 'pension-to-gia'] loop
    begin
      if check_ = 'isa' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', isa.id, pot.id, 'tax_year', 2027, '{"amount":8000}');
      elsif check_ = 'owner' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', bobgia.id, pot.id, 'tax_year', 2027, '{"amount":8000}');
      elsif check_ = 'method' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', gia.id, pot.id, 'tax_year', 2027, '{"amount":8000,"method":"cash"}');
      elsif check_ = 'block' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, plan.id, 'transfer', gia.id, sipp.id, 'tax_year', 2027, '{"amount":"all","blockTransfer":true}');
      elsif check_ = 'follow' then
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', gia.id, pot.id, 'tax_year', 2027, '{"amount":"all","redirectContributions":true}');
      else
        insert into public.scenario_events (case_id, scenario_id, event_type, asset_id, target_asset_id, trigger_kind, trigger_value, params)
        values (c.id, base, 'transfer', pot.id, gia.id, 'tax_year', 2027, '{"amount":8000}');
      end if;
      set constraints all immediate;
      raise exception 'FAIL: a transfer refused for % was saved', check_;
    exception when check_violation then
      if sqlerrm not like ('%scenario_events_transfer_' || (case when check_ = 'owner' then 'owners' else 'kind' end) || '%') then raise; end if;
    end;
    set constraints all deferred;
  end loop;
end $$;

select 'Bed and SIPP tests: ALL PASSED' as result;

rollback;

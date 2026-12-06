-- FAT-63: state_pensions tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f1', 'sp-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000000f2', 'sp-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('60000000-0000-4000-a000-000000000001', 'Household one'),
  ('60000000-0000-4000-a000-000000000002', 'Household two');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('61000000-0000-4000-a000-000000000001', '60000000-0000-4000-a000-000000000001', 'Ann', true, '1965-04-06', 'female'),
  ('61000000-0000-4000-a000-000000000002', '60000000-0000-4000-a000-000000000002', 'Zed', true, '1960-01-01', 'male');

do $$
declare
  c   public.cases;
  c2  public.cases;
  ann constant uuid := '61000000-0000-4000-a000-000000000001';
  zed constant uuid := '61000000-0000-4000-a000-000000000002';
  sp  public.state_pensions;
begin
  c := public.create_case('60000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);

  insert into public.state_pensions (case_id, client_id, person_id, forecast_weekly, weekly_as_at, qualifying_years, qualifying_years_as_at, continue_accruing, deferral_years)
  values (c.id, c.client_id, ann, 221.20, '2026-11-01', 28, '2026-11-01', true, 1)
  returning * into sp;
  if sp.owner_id <> '00000000-0000-4000-a000-0000000000f1' then raise exception 'FAIL: owner_id not defaulted'; end if;

  -- one per person per case
  begin
    insert into public.state_pensions (case_id, client_id, person_id, qualifying_years, qualifying_years_as_at) values (c.id, c.client_id, ann, 10, '2026-11-01');
    raise exception 'FAIL: second State Pension for the same person and case';
  exception when unique_violation then null;
  end;

  -- a person from another household can't be attached to this case
  begin
    insert into public.state_pensions (case_id, client_id, person_id, qualifying_years, qualifying_years_as_at) values (c.id, c.client_id, zed, 10, '2026-11-01');
    raise exception 'FAIL: person from another household';
  exception when foreign_key_violation then null;
  end;

  -- the rules on what can be stored
  begin
    update public.state_pensions set weekly_as_at = null where id = sp.id;
    raise exception 'FAIL: weekly amount without its date';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set qualifying_years_as_at = null where id = sp.id;
    raise exception 'FAIL: qualifying years without their date';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set basic_weekly = 100 where id = sp.id;
    raise exception 'FAIL: new State Pension forecast and pre-2016 amounts together';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set forecast_weekly = null, weekly_as_at = null, qualifying_years = null, qualifying_years_as_at = null where id = sp.id;
    raise exception 'FAIL: nothing to work the pension out from';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set forecast_weekly = -1 where id = sp.id;
    raise exception 'FAIL: negative amount';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set qualifying_years = 61 where id = sp.id;
    raise exception 'FAIL: 61 qualifying years';
  exception when check_violation then null;
  end;
  begin
    update public.state_pensions set deferral_years = 21 where id = sp.id;
    raise exception 'FAIL: 21 years of deferral';
  exception when check_violation then null;
  end;
  -- years alone, and pre-2016 amounts alone, are fine
  update public.state_pensions set forecast_weekly = null, weekly_as_at = null where id = sp.id;
  update public.state_pensions set basic_weekly = 169.50, additional_weekly = 40.12, weekly_as_at = '2026-04-06', qualifying_years = null, qualifying_years_as_at = null where id = sp.id;
  update public.state_pensions set basic_weekly = null, additional_weekly = null, forecast_weekly = 221.20, weekly_as_at = '2026-11-01',
                                   qualifying_years = 28, qualifying_years_as_at = '2026-11-01' where id = sp.id;

  -- clone_case copies it, independently
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  if (select row(forecast_weekly, weekly_as_at, qualifying_years, qualifying_years_as_at, continue_accruing, deferral_years, client_id)
      from public.state_pensions where case_id = c2.id and person_id = ann)
     is distinct from row(221.20::numeric(8,2), '2026-11-01'::date, 28::smallint, '2026-11-01'::date, true, 1::smallint, c.client_id) then
    raise exception 'FAIL: State Pension not copied by clone_case';
  end if;
  update public.state_pensions set forecast_weekly = 230 where case_id = c2.id;
  if (select forecast_weekly from public.state_pensions where case_id = c.id) <> 221.20 then
    raise exception 'FAIL: editing the clone''s State Pension changed the original';
  end if;

  -- deleting a case removes its State Pensions, and only its own
  delete from public.cases where id = c2.id;
  if exists (select 1 from public.state_pensions where case_id = c2.id) then
    raise exception 'FAIL: State Pension left behind after the case was deleted';
  end if;
  if not exists (select 1 from public.state_pensions where case_id = c.id) then
    raise exception 'FAIL: the other case''s State Pension was deleted';
  end if;
end;
$$;

-- User B sees nothing and can't change A's
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.state_pensions) <> 0 then raise exception 'FAIL: B sees A''s State Pensions'; end if;
  update public.state_pensions set forecast_weekly = 1;
  delete from public.state_pensions;
end;
$$;

-- Signed out: no access
reset role;
set local role anon;
do $$
begin
  perform 1 from public.state_pensions;
  raise exception 'FAIL: anon can read state_pensions';
exception when insufficient_privilege then null;
end;
$$;

-- Back as A: B changed nothing
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f1","role":"authenticated"}', true);
do $$
begin
  if (select forecast_weekly from public.state_pensions) is distinct from 221.20 then raise exception 'FAIL: B changed or deleted A''s State Pension'; end if;
end;
$$;

reset role;
select 'state_pensions tests: ALL PASSED' as result;

rollback;

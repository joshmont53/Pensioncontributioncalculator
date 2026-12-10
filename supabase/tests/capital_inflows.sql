-- FAT-99: a protection payout is an income record, as gifts and inheritances received are (capital inflows in the engine).
-- Run against DEV only: pnpm db:test. One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000f7', 'inflow-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000f7","role":"authenticated"}', true);

insert into public.clients (id, name) values ('62000000-0000-4000-a000-000000000001', 'Inflow household');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('63000000-0000-4000-a000-000000000001', '62000000-0000-4000-a000-000000000001', 'Ann', true, '1975-04-06', 'female');

do $$
declare
  c    public.cases;
  inc  public.incomes;
  base jsonb;
begin
  c := public.create_case('62000000-0000-4000-a000-000000000001', 'Model 2026', '2026-12-01', 2026::smallint);
  base := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', '63000000-0000-4000-a000-000000000001',
                             'amount', 250000, 'frequency', 'one_off', 'start_tax_year', 2030, 'escalation_type', 'none');

  inc := public.save_income(null, base || '{"income_type":"protection_payout","description":"Critical illness cover"}', null);
  if inc.income_type <> 'protection_payout' then raise exception 'FAIL: protection payout not saved'; end if;
  inc := public.save_income(null, base || '{"income_type":"inheritance_received"}', null);
  if inc.income_type <> 'inheritance_received' then raise exception 'FAIL: inheritance not saved'; end if;

  begin
    perform public.save_income(null, base || '{"income_type":"lottery_win"}', null);
    raise exception 'FAIL: an unknown income type was accepted';
  exception when check_violation then null;
  end;
end;
$$;

reset role;
select 'capital inflows tests: ALL PASSED' as result;

rollback;

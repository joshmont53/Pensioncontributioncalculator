-- FAT-198: who pays a protection policy's premium (protection_policies.premium_paid_by). Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000001b1', 'paid-by-test-a@example.invalid', 'authenticated', 'authenticated'),
       ('00000000-0000-4000-a000-0000000001b2', 'paid-by-test-b@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001b1","role":"authenticated"}', true);

insert into public.clients (id, name) values ('98000000-0000-4000-a000-0000000001b1', 'Household one');
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('99000000-0000-4000-a000-0000000001b1', '98000000-0000-4000-a000-0000000001b1', 'Ann', true, '1980-06-15', 'female'),
  ('99000000-0000-4000-a000-0000000001b2', '98000000-0000-4000-a000-0000000001b1', 'Bob', true, '1977-01-10', 'male');

do $$
declare
  c     public.cases;
  c2    public.cases;
  bob   constant uuid := '99000000-0000-4000-a000-0000000001b2';
  job   public.incomes;
  life  jsonb;
  mine  public.protection_policies;
  dis   public.protection_policies;
begin
  c := public.create_case('98000000-0000-4000-a000-0000000001b1', 'Model 2026', '2026-12-01', 2026::smallint);
  job := public.save_income(null, jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'person_id', bob, 'income_type', 'employment',
    'amount', 60000, 'frequency', 'annual', 'escalation_type', 'salary'), null);
  set constraints all immediate;
  set constraints all deferred;

  life := jsonb_build_object('case_id', c.id, 'client_id', c.client_id, 'policy_type', 'life', 'life_kind', 'level_term', 'basis', 'single',
    'cover_amount', 240000, 'end_date', '2046-03-01', 'premium_amount', 30, 'premium_frequency', 'monthly', 'premium_basis', 'guaranteed',
    'in_trust', true, 'payout_to', 'survivor_cash');

  -- saved without it (as before FAT-198): me
  mine := public.save_protection_policy(null, life, jsonb_build_array(bob));
  if mine.premium_paid_by <> 'me' then raise exception 'FAIL: a policy saved without who pays isn''t me'; end if;

  -- death in service through Bob's job, paid by his employer, with no premium
  dis := public.save_protection_policy(null, life || jsonb_build_object('employment_income_id', job.id, 'premium_paid_by', 'employer', 'premium_amount', null),
    jsonb_build_array(bob));
  if dis.premium_paid_by <> 'employer' or dis.premium_amount is not null then raise exception 'FAIL: employer-paid policy not saved'; end if;
  -- and replaced: still the employer, now with the premium entered for the record
  dis := public.save_protection_policy(dis.id, life || jsonb_build_object('employment_income_id', job.id, 'premium_paid_by', 'employer'), jsonb_build_array(bob));
  if dis.premium_paid_by <> 'employer' or dis.premium_amount <> 30 then raise exception 'FAIL: employer-paid policy not replaced'; end if;

  -- the household paying needs a premium; only me or employer
  begin
    perform public.save_protection_policy(null, life || '{"premium_amount": null}', jsonb_build_array(bob));
    raise exception 'FAIL: paid by me with no premium';
  exception when check_violation then
    if sqlerrm not like '%protection_policies_premium%' then raise; end if;
  end;
  begin
    perform public.save_protection_policy(null, life || '{"premium_paid_by": "someone"}', jsonb_build_array(bob));
    raise exception 'FAIL: paid by someone';
  exception when check_violation then null;
  end;

  -- clone_case copies who pays
  c2 := public.clone_case(c.id, 'Model 2027', '2027-11-15', 2027::smallint);
  set constraints all immediate;
  set constraints all deferred;
  if (select count(*) from public.protection_policies where case_id = c2.id and premium_paid_by = 'employer' and premium_amount = 30
        and employment_income_id is not null) <> 1
     or (select count(*) from public.protection_policies where case_id = c2.id and premium_paid_by = 'me') <> 1 then
    raise exception 'FAIL: clone_case didn''t copy who pays';
  end if;

  -- deleting the job leaves the policy paid by the employer, with no job (the form asks for one)
  delete from public.incomes where id = job.id;
  if (select row(premium_paid_by, employment_income_id) from public.protection_policies where id = dis.id) is distinct from row('employer'::text, null::uuid) then
    raise exception 'FAIL: deleting the job changed who pays';
  end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001b2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.protection_policies where premium_paid_by = 'employer') <> 0 then
    raise exception 'FAIL: another adviser can see the policies';
  end if;
end;
$$;

reset role;
select 'protection paid by tests: ALL PASSED' as result;

rollback;

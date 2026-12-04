-- FAT-45: household rule tests. Run against DEV only: pnpm db:test
-- One transaction, rolled back at the end. Failed assertions raise and abort.

begin;

insert into auth.users (id, email, aud, role)
values ('00000000-0000-4000-a000-0000000000a1', 'hh-test-a@example.invalid', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a1","role":"authenticated"}', true);

insert into public.clients (id, name) values
  ('20000000-0000-4000-a000-000000000001', 'Smith household'),
  ('20000000-0000-4000-a000-000000000002', 'Jones household');

-- Smith household: Ann and Bob (clients), children Cat and Dan, Eve (Ann's ex)
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('21000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-000000000001', 'Ann', true,  '1965-04-06', 'female'),
  ('21000000-0000-4000-a000-00000000000b', '20000000-0000-4000-a000-000000000001', 'Bob', true,  '1963-11-20', 'male'),
  ('21000000-0000-4000-a000-00000000000c', '20000000-0000-4000-a000-000000000001', 'Cat', false, '1995-02-01', null),
  ('21000000-0000-4000-a000-00000000000d', '20000000-0000-4000-a000-000000000001', 'Dan', false, '1998-07-15', null),
  ('21000000-0000-4000-a000-00000000000e', '20000000-0000-4000-a000-000000000001', 'Eve', false, null, null);
-- Jones household: one client
insert into public.people (id, client_id, first_name, is_client, date_of_birth, sex) values
  ('22000000-0000-4000-a000-00000000000a', '20000000-0000-4000-a000-000000000002', 'Jo', true, '1970-01-01', 'female');

-- ---------------------------------------------------------------------------
-- people_max_two_clients
-- ---------------------------------------------------------------------------
do $$
begin
  -- a third client by insert
  begin
    insert into public.people (client_id, first_name, is_client, date_of_birth, sex)
    values ('20000000-0000-4000-a000-000000000001', 'Third', true, '1980-01-01', 'male');
    raise exception 'FAIL: third client inserted';
  exception when check_violation then
    if sqlerrm not like '%constraint "people_max_two_clients"%' then raise; end if;
  end;

  -- a third client by update
  begin
    update public.people set is_client = true, sex = 'female' where id = '21000000-0000-4000-a000-00000000000c';
    raise exception 'FAIL: third client by update';
  exception when check_violation then null;
  end;

  -- editing an existing client is fine (does not count itself)
  update public.people set first_name = 'Anne' where id = '21000000-0000-4000-a000-00000000000a';

  -- another household's clients don't count
  insert into public.people (client_id, first_name, is_client, date_of_birth, sex)
  values ('20000000-0000-4000-a000-000000000002', 'Jim', true, '1969-01-01', 'male');

  -- an archived client frees the slot ...
  update public.people set archived_at = now() where id = '21000000-0000-4000-a000-00000000000b';
  update public.people set is_client = true, sex = 'female' where id = '21000000-0000-4000-a000-00000000000c';

  -- ... and restoring the archived client would make three
  begin
    update public.people set archived_at = null where id = '21000000-0000-4000-a000-00000000000b';
    raise exception 'FAIL: restoring a third client allowed';
  exception when check_violation then null;
  end;

  -- put things back: Cat is not a client, Bob is restored
  update public.people set is_client = false where id = '21000000-0000-4000-a000-00000000000c';
  update public.people set archived_at = null where id = '21000000-0000-4000-a000-00000000000b';
end;
$$;

-- ---------------------------------------------------------------------------
-- relationships_one_current_partner
-- ---------------------------------------------------------------------------
do $$
declare
  ann constant uuid := '21000000-0000-4000-a000-00000000000a';
  bob constant uuid := '21000000-0000-4000-a000-00000000000b';
  cat constant uuid := '21000000-0000-4000-a000-00000000000c';
  eve constant uuid := '21000000-0000-4000-a000-00000000000e';
  hh  constant uuid := '20000000-0000-4000-a000-000000000001';
  ex_id uuid;
begin
  -- Ann and Eve: an ended marriage
  insert into public.relationships (client_id, person_id, related_person_id, relationship_type, start_date, end_date)
  values (hh, ann, eve, 'spouse', '1988-06-01', '1999-03-01') returning id into ex_id;

  -- Ann and Bob: current marriage is fine alongside an ended one
  insert into public.relationships (client_id, person_id, related_person_id, relationship_type, start_date)
  values (hh, bob, ann, 'spouse', '2001-05-05');

  -- a second current partner for Ann (either direction, any partner type) is blocked
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type)
    values (hh, cat, ann, 'cohabiting_partner');
    raise exception 'FAIL: second current partner (Ann as related person)';
  exception when check_violation then
    if sqlerrm not like '%constraint "relationships_one_current_partner"%' then raise; end if;
  end;
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type)
    values (hh, bob, cat, 'civil_partner');
    raise exception 'FAIL: second current partner (Bob as person)';
  exception when check_violation then null;
  end;
  -- same couple, a second current partner type
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type)
    values (hh, ann, bob, 'cohabiting_partner');
    raise exception 'FAIL: same couple recorded as current partners twice';
  exception when check_violation then null;
  end;
  -- the same marriage entered the other way round is a duplicate ("already recorded")
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type)
    values (hh, ann, bob, 'spouse');
    raise exception 'FAIL: reversed duplicate marriage accepted';
  exception when unique_violation then null;
  end;
  -- re-opening the ended marriage (removing its end date) is blocked
  begin
    update public.relationships set end_date = null where id = ex_id;
    raise exception 'FAIL: ended marriage re-opened while Ann has a current partner';
  exception when check_violation then null;
  end;
  -- editing the current marriage's notes is fine (does not clash with itself)
  update public.relationships set notes = 'Married in York'
  where relationship_type = 'spouse' and end_date is null and person_id = bob;
  -- an ended partnership for someone with a current partner is fine
  insert into public.relationships (client_id, person_id, related_person_id, relationship_type, start_date, end_date)
  values (hh, bob, cat, 'cohabiting_partner', '1990-01-01', '1992-01-01');
end;
$$;

-- ---------------------------------------------------------------------------
-- relationships_one_parent_child_per_pair
-- ---------------------------------------------------------------------------
do $$
declare
  ann constant uuid := '21000000-0000-4000-a000-00000000000a';
  bob constant uuid := '21000000-0000-4000-a000-00000000000b';
  cat constant uuid := '21000000-0000-4000-a000-00000000000c';
  dan constant uuid := '21000000-0000-4000-a000-00000000000d';
  hh  constant uuid := '20000000-0000-4000-a000-000000000001';
begin
  insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values
    (hh, ann, cat, 'parent'),   -- Ann is the parent of Cat
    (hh, dan, ann, 'child'),    -- Dan is the child of Ann
    (hh, bob, cat, 'parent');   -- Bob is the parent of Cat (another pair)

  -- same fact, other way round
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values (hh, cat, ann, 'child');
    raise exception 'FAIL: "Cat is the child of Ann" duplicates "Ann is the parent of Cat"';
  exception when check_violation then
    if sqlerrm not like '%constraint "relationships_one_parent_child_per_pair"%' then raise; end if;
  end;
  -- contradictions
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values (hh, cat, ann, 'parent');
    raise exception 'FAIL: "Cat is the parent of Ann" accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values (hh, ann, cat, 'child');
    raise exception 'FAIL: "Ann is the child of Cat" accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values (hh, ann, dan, 'child');
    raise exception 'FAIL: "Ann is the child of Dan" accepted';
  exception when check_violation then null;
  end;
  -- changing a row's own type between parent and child is checked against others only
  update public.relationships set notes = 'Adopted 1999'
  where person_id = dan and related_person_id = ann;
  -- other relationship types between the same pair are allowed (e.g. Cat is Ann's attorney)
  insert into public.relationships (client_id, person_id, related_person_id, relationship_type) values (hh, cat, ann, 'attorney');
end;
$$;

-- The trigger functions can't be called directly
do $$
begin
  perform public.check_relationship_rules();
  raise exception 'FAIL: trigger function callable directly';
exception when insufficient_privilege or feature_not_supported then null;
end;
$$;

reset role;
select 'household rules tests: ALL PASSED' as result;

rollback;

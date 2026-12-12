-- =====================================================================
-- CashPro security tests. Run AFTER schema.sql, in the Supabase SQL editor, on a fresh project.
-- It creates temporary users and data, checks the rules, then ROLLS EVERYTHING BACK (nothing is kept).
-- Success looks like many "PASS: ..." notices and a final "ALL SECURITY TESTS PASSED".
-- Any failure stops the script with "FAIL ...". If one happens, do not go live until it is fixed.
-- Note: this script was written without access to a database. If a test itself errors for an unrelated reason
-- (for example a column your Supabase version requires on auth.users), adjust that line and rerun.
-- =====================================================================
begin;

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '', true); perform set_config('role', 'anon', true); end $$;
create function pg_temp.as_admin() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '', true); end $$;

-- run q and require that it fails with a message/SQLSTATE containing `expected`
create function pg_temp.expect_error(label text, q text, expected text) returns void language plpgsql as $$
begin
  begin
    execute q;
    raise exception 'FAIL (no error raised): %', label;
  exception when others then
    if sqlerrm like 'FAIL (no error raised)%' then raise; end if;
    if position(expected in sqlerrm || ' ' || sqlstate) = 0 then
      raise exception 'FAIL %: expected "%" but got % / %', label, expected, sqlstate, sqlerrm; end if;
    raise notice 'PASS: %', label;
  end;
end $$;
-- run a query returning one number and require it to equal n
create function pg_temp.expect_count(label text, q text, n bigint) returns void language plpgsql as $$
declare got bigint;
begin
  begin execute q into got; exception when others then raise exception 'FAIL %: the query itself errored: % / %', label, sqlstate, sqlerrm; end;
  if got is distinct from n then raise exception 'FAIL %: expected % but got %', label, n, got; end if;
  raise notice 'PASS: %', label;
end $$;
-- run a statement that must succeed
create function pg_temp.expect_ok(label text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise exception 'FAIL %: % / %', label, sqlstate, sqlerrm; end;
  raise notice 'PASS: %', label;
end $$;

-- ---------------------------------------------------------------- people
-- O owns a Premium company. A (admin), C (accountant), V (viewer) are invited into it.
-- X owns a different Growth company. S owns a Starter company.
select pg_temp.as_admin();
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'o@test.dev', '{"name":"Olive Owner","company":"Test Co","plan":"premium"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'x@test.dev', '{"name":"Xena","company":"Other Co","plan":"growth"}',        'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 's@test.dev', '{"name":"Sam","company":"Starter Co","plan":"starter"}',       'authenticated', 'authenticated');
select pg_temp.expect_count('sign-up created 3 workspaces, each with an owner and a Main account',
  $q$ select (select count(*) from companies) + (select count(*) from members where role = 'owner') + (select count(*) from accounts where name = 'Main account') $q$, 9);

insert into members (company_id, name, email, role, status)
  select c.id, '', e.email, e.role, 'invited' from companies c,
  (values ('a@test.dev','admin'), ('c@test.dev','accountant'), ('v@test.dev','viewer')) as e(email, role) where c.name = 'Test Co';
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000a2', 'a@test.dev', '{"name":"Ada Admin"}',     'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'c@test.dev', '{"name":"Cy Accountant"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'v@test.dev', '{"name":"Vee Viewer"}',    'authenticated', 'authenticated');
select pg_temp.expect_count('invited people joined the owner''s company instead of creating their own',
  $q$ select count(*) from members m join companies c on c.id = m.company_id where c.name = 'Test Co' and m.status = 'active' $q$, 4);

-- ids used by later tests (passed through settings so they survive role changes)
select set_config('t.co',  (select id::text from companies where name = 'Test Co'), true),
       set_config('t.acc', (select a.id::text from accounts a join companies c on c.id = a.company_id where c.name = 'Test Co' limit 1), true),
       set_config('t.mc',  (select id::text from members where email = 'c@test.dev'), true),
       set_config('t.mv',  (select id::text from members where email = 'v@test.dev'), true);

-- ---------------------------------------------------------------- tenant isolation
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_ok('owner can add a transaction',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'Owner rent', 'Rent', -100) $q$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.expect_count('another company cannot read those transactions', $q$ select count(*) from transactions $q$, 0);
select pg_temp.expect_count('another company cannot read those members', $q$ select count(*) from members where company_id = current_setting('t.co')::uuid $q$, 0);
select pg_temp.expect_error('another company cannot insert into the owner''s account',
  $q$ insert into transactions (company_id, account_id, date, description, category, amount)
      values (current_setting('t.co')::uuid, current_setting('t.acc')::uuid, current_date, 'sneaky', 'Rent', -5) $q$, '42501');
select pg_temp.expect_count('another company cannot rename the owner''s company',
  $q$ with u as (update companies set name = 'Hacked' where id = current_setting('t.co')::uuid returning 1) select count(*) from u $q$, 0);

-- ---------------------------------------------------------------- roles and the approval rule
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');   -- viewer
select pg_temp.expect_error('viewer cannot add a transaction',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'x', 'Rent', -1) $q$, '42501');
select pg_temp.expect_count('viewer can read', $q$ select count(*) from transactions $q$, 1);
select pg_temp.expect_ok('viewer can change their own name', $q$ update members set name = 'Vee V.' where user_id = auth.uid() $q$);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');   -- accountant
select pg_temp.expect_ok('accountant can add a payment under the approval limit',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'Supplies', 'Operational', -4000) $q$);
select pg_temp.expect_error('accountant cannot add a payment over the limit without approval',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'Laptops', 'Operational', -6000) $q$, 'approval_required');
select pg_temp.expect_ok('accountant can request approval',
  $q$ insert into approvals (title, amount, category, requested_by) values ('Laptops', 6000, 'Operational', auth_member_id()) $q$);
select pg_temp.expect_error('nobody can approve their own request',
  $q$ update approvals set status = 'approved' where title = 'Laptops' $q$, '42501');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');   -- admin
select pg_temp.expect_count('admin can approve it',
  $q$ with u as (update approvals set status = 'approved' where title = 'Laptops' returning 1) select count(*) from u $q$, 1);
select pg_temp.expect_error('a decided request cannot be decided again',
  $q$ update approvals set status = 'rejected' where title = 'Laptops' $q$, 'conflict:');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');   -- accountant records it
select pg_temp.expect_ok('remember the approval id', $q$ select set_config('t.ap', (select id::text from approvals where title = 'Laptops'), true) $q$);
select pg_temp.expect_ok('accountant can record the approved payment',
  $q$ insert into transactions (account_id, date, description, category, amount, approval_id)
      values (current_setting('t.acc')::uuid, current_date, 'Laptops', 'Operational', -6000, current_setting('t.ap')::uuid) $q$);
select pg_temp.expect_error('an approval can only be used once',
  $q$ insert into transactions (account_id, date, description, category, amount, approval_id)
      values (current_setting('t.acc')::uuid, current_date, 'Laptops again', 'Operational', -6000, current_setting('t.ap')::uuid) $q$, 'approval_required');
select pg_temp.expect_count('the approval is marked as recorded', $q$ select count(*) from approvals where title = 'Laptops' and recorded_txn is not null $q$, 1);

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');   -- owner is exempt
select pg_temp.expect_ok('owner can pay over the limit without approval',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'Big spend', 'Operational', -9000) $q$);

-- ---------------------------------------------------------------- company and billing fields
select pg_temp.expect_ok('owner can rename the company',
  $q$ update companies set name = 'Test Co Ltd' where id = auth_company() $q$);
select pg_temp.expect_error('owner cannot change the plan from the browser',
  $q$ update companies set plan = 'starter' where id = auth_company() $q$, '42501');
select pg_temp.expect_error('owner cannot mark themselves as paid',
  $q$ update companies set status = 'active' where id = auth_company() $q$, '42501');
select pg_temp.expect_error('owner cannot extend their own free trial',
  $q$ update companies set trial_ends_at = current_date + 400 where id = auth_company() $q$, '42501');
select pg_temp.expect_error('an unknown currency is rejected',
  $q$ update companies set settings = jsonb_set(settings, '{currency}', '"XXX"') where id = auth_company() $q$, 'validation:currency');
select pg_temp.expect_ok('owner can change settings',
  $q$ update companies set settings = jsonb_set(settings, '{currency}', '"EUR"') where id = auth_company() $q$);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.expect_count('an accountant cannot change company settings',
  $q$ with u as (update companies set name = 'Nope' where id = auth_company() returning 1) select count(*) from u $q$, 0);

-- ---------------------------------------------------------------- members
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');   -- admin
select pg_temp.expect_ok('admin can change a role', $q$ update members set role = 'viewer' where id = current_setting('t.mc')::uuid $q$);
select pg_temp.expect_error('nobody can change the owner''s role',
  $q$ update members set role = 'admin' where role = 'owner' $q$, '42501');
select pg_temp.expect_count('nobody can delete the owner',
  $q$ with d as (delete from members where role = 'owner' returning 1) select count(*) from d $q$, 0);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');   -- C is now a viewer; try to promote self
select pg_temp.expect_error('a member cannot promote themselves',
  $q$ update members set role = 'admin' where user_id = auth.uid() $q$, '42501');

-- ---------------------------------------------------------------- plan limits and gating
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');   -- Starter
select pg_temp.expect_error('Starter cannot use scheduled payments',
  $q$ insert into scheduled_payments (name, amount, due_date, category) values ('Rent', -100, current_date + 5, 'Rent') $q$, '42501');
select pg_temp.expect_error('Starter cannot save AI chat',
  $q$ insert into chat_messages (role, text) values ('me', 'hello') $q$, '42501');
select pg_temp.expect_ok('Starter can add a second account',
  $q$ insert into accounts (name, type) values ('Savings', 'savings') $q$);
select pg_temp.expect_error('Starter cannot add a third account',
  $q$ insert into accounts (name, type) values ('Third', 'cash') $q$, 'plan:accounts:growth');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');   -- Growth
select pg_temp.expect_ok('Growth can schedule payments',
  $q$ insert into scheduled_payments (name, amount, due_date, category) values ('Rent', -100, current_date + 5, 'Rent') $q$);
select pg_temp.expect_error('Growth has no team approvals',
  $q$ insert into approvals (title, amount, category, requested_by) values ('x', 10, 'Rent', auth_member_id()) $q$, '42501');
select pg_temp.expect_error('the last account cannot be deleted',
  $q$ delete from accounts where company_id = auth_company() $q$, 'conflict:You need at least one account');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');   -- Premium
select pg_temp.expect_ok('Premium can save AI chat', $q$ insert into chat_messages (role, text) values ('me', 'hello') $q$);
select pg_temp.expect_error('an account with transactions cannot be deleted',
  $q$ delete from accounts where id = current_setting('t.acc')::uuid $q$, '23503');

-- ---------------------------------------------------------------- free trial lock
select pg_temp.as_admin();
select pg_temp.expect_ok('end the free trial', $q$ update companies set status = 'trial', trial_ends_at = current_date - 1 where name = 'Test Co Ltd' $q$);
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('an expired trial makes the workspace read-only',
  $q$ insert into transactions (account_id, date, description, category, amount) values (current_setting('t.acc')::uuid, current_date, 'late', 'Rent', -1) $q$, '42501');
select pg_temp.expect_count('an expired trial can still be read', $q$ select count(*) from transactions $q$, 4);
select pg_temp.as_admin();
select pg_temp.expect_ok('restore the free trial', $q$ update companies set trial_ends_at = current_date + 3 where name = 'Test Co Ltd' $q$);

-- ---------------------------------------------------------------- locked-down tables
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.expect_error('contact submissions cannot be read from the browser', $q$ select * from submissions $q$, '42501');
select pg_temp.expect_error('invoices cannot be written from the browser',
  $q$ insert into invoices (company_id, amount, plan) values (auth_company(), 1, 'premium') $q$, '42501');
select pg_temp.as_anon();
select pg_temp.expect_error('signed-out visitors cannot read transactions', $q$ select count(*) from transactions $q$, '42501');
select pg_temp.expect_error('signed-out visitors cannot read companies', $q$ select count(*) from companies $q$, '42501');

select pg_temp.as_admin();
do $$ begin raise notice 'ALL SECURITY TESTS PASSED'; end $$;
rollback;
select 'ALL SECURITY TESTS PASSED (everything was rolled back, nothing was kept)' as result;

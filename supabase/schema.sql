-- =====================================================================
-- CashPro database schema for Supabase  (supabase/schema.sql)
-- Run ONCE in the Supabase SQL editor on a fresh project, then run supabase/tests.sql to check the rules.
--
-- What it sets up
--   * tables for companies, team members, accounts, transactions, scheduled payments, approvals, invoices, AI chat history
--   * Row Level Security: every signed-in person only ever sees and changes their own company's rows
--   * rules inside the database (so the browser is never trusted): roles, plan features and account limits,
--     the approval rule for large payments, the read-only lock when a free trial or plan ends,
--     and billing fields that only your Node server (service_role) can change
--   * a sign-up trigger: each new sign-up gets a workspace, or joins the company that invited them
--
-- NOTE: written without access to a database. The syntax has been reviewed by hand but not executed.
-- If the SQL editor reports an error, fix that line and re-run (the script is safe to run again on an empty project only).
-- =====================================================================

-- ---------------------------------------------------------------- plan features (must match js/data.js)
create or replace function public.plan_has(p text, f text) returns boolean language sql immutable as $$
  select case p
    when 'premium' then f in ('insights','expenses','scheduled','forecast','ask-ai','reports','export','team','priority')
    when 'growth'  then f in ('insights','expenses','scheduled','forecast','ask-ai','reports')
    when 'starter' then f in ('insights','expenses')
    else false end
$$;

-- ---------------------------------------------------------------- tables
create table public.companies (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 80),
  plan          text not null default 'growth' check (plan in ('starter','growth','premium')),
  cycle         text not null default 'monthly' check (cycle in ('monthly','yearly')),
  status        text not null default 'trial' check (status in ('trial','active','past_due','canceled','expired')),
  trial_ends_at date,
  ends_on       date,
  next_billing  date,
  payment_method jsonb,
  settings      jsonb not null default '{"currency":"USD","timezone":"UTC","approvalThreshold":5000,"lowBalanceAlert":20000,"notifications":{"weeklySummary":true,"lowBalance":true,"paymentsDue":true,"productNews":false}}'::jsonb,
  created_at    timestamptz not null default now()
);

create table public.members (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete cascade,
  name       text not null default '' check (char_length(name) <= 60),
  email      text not null check (char_length(email) between 3 and 120),
  role       text not null check (role in ('owner','admin','accountant','viewer')),
  status     text not null default 'active' check (status in ('active','invited')),
  joined_at  date,
  created_at timestamptz not null default now()
);
create unique index members_user_uq  on public.members (user_id) where user_id is not null;   -- one workspace per person
create unique index members_email_uq on public.members (company_id, lower(email));
create unique index members_owner_uq on public.members (company_id) where role = 'owner';

-- helper functions used by the rules below (they read the signed-in person's membership)
create or replace function public.auth_member_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from public.members where user_id = auth.uid() limit 1 $$;
create or replace function public.auth_company() returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.members where user_id = auth.uid() limit 1 $$;
create or replace function public.auth_role() returns text language sql stable security definer set search_path = public as $$
  select role from public.members where user_id = auth.uid() limit 1 $$;
create or replace function public.auth_plan() returns text language sql stable security definer set search_path = public as $$
  select c.plan from public.companies c join public.members m on m.company_id = c.id where m.user_id = auth.uid() limit 1 $$;
create or replace function public.auth_has(f text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.plan_has(public.auth_plan(), f), false) $$;
-- false once a free trial or a cancelled plan has run out: the workspace becomes read-only
create or replace function public.auth_writable() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case c.status
            when 'trial'    then (c.trial_ends_at is null or c.trial_ends_at >= current_date)
            when 'canceled' then (c.ends_on is null or c.ends_on >= current_date)
            when 'expired'  then false
            else true end
          from public.companies c where c.id = public.auth_company()), false) $$;
create or replace function public.auth_can_write() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() in ('owner','admin','accountant'), false) and public.auth_writable() $$;
create or replace function public.auth_can_manage() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() in ('owner','admin'), false) and public.auth_writable() $$;

create table public.accounts (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default public.auth_company() references public.companies(id) on delete cascade,
  name            text not null check (char_length(name) between 2 and 60),
  type            text not null default 'checking' check (type in ('checking','savings','credit','cash')),
  opening_balance numeric(14,2) not null default 0 check (abs(opening_balance) <= 1000000000),
  created_at      timestamptz not null default now(),
  unique (company_id, id)
);
create unique index accounts_name_uq on public.accounts (company_id, lower(name));

create table public.approvals (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.auth_company() references public.companies(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 120),
  amount       numeric(14,2) not null check (amount > 0 and amount <= 1000000000),
  category     text not null check (category in ('Payroll','Subscription','Taxes','Marketing','Operational','Rent')),
  requested_by uuid references public.members(id) on delete set null,
  requested_at date not null default current_date,
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by   uuid references public.members(id) on delete set null,
  decided_at   date,
  recorded_txn uuid,                         -- the transaction that used this approval (set by a trigger)
  created_at   timestamptz not null default now()
);

create table public.transactions (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.auth_company() references public.companies(id) on delete cascade,
  account_id  uuid not null,
  date        date not null,
  description text not null check (char_length(description) between 1 and 120),
  category    text not null check (category in ('Revenue','Payroll','Subscription','Taxes','Marketing','Operational','Rent')),
  amount      numeric(14,2) not null,
  status      text not null default 'cleared' check (status in ('cleared','pending')),
  approval_id uuid references public.approvals(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- Revenue is money in; every other category is money out
  check ((category = 'Revenue' and amount > 0 and amount <= 1000000000) or (category <> 'Revenue' and amount < 0 and amount >= -1000000000)),
  foreign key (company_id, account_id) references public.accounts (company_id, id) on delete restrict
);
create index transactions_company_date_idx on public.transactions (company_id, date desc);

create table public.scheduled_payments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null default public.auth_company() references public.companies(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  amount      numeric(14,2) not null,
  due_date    date not null,
  category    text not null check (category in ('Revenue','Payroll','Subscription','Taxes','Marketing','Operational','Rent')),
  recurring   text not null default 'none' check (recurring in ('none','weekly','monthly','yearly')),
  status      text not null default 'upcoming' check (status in ('upcoming','paid')),
  paid_on     date,
  last_txn_id uuid,
  prev_due    date,
  created_at  timestamptz not null default now(),
  check ((category = 'Revenue' and amount > 0 and amount <= 1000000000) or (category <> 'Revenue' and amount < 0 and amount >= -1000000000))
);
create index scheduled_company_idx on public.scheduled_payments (company_id, due_date);

create table public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.auth_company() references public.companies(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role       text not null check (role in ('me','ai')),
  text       text not null check (char_length(text) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- written only by your Node server (service_role)
create table public.invoices (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  date       date not null default current_date,
  amount     numeric(12,2) not null check (amount >= 0),
  plan       text not null check (plan in ('starter','growth','premium')),
  cycle      text not null default 'monthly' check (cycle in ('monthly','yearly')),
  status     text not null default 'paid' check (status in ('paid','open','failed')),
  stripe_invoice_id text unique,
  created_at timestamptz not null default now()
);
create table public.billing_links (            -- Stripe ids, never visible to the browser
  company_id             uuid primary key references public.companies(id) on delete cascade,
  stripe_customer_id     text unique,
  stripe_subscription_id text unique
);
create table public.submissions (              -- contact and demo-request forms, never visible to the browser
  id         uuid primary key default gen_random_uuid(),
  type       text not null check (type in ('contact','demo')),
  payload    jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- triggers: sign-up
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text := left(coalesce(nullif(trim(meta->>'name'), ''), split_part(new.email, '@', 1)), 60);
  v_inv public.members%rowtype; v_cid uuid; v_plan text; v_cycle text; v_company text;
  v_pending boolean := new.invited_at is not null and new.email_confirmed_at is null;
begin
  select * into v_inv from public.members
   where lower(email) = lower(new.email) and status = 'invited' and user_id is null order by created_at limit 1 for update;
  if found then      -- an invited person joins the company that invited them
    update public.members set user_id = new.id, name = v_name,
           status = case when v_pending then 'invited' else 'active' end,
           joined_at = case when v_pending then null else current_date end
     where id = v_inv.id;
    return new;
  end if;
  v_plan    := case when meta->>'plan' in ('starter','growth','premium') then meta->>'plan' else 'growth' end;
  v_cycle   := case when meta->>'cycle' = 'yearly' then 'yearly' else 'monthly' end;
  v_company := left(coalesce(nullif(trim(meta->>'company'), ''), v_name || '''s company'), 80);
  insert into public.companies (name, plan, cycle, status, trial_ends_at) values (v_company, v_plan, v_cycle, 'trial', current_date + 14) returning id into v_cid;
  insert into public.members (company_id, user_id, name, email, role, status, joined_at) values (v_cid, new.id, v_name, lower(new.email), 'owner', 'active', current_date);
  insert into public.accounts (company_id, name, type) values (v_cid, 'Main account', 'checking');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- an invited person becomes "active" once they confirm their email (accept the invite)
create or replace function public.handle_user_confirmed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.members set status = 'active', joined_at = coalesce(joined_at, current_date) where user_id = new.id and status = 'invited';
  return new;
end $$;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null) execute function public.handle_user_confirmed();

-- ---------------------------------------------------------------- triggers: rules
-- auth.uid() is null for your server (service_role) and the SQL editor; the protections below apply to signed-in browsers only.

create or replace function public.companies_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare s jsonb := new.settings; v numeric; k text;
begin
  if auth.uid() is not null and (new.id is distinct from old.id or new.plan is distinct from old.plan or new.cycle is distinct from old.cycle
     or new.status is distinct from old.status or new.trial_ends_at is distinct from old.trial_ends_at or new.ends_on is distinct from old.ends_on
     or new.next_billing is distinct from old.next_billing or new.payment_method is distinct from old.payment_method or new.created_at is distinct from old.created_at) then
    raise exception 'Billing details can only be changed by the server.' using errcode = '42501';
  end if;
  if new.name is distinct from old.name then
    new.name := trim(new.name);
    if char_length(new.name) not between 2 and 80 then raise exception 'validation:companyName:Enter a company name (2 to 80 characters)'; end if;
  end if;
  if new.settings is distinct from old.settings then
    if jsonb_typeof(s) <> 'object' then raise exception 'validation:settings:Invalid settings'; end if;
    if s ? 'currency' and coalesce(s->>'currency', '') not in ('USD','EUR','GBP','CAD','AUD','NGN') then raise exception 'validation:currency:Choose a currency'; end if;
    if s ? 'timezone' and (coalesce(s->>'timezone', '') = '' or char_length(s->>'timezone') > 60) then raise exception 'validation:timezone:Choose a time zone'; end if;
    foreach k in array array['approvalThreshold','lowBalanceAlert'] loop
      if s ? k then
        begin v := (s->>k)::numeric; exception when others then raise exception 'validation:%:Enter an amount from 0 up', k; end;
        if v < 0 or v > 1000000000 then raise exception 'validation:%:Enter an amount from 0 up', k; end if;
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger companies_guard before update on public.companies for each row execute function public.companies_guard();

create or replace function public.members_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.company_id is distinct from old.company_id or new.user_id is distinct from old.user_id or lower(new.email) is distinct from lower(old.email)
     or new.status is distinct from old.status or new.joined_at is distinct from old.joined_at then
    raise exception 'That change is not allowed.' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    if coalesce(public.auth_role(), '') not in ('owner','admin') or old.role = 'owner' or new.role not in ('admin','accountant','viewer') or old.user_id is not distinct from auth.uid() then
      raise exception 'You cannot change that role.' using errcode = '42501';
    end if;
  end if;
  if new.name is distinct from old.name then
    new.name := left(trim(new.name), 60);
    if old.user_id is distinct from auth.uid() and coalesce(public.auth_role(), '') not in ('owner','admin') then
      raise exception 'You cannot edit that person.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger members_guard before update on public.members for each row execute function public.members_guard();

-- Starter: 2 accounts, Growth: 5, Premium: unlimited
create or replace function public.accounts_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare p text; lim int; n int;
begin
  select plan into p from public.companies where id = new.company_id;
  lim := case p when 'starter' then 2 when 'growth' then 5 else 0 end;
  if lim > 0 then
    select count(*) into n from public.accounts where company_id = new.company_id;
    if n >= lim then raise exception 'plan:accounts:%', case p when 'starter' then 'growth' else 'premium' end using detail = json_build_object('limit', lim)::text; end if;
  end if;
  return new;
end $$;
create trigger accounts_limit before insert on public.accounts for each row execute function public.accounts_limit();

-- the last account of a company cannot be deleted (named zz_ so the "account still has transactions" check runs first)
create or replace function public.accounts_keep_one() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from public.companies where id = old.company_id)
     and not exists (select 1 from public.accounts where company_id = old.company_id) then
    raise exception 'conflict:You need at least one account.';
  end if;
  return null;
end $$;
create trigger zz_accounts_keep_one after delete on public.accounts for each row execute function public.accounts_keep_one();

-- payments above the approval limit need an approved, unused request (owners and admins are exempt)
create or replace function public.transactions_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare thr numeric; v_role text; ap uuid;
begin
  if auth.uid() is null then return new; end if;
  select coalesce((settings->>'approvalThreshold')::numeric, 5000) into thr from public.companies where id = new.company_id;
  thr := coalesce(thr, 5000);
  v_role := coalesce(public.auth_role(), '');
  if tg_op = 'INSERT' then
    if new.approval_id is not null then
      select id into ap from public.approvals
       where id = new.approval_id and company_id = new.company_id and status = 'approved' and recorded_txn is null and new.amount < 0 and amount >= -new.amount for update;
      if ap is null then new.approval_id := null; end if;
    end if;
    if new.amount < 0 and -new.amount > thr and v_role not in ('owner','admin') and new.approval_id is null then
      raise exception 'approval_required' using detail = json_build_object('threshold', thr)::text;
    end if;
  else
    new.company_id := old.company_id;
    if new.amount < 0 and -new.amount > thr and -new.amount > -old.amount and v_role not in ('owner','admin') then
      raise exception 'approval_required' using detail = json_build_object('threshold', thr)::text;
    end if;
  end if;
  return new;
end $$;
create trigger transactions_guard before insert or update on public.transactions for each row execute function public.transactions_guard();

create or replace function public.transactions_record_approval() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.approvals set recorded_txn = new.id where id = new.approval_id and recorded_txn is null;
  return null;
end $$;
create trigger transactions_record_approval after insert on public.transactions for each row when (new.approval_id is not null) execute function public.transactions_record_approval();

create or replace function public.approvals_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.recorded_txn := null; new.requested_at := current_date;
    return new;
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'pending' then raise exception 'conflict:This request has already been decided.'; end if;
    if new.status not in ('approved','rejected') then raise exception 'validation:decision:Choose approve or reject'; end if;
    if old.requested_by is not distinct from public.auth_member_id() then raise exception 'You cannot approve your own request.' using errcode = '42501'; end if;
    new.decided_by := public.auth_member_id(); new.decided_at := current_date;
  else
    -- only a real decision can set these. (Browsers cannot edit the other columns at all: they have no column privilege.
    -- Do not copy other columns back from "old" here: it would undo the database's own changes, such as marking an approval as used
    -- or clearing a deleted team member.)
    new.decided_at := old.decided_at;
    if new.decided_by is not null then new.decided_by := old.decided_by; end if;
  end if;
  return new;
end $$;
create trigger approvals_guard before insert or update on public.approvals for each row execute function public.approvals_guard();

-- ---------------------------------------------------------------- Row Level Security
alter table public.companies          enable row level security;
alter table public.members            enable row level security;
alter table public.accounts           enable row level security;
alter table public.transactions       enable row level security;
alter table public.scheduled_payments enable row level security;
alter table public.approvals          enable row level security;
alter table public.invoices           enable row level security;
alter table public.chat_messages      enable row level security;
alter table public.billing_links      enable row level security;
alter table public.submissions        enable row level security;

create policy companies_select on public.companies for select to authenticated using (id = (select public.auth_company()));
create policy companies_update on public.companies for update to authenticated using (id = (select public.auth_company()) and public.auth_can_manage()) with check (id = (select public.auth_company()));

create policy members_select on public.members for select to authenticated using (company_id = (select public.auth_company()));
create policy members_update on public.members for update to authenticated
  using (company_id = (select public.auth_company()) and public.auth_writable() and (user_id = auth.uid() or (coalesce(public.auth_role() in ('owner','admin'), false) and public.auth_has('team'))))
  with check (company_id = (select public.auth_company()));
create policy members_delete on public.members for delete to authenticated
  using (company_id = (select public.auth_company()) and role <> 'owner' and user_id is distinct from auth.uid() and public.auth_can_manage() and public.auth_has('team'));

create policy accounts_select on public.accounts for select to authenticated using (company_id = (select public.auth_company()));
create policy accounts_insert on public.accounts for insert to authenticated with check (company_id = (select public.auth_company()) and public.auth_can_manage());
create policy accounts_update on public.accounts for update to authenticated using (company_id = (select public.auth_company()) and public.auth_can_manage()) with check (company_id = (select public.auth_company()));
create policy accounts_delete on public.accounts for delete to authenticated using (company_id = (select public.auth_company()) and public.auth_can_manage());

create policy transactions_select on public.transactions for select to authenticated using (company_id = (select public.auth_company()));
create policy transactions_insert on public.transactions for insert to authenticated with check (company_id = (select public.auth_company()) and public.auth_can_write());
create policy transactions_update on public.transactions for update to authenticated using (company_id = (select public.auth_company()) and public.auth_can_write()) with check (company_id = (select public.auth_company()));
create policy transactions_delete on public.transactions for delete to authenticated using (company_id = (select public.auth_company()) and public.auth_can_write());

create policy scheduled_select on public.scheduled_payments for select to authenticated using (company_id = (select public.auth_company()));
create policy scheduled_insert on public.scheduled_payments for insert to authenticated with check (company_id = (select public.auth_company()) and public.auth_can_write() and public.auth_has('scheduled'));
create policy scheduled_update on public.scheduled_payments for update to authenticated using (company_id = (select public.auth_company()) and public.auth_can_write() and public.auth_has('scheduled')) with check (company_id = (select public.auth_company()));
create policy scheduled_delete on public.scheduled_payments for delete to authenticated using (company_id = (select public.auth_company()) and public.auth_can_write());

create policy approvals_select on public.approvals for select to authenticated using (company_id = (select public.auth_company()));
create policy approvals_insert on public.approvals for insert to authenticated
  with check (company_id = (select public.auth_company()) and public.auth_can_write() and public.auth_has('team') and requested_by = (select public.auth_member_id()));
create policy approvals_update on public.approvals for update to authenticated
  using (company_id = (select public.auth_company()) and public.auth_can_write() and public.auth_has('team')) with check (company_id = (select public.auth_company()));
create policy approvals_delete on public.approvals for delete to authenticated using (company_id = (select public.auth_company()) and public.auth_can_manage());

create policy invoices_select on public.invoices for select to authenticated using (company_id = (select public.auth_company()) and coalesce(public.auth_role() in ('owner','admin'), false));

create policy chat_select on public.chat_messages for select to authenticated using (user_id = auth.uid());
create policy chat_insert on public.chat_messages for insert to authenticated with check (user_id = auth.uid() and company_id = (select public.auth_company()) and public.auth_has('ask-ai'));
create policy chat_delete on public.chat_messages for delete to authenticated using (user_id = auth.uid());
-- billing_links and submissions have no policies on purpose: only service_role can touch them.

-- ---------------------------------------------------------------- privileges (nothing is open by default)
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;

grant select on public.companies, public.members, public.accounts, public.transactions, public.scheduled_payments, public.approvals, public.invoices, public.chat_messages to authenticated;

grant update (name, settings) on public.companies to authenticated;

grant update (name, role) on public.members to authenticated;
grant delete on public.members to authenticated;

grant insert (id, company_id, name, type, opening_balance) on public.accounts to authenticated;
grant update (name, type, opening_balance) on public.accounts to authenticated;
grant delete on public.accounts to authenticated;

grant insert (id, company_id, account_id, date, description, category, amount, status, approval_id) on public.transactions to authenticated;
grant update (account_id, date, description, category, amount, status) on public.transactions to authenticated;
grant delete on public.transactions to authenticated;

grant insert (id, company_id, name, amount, due_date, category, recurring, status, paid_on, last_txn_id, prev_due) on public.scheduled_payments to authenticated;
grant update (name, amount, due_date, category, recurring, status, paid_on, last_txn_id, prev_due) on public.scheduled_payments to authenticated;
grant delete on public.scheduled_payments to authenticated;

grant insert (id, company_id, title, amount, category, requested_by, requested_at, status, decided_by, decided_at) on public.approvals to authenticated;
grant update (status, decided_by, decided_at) on public.approvals to authenticated;
grant delete on public.approvals to authenticated;

grant insert (id, company_id, user_id, role, text) on public.chat_messages to authenticated;
grant delete on public.chat_messages to authenticated;

grant execute on function public.auth_member_id(), public.auth_company(), public.auth_role(), public.auth_plan(), public.auth_has(text),
  public.auth_writable(), public.auth_can_write(), public.auth_can_manage(), public.plan_has(text, text) to authenticated;

grant all on all tables    in schema public to service_role;
grant all on all functions in schema public to service_role;

-- ---------------------------------------------------------------- used by your Node server to delete a whole workspace
-- Returns the user ids of the people who belonged to it so the server can also delete their logins.
create or replace function public.delete_workspace(p_company uuid) returns setof uuid language plpgsql security definer set search_path = public as $$
begin
  return query select user_id from public.members where company_id = p_company and user_id is not null;
  delete from public.chat_messages      where company_id = p_company;
  delete from public.transactions       where company_id = p_company;
  delete from public.scheduled_payments where company_id = p_company;
  delete from public.approvals          where company_id = p_company;
  delete from public.invoices           where company_id = p_company;
  delete from public.accounts           where company_id = p_company;
  delete from public.members            where company_id = p_company;
  delete from public.companies          where id = p_company;
end $$;
revoke all on function public.delete_workspace(uuid) from public, anon, authenticated;
grant execute on function public.delete_workspace(uuid) to service_role;

-- =====================================================================
-- After running this file, in the Supabase dashboard:
--   Authentication > Providers > Email: keep "Confirm email" ON.
--   Authentication > URL Configuration: set Site URL to your site, and add pages/login.html and pages/reset-password.html as Redirect URLs.
-- =====================================================================

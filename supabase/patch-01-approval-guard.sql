-- Patch 01: fixes "an approval can only be used once" (tests.sql) and deleting a team member who made approval requests.
-- Run this ONCE in the Supabase SQL editor on a project where schema.sql was already run. It replaces one function; the trigger stays attached.
-- (New projects do not need this file: schema.sql already contains the fix.)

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

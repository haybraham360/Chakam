create type entry_side as enum ('debit', 'credit');

create table ledger_accounts (
  id bigint generated always as identity primary key,
  code text not null,
  shop_id uuid,
  normal_side entry_side not null,
  balance_kobo bigint not null default 0,
  unique nulls not distinct (code, shop_id),
  constraint shop_money_never_negative
    check (code <> 'shop_available' or balance_kobo >= 0)
);

create table ledger_transactions (
  id bigint generated always as identity primary key,
  kind text not null,
  reference text not null,
  created_at timestamptz not null default now(),
  -- Stops the same payment being recorded twice, even if our code has a bug.
  unique (kind, reference)
);

create table ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id bigint not null references ledger_transactions (id),
  account_id bigint not null references ledger_accounts (id),
  side entry_side not null,
  amount_kobo bigint not null check (amount_kobo > 0)
);

-- The balance check below looks entries up by transaction, and the daily check by account.
create index ledger_entries_transaction on ledger_entries (transaction_id);
create index ledger_entries_account on ledger_entries (account_id);

-- Entries can be added but never changed or removed.
create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception 'Ledger records cannot be changed';
end $$;

create trigger entries_are_final
  before update or delete on ledger_entries
  for each row execute function refuse_change();

create trigger transactions_are_final
  before update or delete on ledger_transactions
  for each row execute function refuse_change();

-- Truncate empties a table without touching its rows one by one, so row triggers miss it.
create trigger entries_are_never_emptied
  before truncate on ledger_entries
  for each statement execute function refuse_change();

create trigger transactions_are_never_emptied
  before truncate on ledger_transactions
  for each statement execute function refuse_change();

-- At commit, debits must equal credits.
create function check_balanced() returns trigger language plpgsql as $$
declare difference bigint;
begin
  select coalesce(sum(case when side = 'debit' then amount_kobo else -amount_kobo end), 0)
    into difference
    from ledger_entries where transaction_id = new.transaction_id;
  if difference <> 0 then
    raise exception 'Transaction % is not balanced', new.transaction_id;
  end if;
  return null;
end $$;

create constraint trigger entries_must_balance
  after insert on ledger_entries
  deferrable initially deferred
  for each row execute function check_balanced();

-- Our own accounts. Each shop gets a shop_available account when it is created.
insert into ledger_accounts (code, normal_side) values
  ('provider_cash', 'debit'),
  ('payouts_in_transit', 'credit'),
  ('fee_income', 'credit');

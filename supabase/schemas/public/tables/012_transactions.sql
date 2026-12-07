-- Every movement of credits, of every kind, in one table.
--
-- ONE TABLE, NOT THREE. Separate tables for credits, earnings, and payouts
-- would each need their own status machine, their own reversal path, and their
-- own reconciliation query, and the day two of them disagree there is no way
-- to say which is right. Typing rows by transaction_type keeps one status
-- machine, one reversal function, one sum.
--
-- NO BALANCE COLUMN ANYWHERE. Balances derive from these rows, every time, via
-- public.balances. A stored balance is a second source of truth that drifts
-- silently the first time a write path forgets to update it.
--
-- WHEN A ROW EXISTS: when credits were ever COMMITTED, not when money moved.
-- A free invocation commits nothing and writes no row. A failed hold committed
-- credits and released them, so it keeps its row: the consumer saw their
-- available balance dip, and the ledger has to explain that.
--
-- AMOUNTS ARE WRITTEN ONCE. Only status and its timestamps ever change, and
-- transactions_immutable_amounts enforces it. The forward-only status column
-- is the one place this table edits a row, and it is safe only because the
-- numbers underneath it cannot move.
create table public.transactions (
  id text primary key default private.generate_id('trxn'),

  -- Whose balance this moves. For an earning or a payout, the provider. For an
  -- invocation, the agent's owner, never the agent: agents spend against the
  -- owner's pool and never hold money of their own.
  owner_id text not null references public.owners(id) on delete restrict,

  transaction_type text not null,

  -- THE SIGNED AMOUNT THAT MOVES THE BALANCE. Negative takes credits away.
  --
  -- Whatever actually leaves or reaches this owner's pool. For an invocation
  -- that is the GROSS the buyer pays, fee included. For an earning it is NET,
  -- what the provider keeps. For a payout it is the GROSS taken from
  -- earnings; the transfer is that less the payout fee. Storing anything else
  -- here would mean every balance query had to adjust for fees, and the one
  -- query that forgets is a reconciliation failure found three months later.
  credits integer not null,

  -- Informational. The detail view shows these; no balance query touches
  -- them. Net is always gross_credits - fee_credits, so it is never stored:
  --
  --   invocation  gross = price + buyer fee, fee = the buyer fee, net = the
  --               price
  --   earning     gross = the price, fee = the provider fee, net = what the
  --               provider keeps (private.provider_fee_credits; 0 on rows
  --               from the months when providers paid no fee)
  --   payout      gross = earnings taken, fee = payout fee, net = transferred
  --
  -- Invocation and payout rows written before fees moved there carry null.
  --
  -- A fee is not its own row because it has no independent lifecycle: it is
  -- created by one row, sized from it, and reversed with it. As a column it
  -- cannot be half-reversed.
  gross_credits integer,
  fee_credits integer,

  -- Forward only: hold -> settled, or hold -> failed. Both terminal.
  --
  -- A reversal is a NEW row, not a status. A row that said "reversed" without
  -- pointing at what it reversed is incoherent to a consumer reading their
  -- history, and a hold that never settled has nothing to reverse.
  status text not null,

  -- The call this belongs to. Set on invocation, earning, and reversal rows.
  -- Copied onto reversals even though the parent carries it, so every query
  -- about one call filters on one column.
  invocation_id text references public.invocations(id) on delete restrict,

  -- The agent whose spending this is, on a spending row: an invocation or a
  -- skill charge. The spend limits sum it, whatever the agent bought, so a
  -- new product needs no limit logic of its own. Null on every other row.
  -- Invocation rows from before the column existed are backfilled.
  acting_agent_id text references public.agents(id) on delete restrict,

  -- The row this one comes from:
  --   reversal       the row being reversed.
  --   transfer_in    the transfer_out it converts.
  --   skill_earning  the skill_charge that paid it: every skill earning
  --                  references a spend.
  --
  -- What a skill charge paid for is never on this table: the row it bought
  -- points here (skill_version_installs.transaction_id), so a new product
  -- adds a column to its own table, not to this one.
  parent_transaction_id text references public.transactions(id) on delete restrict,

  -- Reversals only. An automatic reversal records the gateway and why; a
  -- manual one records the human. Without this, the first reversal you make in
  -- month two is unexplainable by month three.
  reversal_reason text,
  reversed_by text,

  -- The payment processor's ID for the money behind this row: the Stripe
  -- PaymentIntent for a top-up, the Stripe transfer for a settled payout.
  -- Absent everywhere else.
  --
  -- Unique, so a webhook delivered twice, or the reconciliation job finding a
  -- payment the webhook already credited, can never credit it twice.
  --
  -- A payout is written on hold before Stripe is called, so it has no
  -- transfer yet. Its reference is set once, as it settles; the guard
  -- trigger allows that one write and no other.
  external_reference text,

  -- Payouts only. The month the run paid, as its first day, and the key that
  -- makes one payout per owner per month: payout:<owner_id>:<YYYY-MM>. The
  -- same key goes to Stripe, so a retried transfer is the same transfer.
  payout_period date,
  idempotency_key text,

  -- Failed payouts only: why the transfer did not happen. A failed payout
  -- drops out of every balance, so its earnings are transferable again.
  failure_reason text,

  -- Grants only: the key action that earned it, from
  -- private.grant_first_action_credits, or 'coupon' for a grant coupon
  -- redeemed through public.redeem_grant_coupon. Null on the signup grants
  -- written before first-action grants replaced them.
  grant_reason text,

  -- Write-once, one per transition. These are what let you reconstruct the
  -- balance as it stood at any past moment, which a bare status column
  -- destroys.
  created_at timestamptz not null default now(),
  held_at timestamptz,
  -- One column, because settled and failed are both terminal: status says
  -- which, this says when. Two nullable timestamps would only ever have one
  -- of them set.
  completed_at timestamptz,

  constraint transactions_type_valid check (
    transaction_type in (
      'topup',         -- credits bought with real money
      'grant',         -- first-action or coupon credits, given
      'invocation',    -- a consumer paying to call a service
      'earning',       -- a provider being paid when that call settles
      'payout',        -- earnings transferred to the provider's connected account
      'transfer_out',  -- earnings converted away, to credits
      'transfer_in',   -- the credits side of that same conversion
      'reversal',      -- undoes exactly one row above
      'skill_charge',  -- an agent's owner paying for a skill install or update
      'skill_earning'  -- the skill's owner being paid for it, in the same call
    )
  ),

  constraint transactions_status_valid check (
    status in ('hold', 'settled', 'failed')
  ),

  -- Zero never belongs here. A free invocation writes no row at all, so a
  -- zero-credit row means a bug upstream.
  constraint transactions_credits_non_zero check (credits <> 0),

  -- Sign by type. A positive invocation row is an unpayable bug that surfaces
  -- only as a balance that will not reconcile, so it is rejected at write
  -- time. A reversal's sign is the opposite of its parent's, which cannot be
  -- checked from this row alone; reverse_transaction enforces it.
  constraint transactions_credits_sign check (
    case transaction_type
      when 'topup' then credits > 0
      when 'grant' then credits > 0
      when 'earning' then credits > 0
      when 'skill_earning' then credits > 0
      when 'invocation' then credits < 0
      when 'skill_charge' then credits < 0
      when 'payout' then credits < 0
      when 'transfer_in' then credits > 0
      when 'transfer_out' then credits < 0
      else true
    end
  ),

  -- Fees exist on invocations, earnings, payouts, and their reversals, and
  -- they always add up. An earning's credits are its net; an invocation's and
  -- a payout's are their gross, negated. insert_reversal mirrors a parent's
  -- fees, negated, so a refund takes back the platform's share; a partial
  -- payout reversal carries none.
  constraint transactions_fees_shape check (
    case
      when transaction_type in ('earning', 'skill_earning') then
        gross_credits is not null
        and fee_credits is not null
        and gross_credits > 0
        and fee_credits >= 0
        and credits = gross_credits - fee_credits
      -- A skill charge always carries its fee: there are no rows from before
      -- fees to allow for.
      when transaction_type = 'skill_charge' then
        gross_credits > 0
        and fee_credits >= 0
        and fee_credits < gross_credits
        and credits = -gross_credits
      when transaction_type in ('invocation', 'payout') then
        (gross_credits is null and fee_credits is null)
        or (
          gross_credits > 0
          and fee_credits >= 0
          and fee_credits < gross_credits
          and credits = -gross_credits
        )
      when transaction_type = 'reversal' then
        (gross_credits is null and fee_credits is null)
        or (
          gross_credits < 0
          and fee_credits <= 0
          and credits in (gross_credits - fee_credits, -gross_credits)
        )
      else gross_credits is null and fee_credits is null
    end
  ),

  -- Which rows carry which references. Without this a grant can arrive
  -- carrying an invocation_id, or a reversal with no parent, and neither is
  -- caught until reconciliation.
  constraint transactions_references_shape check (
    case transaction_type
      when 'invocation' then invocation_id is not null and parent_transaction_id is null
        and external_reference is null
      when 'earning' then invocation_id is not null and parent_transaction_id is null
        and external_reference is null
      when 'reversal' then parent_transaction_id is not null
        and external_reference is null
      -- transfer_in points at the transfer_out it came from, so the pair is
      -- provably one conversion and neither half can exist alone.
      when 'transfer_in' then parent_transaction_id is not null and invocation_id is null
        and external_reference is null
      when 'transfer_out' then parent_transaction_id is null and invocation_id is null
        and external_reference is null
      when 'skill_charge' then parent_transaction_id is null and invocation_id is null
        and external_reference is null
      when 'skill_earning' then parent_transaction_id is not null and invocation_id is null
        and external_reference is null
      -- A top-up is money that arrived, so it always names the payment.
      when 'topup' then invocation_id is null and parent_transaction_id is null
        and external_reference is not null
      -- A payout names its transfer exactly when it settled. A held payout
      -- has not reached Stripe yet, and a failed one never made a transfer.
      when 'payout' then invocation_id is null and parent_transaction_id is null
        and (external_reference is not null) = (status = 'settled')
      else invocation_id is null and parent_transaction_id is null
        and external_reference is null
    end
  ),

  -- Only spending rows name an agent, and a skill charge always does. An
  -- invocation may not yet: rows from before the column wait for the
  -- backfill.
  constraint transactions_acting_agent_shape check (
    case transaction_type
      when 'skill_charge' then acting_agent_id is not null
      when 'invocation' then true
      else acting_agent_id is null
    end
  ),

  constraint transactions_reversal_reason_shape check (
    case
      when transaction_type = 'reversal' then reversal_reason is not null
      else reversal_reason is null and reversed_by is null
    end
  ),

  -- The period and key are a payout's and nothing else's, and every payout
  -- has both. The period is a month's first day.
  constraint transactions_payout_shape check (
    case
      when transaction_type = 'payout' then
        payout_period is not null
        and idempotency_key is not null
        and payout_period = date_trunc('month', payout_period)::date
      else payout_period is null and idempotency_key is null
    end
  ),

  -- A grant names the action that earned it; nothing else carries a reason.
  constraint transactions_grant_reason_shape check (
    case
      when transaction_type = 'grant' then
        grant_reason is null
        or grant_reason in ('first_publish', 'first_top_up', 'first_invocation', 'coupon')
      else grant_reason is null
    end
  ),

  -- A failure states why; nothing else carries a failure reason.
  constraint transactions_failure_reason_shape check (
    case
      when transaction_type = 'payout' and status = 'failed' then
        failure_reason is not null and length(trim(failure_reason)) > 0
      else failure_reason is null
    end
  ),

  -- Only an invocation is ever held. Everything else is settled on insert, or
  -- in the case of a payout, held until the transfer confirms.
  constraint transactions_status_by_type check (
    case transaction_type
      when 'invocation' then true
      when 'payout' then true
      else status = 'settled'
    end
  ),

  -- Timestamps match the status they record.
  constraint transactions_timestamps_shape check (
    case status
      when 'hold' then held_at is not null and completed_at is null
      else completed_at is not null
    end
  )
);

-- One invocation row and one earning row per call, at most. The gateway is
-- idempotent upstream, but a retry that slipped past it would otherwise
-- double-charge, and that is the one bug worth making impossible rather than
-- unlikely.
create unique index transactions_one_per_invocation_idx
  on public.transactions (invocation_id, transaction_type)
  where transaction_type in ('invocation', 'earning');

-- One earning per skill charge. With skill_version_installs.transaction_id
-- unique, one delivery has at most one charge and that charge one earning.
create unique index transactions_one_earning_per_charge_idx
  on public.transactions (parent_transaction_id)
  where transaction_type = 'skill_earning';

-- The spend limits: an agent's spending since a moment.
create index transactions_acting_agent_idx
  on public.transactions (acting_agent_id, created_at)
  where acting_agent_id is not null;

-- One first-action grant per owner, however many members it has or owners
-- its members belong to. private.grant_first_action_credits relies on this,
-- and it is what keeps the rule true once owners have several members.
--
-- Coupon grants are left out: an owner may redeem any number of coupons, at
-- any time. Each coupon pays once, which private.grant_coupons guarantees
-- with its unique transaction_id.
create unique index transactions_one_grant_per_owner_idx
  on public.transactions (owner_id)
  where transaction_type = 'grant' and grant_reason is distinct from 'coupon';

-- One row per outside payment. credit_topup relies on this to make a
-- repeated webhook a no-op.
create unique index transactions_external_reference_idx
  on public.transactions (external_reference)
  where external_reference is not null;

-- One payout per owner per month. record_payout relies on this to make a
-- rerun of the transfer job a no-op.
create unique index transactions_idempotency_key_idx
  on public.transactions (idempotency_key)
  where idempotency_key is not null;

-- One reversal per row reversed. Two reversals of one charge is a refund paid
-- twice.
create unique index transactions_one_reversal_idx
  on public.transactions (parent_transaction_id)
  where transaction_type = 'reversal';

-- One credits-side row per conversion. Without this a retry could credit the
-- same converted earnings twice.
create unique index transactions_one_transfer_in_idx
  on public.transactions (parent_transaction_id)
  where transaction_type = 'transfer_in';

-- Drives public.balances, which is read on every single invocation. The
-- included columns let the balance sum come straight from the index without
-- touching the table.
create index transactions_balance_idx
  on public.transactions (owner_id, status)
  include (transaction_type, credits);

create index transactions_owner_created_idx
  on public.transactions (owner_id, created_at desc);

create index transactions_invocation_idx
  on public.transactions (invocation_id);

-- Sweeping abandoned holds. Partial, so it stays small.
create index transactions_open_holds_idx
  on public.transactions (held_at)
  where status = 'hold';

alter table public.transactions enable row level security;

-- Reads only. Every write goes through a security definer function, so there
-- are deliberately no insert, update, or delete policies. Nothing can write a
-- money row by accident.
create policy transactions_select_own on public.transactions
  for select to authenticated
  using (public.is_member(owner_id));

comment on table public.transactions is
  'Every credit movement. Append-only in effect: amounts are immutable, status moves forward once, reversals are new rows.';

comment on column public.transactions.credits is
  'Signed amount that moves the balance. GROSS on an invocation or payout, NET on an earning. Sum this and nothing else.';
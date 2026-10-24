-- The only place a balance is ever computed. Derived every time, never stored.
--
-- TWO POOLS, ONE LEDGER. Spendable credits and provider earnings are different
-- money: credits are bought or granted and spent on invocations; earnings are
-- accrued and leave by payout. Which pool a row belongs to is fully determined
-- by its transaction_type, so it is a CASE here rather than a column on the
-- table.
--
-- If providers should later be able to spend earnings, that is a new
-- 'transfer' transaction_type moving between the two pools, and this view
-- gains one case. No schema change.
--
-- AVAILABLE vs SETTLED. Available counts holds; settled does not. Available is
-- what the gateway checks before accepting a call, because credits promised to
-- an in-flight invocation are not free to promise again. Settled is what
-- reconciliation and payouts use, because a hold is not yet anyone's money.
--
-- A reversal is signed opposite to its parent, so it nets out by simple
-- addition. It needs no case of its own; it inherits the pool from the row it
-- reverses, which reverse_transaction copies onto it.
create or replace view public.balances
with (security_invoker = true)
as
select
  o.id as owner_id,

  -- Spendable. Holds already carry a negative sign, so an open hold reduces
  -- this with no special case, and a failed hold drops out because its status
  -- is excluded.
  coalesce(sum(t.credits) filter (
    where t.status in ('hold', 'settled')
      and t.pool = 'credits'
  ), 0)::bigint as available_credits,

  coalesce(sum(t.credits) filter (
    where t.status = 'settled'
      and t.pool = 'credits'
  ), 0)::bigint as settled_credits,

  -- Accrued but not yet paid out. Earnings insert as settled; a payout is
  -- held while its transfer is in flight, so available takes it off at once
  -- and settled only once Stripe confirms. A failed payout drops out of both.
  coalesce(sum(t.credits) filter (
    where t.status in ('hold', 'settled')
      and t.pool = 'earnings'
  ), 0)::bigint as available_earnings,

  coalesce(sum(t.credits) filter (
    where t.status = 'settled'
      and t.pool = 'earnings'
  ), 0)::bigint as settled_earnings,

  -- The fee taken from this owner's earnings, from the old model's 10%.
  -- Earnings now carry a fee of 0, because the buyer pays Varis's fee on the
  -- invocation row, so this only counts earnings written before that. It sums
  -- earning rows only, so a reversed earning's fee still counts here.
  -- Nothing reads it; platform_position is where fees are counted.
  coalesce(sum(t.fee_credits) filter (
    where t.status = 'settled'
      and t.transaction_type = 'earning'
  ), 0)::bigint as lifetime_fee_credits

from public.owners as o
left join (
  select
    tx.*,
    case
      -- A reversal belongs to whichever pool its parent did. parent_type is
      -- resolved below so this stays a plain case.
      when tx.transaction_type in ('topup', 'grant', 'invocation', 'transfer_in') then 'credits'
      when tx.transaction_type in ('earning', 'payout', 'transfer_out') then 'earnings'
      when tx.transaction_type = 'reversal' then
        case
          when parent.transaction_type in ('topup', 'grant', 'invocation', 'transfer_in') then 'credits'
          else 'earnings'
        end
    end as pool
  from public.transactions as tx
  left join public.transactions as parent
    on parent.id = tx.parent_transaction_id
) as t on t.owner_id = o.id

group by o.id;

grant select on public.balances to authenticated;

comment on view public.balances is
  'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';
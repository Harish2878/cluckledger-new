-- Migration: Add permanent historical outstanding balance snapshot columns to public.bills
-- Preserves all existing invoices, payment records, and hotel balances.

ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS previous_outstanding_paise BIGINT CHECK (previous_outstanding_paise >= 0),
  ADD COLUMN IF NOT EXISTS outstanding_balance_snapshot_paise BIGINT CHECK (outstanding_balance_snapshot_paise >= 0);

-- Backfill NULL snapshots on existing historical bills chronologically without modifying
-- any existing invoice amounts, payments, or hotel balances.
WITH ordered_bills AS (
  SELECT
    b.id,
    b.hotel_id,
    b.final_payable_paise,
    b.amount_paid_paise,
    b.created_at,
    COALESCE(h.opening_balance_paise, 0) AS opening_balance_paise,
    COALESCE(
      (
        SELECT SUM(GREATEST(0, b2.final_payable_paise))
        FROM public.bills b2
        WHERE b2.hotel_id = b.hotel_id
          AND (b2.created_at < b.created_at OR (b2.created_at = b.created_at AND b2.id < b.id))
      ),
      0
    ) AS prior_bills_paise,
    COALESCE(
      (
        SELECT SUM(GREATEST(0, p.amount_paise))
        FROM public.payments p
        WHERE p.hotel_id = b.hotel_id
          AND p.approval_status = 'Approved'
          AND p.created_at <= b.created_at
          AND (p.bill_id IS NULL OR p.bill_id <> b.id)
      ),
      0
    ) AS prior_paid_paise
  FROM public.bills b
  JOIN public.hotels h ON h.id = b.hotel_id
  WHERE b.previous_outstanding_paise IS NULL
     OR b.outstanding_balance_snapshot_paise IS NULL
)
UPDATE public.bills AS target
SET
  previous_outstanding_paise = GREATEST(0, ob.opening_balance_paise + ob.prior_bills_paise - ob.prior_paid_paise),
  outstanding_balance_snapshot_paise = GREATEST(
    0,
    ob.opening_balance_paise + ob.prior_bills_paise + GREATEST(0, ob.final_payable_paise) - (ob.prior_paid_paise + GREATEST(0, ob.amount_paid_paise))
  )
FROM ordered_bills ob
WHERE target.id = ob.id;

-- ==============================================================================
-- 008_bill_outstanding_snapshot.sql
-- Additive migration for permanent Invoice-Level Outstanding Balance Snapshots.
-- Safe to run on production: preserves all existing invoices, payments, and balances.
-- ==============================================================================

ALTER TABLE public.bills
  ADD COLUMN IF NOT EXISTS previous_outstanding_paise BIGINT CHECK (previous_outstanding_paise >= 0),
  ADD COLUMN IF NOT EXISTS outstanding_balance_snapshot_paise BIGINT CHECK (outstanding_balance_snapshot_paise >= 0);

COMMENT ON COLUMN public.bills.previous_outstanding_paise IS
  'Historical snapshot (in paise) of the hotel outstanding balance immediately before this invoice was created.';

COMMENT ON COLUMN public.bills.outstanding_balance_snapshot_paise IS
  'Historical snapshot (in paise) of the hotel total outstanding balance (amount due) at the exact moment this invoice was created.';

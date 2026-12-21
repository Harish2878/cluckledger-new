-- ==============================================================================
-- 005_security_hardening_and_audit_logs.sql
-- Additive, non-destructive security hardening migration:
--   1. Creates public.audit_logs for administrative & security event auditing
--   2. Tightens least-privilege SQL GRANTs (defense-in-depth alongside RLS)
--   3. Adds payment deduplication lookup index (never drops or modifies rows)
-- Safe to run on production when authorized by project owner.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_role TEXT NOT NULL DEFAULT 'anonymous',
  actor_name TEXT NOT NULL DEFAULT 'Anonymous',
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  ip_address TEXT,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON public.audit_logs(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor
  ON public.audit_logs(actor_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.audit_logs TO postgres, service_role;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;

DROP POLICY IF EXISTS "audit_logs_owner_select" ON public.audit_logs;
CREATE POLICY "audit_logs_owner_select"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.current_app_role() = 'owner');

-- Deduplication lookup index for rapid double-submit protection
CREATE INDEX IF NOT EXISTS idx_payments_dedup
  ON public.payments(hotel_id, amount_paise, payment_date, payment_mode, created_at DESC);

-- Partial lookup index for transaction references (non-unique to preserve any legacy data)
CREATE INDEX IF NOT EXISTS idx_payments_hotel_tx_ref
  ON public.payments(hotel_id, LOWER(transaction_ref))
  WHERE transaction_ref IS NOT NULL AND transaction_ref <> '';

-- ------------------------------------------------------------------------------
-- Least-privilege SQL GRANT hardening (defense-in-depth alongside RLS)
-- Server API routes mutate via service_role; browsers only need SELECT/Realtime
-- (and hotels only insert Pending payments via API/RLS).
-- ------------------------------------------------------------------------------
REVOKE DELETE ON TABLE public.payments FROM authenticated;
REVOKE ALL ON TABLE public.bill_sequence FROM anon, authenticated;
REVOKE ALL ON TABLE public.app_meta FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.daily_rate_history FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.hotel_opening_balance_history FROM authenticated;

-- Explicitly enforce no anonymous table access across business tables
REVOKE ALL ON TABLE
  public.hotels,
  public.hotel_opening_balance_history,
  public.users,
  public.daily_rates,
  public.daily_rate_history,
  public.bills,
  public.bill_items,
  public.payments
FROM anon;

-- ==============================================================================
-- CluckLedger — Consolidated Supabase PostgreSQL Schema, RLS, Realtime & Storage
-- Safe & Idempotent (combines migrations 001, 002, and 003)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 1. TABLES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hotels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  default_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (default_discount_paise >= 0),
  opening_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (opening_balance_paise >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.hotel_opening_balance_history (
  id TEXT PRIMARY KEY,
  hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  previous_balance_paise BIGINT NOT NULL CHECK (previous_balance_paise >= 0),
  new_balance_paise BIGINT NOT NULL CHECK (new_balance_paise >= 0),
  note TEXT NOT NULL DEFAULT '',
  updated_by_id TEXT,
  updated_by_name TEXT NOT NULL DEFAULT 'Shop Owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opening_balance_history_hotel_id
  ON public.hotel_opening_balance_history(hotel_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_hotels_updated_at ON public.hotels;
CREATE TRIGGER trg_hotels_updated_at
  BEFORE UPDATE ON public.hotels
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'hotel')),
  hotel_id TEXT REFERENCES public.hotels(id) ON DELETE SET NULL,
  shop_name TEXT NOT NULL DEFAULT 'Sri Kanakadurga Chicken Center',
  shop_contact TEXT NOT NULL DEFAULT '99489 26828',
  shop_address TEXT NOT NULL DEFAULT 'Bandlamudi Complex, Near Narayana college Amaravathi Road, Guntur, Andhra Pradesh, India.',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_hotel ON public.users(hotel_id);
CREATE INDEX IF NOT EXISTS idx_users_auth_uid ON public.users(auth_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_one_portal_per_hotel
  ON public.users(hotel_id)
  WHERE hotel_id IS NOT NULL AND role = 'hotel';

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.daily_rates (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  rate_paise BIGINT NOT NULL CHECK (rate_paise > 0),
  updated_by_id TEXT NOT NULL DEFAULT 'user_owner_1',
  updated_by_name TEXT NOT NULL DEFAULT 'Shop Owner',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.daily_rate_history (
  id TEXT PRIMARY KEY,
  rate_paise BIGINT NOT NULL CHECK (rate_paise > 0),
  previous_rate_paise BIGINT,
  updated_by_id TEXT NOT NULL,
  updated_by_name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_history_at ON public.daily_rate_history(updated_at DESC);

CREATE TABLE IF NOT EXISTS public.bill_sequence (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_seq BIGINT NOT NULL DEFAULT 1000
);

CREATE TABLE IF NOT EXISTS public.bills (
  id TEXT PRIMARY KEY,
  bill_no TEXT UNIQUE NOT NULL,
  bill_date DATE NOT NULL,
  hotel_id TEXT NOT NULL,
  hotel_name TEXT NOT NULL,
  hotel_owner_name TEXT NOT NULL DEFAULT '',
  hotel_mobile TEXT NOT NULL DEFAULT '',
  hotel_address TEXT NOT NULL DEFAULT '',
  hotel_default_discount_paise BIGINT NOT NULL DEFAULT 0,
  bill_discount_override_paise BIGINT,
  total_quantity_grams BIGINT NOT NULL CHECK (total_quantity_grams >= 0),
  total_original_paise BIGINT NOT NULL CHECK (total_original_paise >= 0),
  total_discount_paise BIGINT NOT NULL CHECK (total_discount_paise >= 0),
  final_payable_paise BIGINT NOT NULL CHECK (final_payable_paise >= 0),
  amount_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_paise >= 0),
  remaining_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (remaining_balance_paise >= 0),
  previous_outstanding_paise BIGINT CHECK (previous_outstanding_paise >= 0),
  outstanding_balance_snapshot_paise BIGINT CHECK (outstanding_balance_snapshot_paise >= 0),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('Fully Paid', 'Partially Paid', 'Pending')),
  payment_mode TEXT NOT NULL DEFAULT 'Cash' CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Credit')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bills_date ON public.bills(bill_date DESC);
CREATE INDEX IF NOT EXISTS idx_bills_hotel ON public.bills(hotel_id);
CREATE INDEX IF NOT EXISTS idx_bills_status ON public.bills(payment_status);

DROP TRIGGER IF EXISTS trg_bills_updated_at ON public.bills;
CREATE TRIGGER trg_bills_updated_at
  BEFORE UPDATE ON public.bills
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.bill_items (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES public.bills(id) ON DELETE CASCADE,
  item_no INT NOT NULL,
  item_name TEXT NOT NULL,
  quantity_grams BIGINT NOT NULL CHECK (quantity_grams > 0),
  original_rate_paise BIGINT NOT NULL CHECK (original_rate_paise >= 0),
  discount_paise BIGINT NOT NULL CHECK (discount_paise >= 0),
  final_rate_paise BIGINT NOT NULL CHECK (final_rate_paise >= 0),
  original_amount_paise BIGINT NOT NULL CHECK (original_amount_paise >= 0),
  total_discount_paise BIGINT NOT NULL CHECK (total_discount_paise >= 0),
  final_amount_paise BIGINT NOT NULL CHECK (final_amount_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_bill_items_bill ON public.bill_items(bill_id);

CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  bill_id TEXT REFERENCES public.bills(id) ON DELETE SET NULL,
  bill_no TEXT,
  hotel_id TEXT NOT NULL,
  hotel_name TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_date DATE NOT NULL,
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Credit')),
  transaction_ref TEXT,
  notes TEXT,
  approval_status TEXT NOT NULL DEFAULT 'Approved' CHECK (approval_status IN ('Pending', 'Approved', 'Rejected')),
  submitted_by_role TEXT NOT NULL DEFAULT 'owner' CHECK (submitted_by_role IN ('owner', 'hotel')),
  submitted_by_name TEXT NOT NULL DEFAULT 'Shop Owner',
  receipt_url TEXT,
  receipt_name TEXT,
  approved_at TIMESTAMPTZ,
  approved_by_name TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_hotel ON public.payments(hotel_id);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON public.payments(bill_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(approval_status);
CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments(payment_date DESC);

CREATE TABLE IF NOT EXISTS public.app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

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
CREATE INDEX IF NOT EXISTS idx_payments_dedup
  ON public.payments(hotel_id, amount_paise, payment_date, payment_mode, created_at DESC);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id TEXT PRIMARY KEY,
  hotel_id TEXT REFERENCES public.hotels(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  target_role TEXT NOT NULL DEFAULT 'hotel' CHECK (target_role IN ('hotel', 'owner')),
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Android / Web Browser',
  user_agent TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_notified_rate_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_hotel_id
  ON public.push_subscriptions(hotel_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active
  ON public.push_subscriptions(is_active)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 2. RPC & RLS HELPERS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_bill_seq()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_seq BIGINT;
BEGIN
  INSERT INTO public.bill_sequence (id, last_seq)
  VALUES (1, 1000)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.bill_sequence
  SET last_seq = last_seq + 1
  WHERE id = 1
  RETURNING last_seq INTO new_seq;

  RETURN new_seq;
END;
$$;

REVOKE ALL ON FUNCTION public.next_bill_seq() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_bill_seq() TO service_role;

CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_hotel_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT hotel_id FROM public.users WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_hotel_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_app_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_hotel_id() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS)
-- ------------------------------------------------------------------------------
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_sequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

REVOKE ALL ON TABLE
  public.hotels,
  public.hotel_opening_balance_history,
  public.users,
  public.daily_rates,
  public.daily_rate_history,
  public.bills,
  public.bill_items,
  public.payments,
  public.bill_sequence,
  public.app_meta,
  public.audit_logs,
  public.push_subscriptions
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.hotels,
  public.daily_rates,
  public.bills,
  public.bill_items,
  public.push_subscriptions
TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.payments TO authenticated;
GRANT SELECT ON TABLE public.daily_rate_history, public.hotel_opening_balance_history, public.audit_logs TO authenticated;
REVOKE DELETE ON TABLE public.payments FROM authenticated;
REVOKE ALL ON TABLE public.bill_sequence, public.app_meta FROM authenticated;

REVOKE ALL ON TABLE public.users FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE public.users FROM authenticated;
GRANT SELECT (
  id, auth_user_id, username, email, full_name, role, hotel_id,
  shop_name, shop_contact, shop_address, created_at, updated_at
) ON TABLE public.users TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.users TO service_role;

DROP POLICY IF EXISTS "users_select_self_or_owner" ON public.users;
CREATE POLICY "users_select_self_or_owner"
  ON public.users FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "hotels_owner_all" ON public.hotels;
CREATE POLICY "hotels_owner_all"
  ON public.hotels FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "hotels_self_select" ON public.hotels;
CREATE POLICY "hotels_self_select"
  ON public.hotels FOR SELECT TO authenticated
  USING (id = public.current_hotel_id());

DROP POLICY IF EXISTS "daily_rates_auth_select" ON public.daily_rates;
CREATE POLICY "daily_rates_auth_select"
  ON public.daily_rates FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('owner', 'hotel'));

DROP POLICY IF EXISTS "daily_rates_owner_write" ON public.daily_rates;
CREATE POLICY "daily_rates_owner_write"
  ON public.daily_rates FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "daily_rate_history_owner_all" ON public.daily_rate_history;
CREATE POLICY "daily_rate_history_owner_all"
  ON public.daily_rate_history FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "bills_owner_all" ON public.bills;
CREATE POLICY "bills_owner_all"
  ON public.bills FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "bills_hotel_select" ON public.bills;
CREATE POLICY "bills_hotel_select"
  ON public.bills FOR SELECT TO authenticated
  USING (hotel_id = public.current_hotel_id());

DROP POLICY IF EXISTS "bill_items_owner_all" ON public.bill_items;
CREATE POLICY "bill_items_owner_all"
  ON public.bill_items FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "bill_items_hotel_select" ON public.bill_items;
CREATE POLICY "bill_items_hotel_select"
  ON public.bill_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bills b
      WHERE b.id = bill_items.bill_id AND b.hotel_id = public.current_hotel_id()
    )
  );

DROP POLICY IF EXISTS "payments_owner_all" ON public.payments;
CREATE POLICY "payments_owner_all"
  ON public.payments FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "payments_hotel_select" ON public.payments;
CREATE POLICY "payments_hotel_select"
  ON public.payments FOR SELECT TO authenticated
  USING (hotel_id = public.current_hotel_id());

DROP POLICY IF EXISTS "payments_hotel_insert_pending" ON public.payments;
CREATE POLICY "payments_hotel_insert_pending"
  ON public.payments FOR INSERT TO authenticated
  WITH CHECK (
    hotel_id = public.current_hotel_id()
    AND approval_status = 'Pending'
    AND submitted_by_role = 'hotel'
  );

DROP POLICY IF EXISTS "bill_sequence_owner_all" ON public.bill_sequence;
CREATE POLICY "bill_sequence_owner_all"
  ON public.bill_sequence FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "app_meta_owner_all" ON public.app_meta;
CREATE POLICY "app_meta_owner_all"
  ON public.app_meta FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

ALTER TABLE public.hotel_opening_balance_history ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.hotel_opening_balance_history TO postgres, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hotel_opening_balance_history TO authenticated;

DROP POLICY IF EXISTS "opening_balance_history_owner_all" ON public.hotel_opening_balance_history;
CREATE POLICY "opening_balance_history_owner_all"
  ON public.hotel_opening_balance_history FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "opening_balance_history_hotel_select" ON public.hotel_opening_balance_history;
CREATE POLICY "opening_balance_history_hotel_select"
  ON public.hotel_opening_balance_history FOR SELECT TO authenticated
  USING (hotel_id = public.current_hotel_id());

DROP POLICY IF EXISTS "audit_logs_owner_select" ON public.audit_logs;
CREATE POLICY "audit_logs_owner_select"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "push_subscriptions_owner_all" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_all"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "push_subscriptions_hotel_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_hotel_own"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING (target_role = 'hotel' AND hotel_id = public.current_hotel_id())
  WITH CHECK (target_role = 'hotel' AND hotel_id = public.current_hotel_id());

CREATE TABLE IF NOT EXISTS public.order_requests (
  id TEXT PRIMARY KEY,
  order_no TEXT UNIQUE NOT NULL,
  hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  hotel_name TEXT NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Locked', 'Completed', 'Cancelled')),
  notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edit_deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
  locked_at TIMESTAMPTZ,
  reviewed_by_name TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.order_request_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.order_requests(id) ON DELETE CASCADE,
  item_no INT NOT NULL,
  item_name TEXT NOT NULL,
  requested_quantity_grams BIGINT NOT NULL CHECK (requested_quantity_grams > 0),
  final_quantity_grams BIGINT NOT NULL CHECK (final_quantity_grams > 0)
);

CREATE INDEX IF NOT EXISTS idx_order_requests_hotel_id ON public.order_requests(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_requests_status ON public.order_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_request_items_order_id ON public.order_request_items(order_id);

DROP TRIGGER IF EXISTS trg_order_requests_updated_at ON public.order_requests;
CREATE TRIGGER trg_order_requests_updated_at
  BEFORE UPDATE ON public.order_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.order_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_request_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.order_requests, public.order_request_items FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.order_requests, public.order_request_items TO postgres, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.order_requests, public.order_request_items TO authenticated;

DROP POLICY IF EXISTS "order_requests_owner_all" ON public.order_requests;
CREATE POLICY "order_requests_owner_all"
  ON public.order_requests FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "order_requests_hotel_select" ON public.order_requests;
CREATE POLICY "order_requests_hotel_select"
  ON public.order_requests FOR SELECT TO authenticated
  USING (hotel_id = public.current_hotel_id());

DROP POLICY IF EXISTS "order_requests_hotel_insert" ON public.order_requests;
CREATE POLICY "order_requests_hotel_insert"
  ON public.order_requests FOR INSERT TO authenticated
  WITH CHECK (hotel_id = public.current_hotel_id() AND status = 'Submitted');

DROP POLICY IF EXISTS "order_requests_hotel_update_window" ON public.order_requests;
CREATE POLICY "order_requests_hotel_update_window"
  ON public.order_requests FOR UPDATE TO authenticated
  USING (hotel_id = public.current_hotel_id() AND status = 'Submitted' AND NOW() <= edit_deadline_at)
  WITH CHECK (hotel_id = public.current_hotel_id() AND status = 'Submitted' AND NOW() <= edit_deadline_at);

DROP POLICY IF EXISTS "order_request_items_owner_all" ON public.order_request_items;
CREATE POLICY "order_request_items_owner_all"
  ON public.order_request_items FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "order_request_items_hotel_select" ON public.order_request_items;
CREATE POLICY "order_request_items_hotel_select"
  ON public.order_request_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.order_requests o
      WHERE o.id = order_request_items.order_id AND o.hotel_id = public.current_hotel_id()
    )
  );

ALTER TABLE public.order_requests REPLICA IDENTITY FULL;

-- ------------------------------------------------------------------------------
-- 4. SUPABASE REALTIME & STORAGE BUCKET
-- ------------------------------------------------------------------------------
ALTER TABLE public.daily_rates REPLICA IDENTITY FULL;
ALTER TABLE public.daily_rate_history REPLICA IDENTITY FULL;
ALTER TABLE public.bills REPLICA IDENTITY FULL;
ALTER TABLE public.payments REPLICA IDENTITY FULL;
ALTER TABLE public.hotels REPLICA IDENTITY FULL;
ALTER TABLE public.hotel_opening_balance_history REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'daily_rates'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_rates;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'daily_rate_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_rate_history;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'bills'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bills;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payments;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'hotels'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hotels;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'hotel_opening_balance_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hotel_opening_balance_history;
  END IF;
END
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 5. BOOTSTRAP METADATA (Dynamic Paper Rate & Supabase Auth Preserved via Migration)
-- ------------------------------------------------------------------------------
-- Daily Paper Rate is NOT fixed or seeded with ₹280/KG here.
-- scripts/migrate-sqlite-to-supabase.mjs preserves the live rate (e.g. ₹2,889/KG)
-- and provisions/links genuine Supabase Auth accounts in auth.users.

INSERT INTO public.bill_sequence (id, last_seq)
VALUES (1, 1000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_meta (key, value)
VALUES ('disable_demo_seed', '1')
ON CONFLICT (key) DO UPDATE SET value = '1';

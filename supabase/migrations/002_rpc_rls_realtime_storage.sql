-- ==============================================================================
-- Migration 002: Atomic Bill Sequence RPC, Row Level Security (RLS), Realtime, Storage
-- ==============================================================================

-- 1. ATOMIC BILL SEQUENCE GENERATOR RPC (server/service_role only)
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

-- 2. AUTH ROLE & HOTEL SCOPE HELPERS FOR RLS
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

-- 3. ENABLE ROW LEVEL SECURITY ON ALL APPLICATION TABLES
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_sequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;

-- Grant explicit table & schema privileges to service_role (server API routes) and authenticated (governed by RLS)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.hotels,
  public.daily_rates,
  public.daily_rate_history,
  public.bills,
  public.bill_items,
  public.payments,
  public.bill_sequence,
  public.app_meta
TO authenticated;

-- Protect users table from anon access and restrict authenticated reads cleanly
REVOKE ALL ON TABLE public.users FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE public.users FROM authenticated;
GRANT SELECT (
  id, auth_user_id, username, email, full_name, role, hotel_id,
  shop_name, shop_contact, shop_address, created_at, updated_at
) ON TABLE public.users TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.users TO service_role;

-- 4. STRICT RLS POLICIES
-- Users: authenticated users may read only their own profile; Shop Owner can view directory
DROP POLICY IF EXISTS "users_select_self_or_owner" ON public.users;
CREATE POLICY "users_select_self_or_owner"
  ON public.users FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.current_app_role() = 'owner');

-- Hotels: Owner manages all; each Hotel sees only its own hotel row
DROP POLICY IF EXISTS "hotels_owner_all" ON public.hotels;
CREATE POLICY "hotels_owner_all"
  ON public.hotels FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "hotels_self_select" ON public.hotels;
CREATE POLICY "hotels_self_select"
  ON public.hotels FOR SELECT TO authenticated
  USING (id = public.current_hotel_id());

-- Daily Paper Rate: Strictly verified CluckLedger accounts read live; ONLY Owner updates
DROP POLICY IF EXISTS "daily_rates_auth_select" ON public.daily_rates;
CREATE POLICY "daily_rates_auth_select"
  ON public.daily_rates FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('owner', 'hotel'));

DROP POLICY IF EXISTS "daily_rates_owner_write" ON public.daily_rates;
CREATE POLICY "daily_rates_owner_write"
  ON public.daily_rates FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

-- Daily Rate History: Owner read/write
DROP POLICY IF EXISTS "daily_rate_history_owner_all" ON public.daily_rate_history;
CREATE POLICY "daily_rate_history_owner_all"
  ON public.daily_rate_history FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

-- Bills: Owner manages all; each Hotel views strictly its own bills
DROP POLICY IF EXISTS "bills_owner_all" ON public.bills;
CREATE POLICY "bills_owner_all"
  ON public.bills FOR ALL TO authenticated
  USING (public.current_app_role() = 'owner')
  WITH CHECK (public.current_app_role() = 'owner');

DROP POLICY IF EXISTS "bills_hotel_select" ON public.bills;
CREATE POLICY "bills_hotel_select"
  ON public.bills FOR SELECT TO authenticated
  USING (hotel_id = public.current_hotel_id());

-- Bill Items: Owner manages all; each Hotel views items for its own bills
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

-- Payments: Owner manages & approves all; Hotel views own payments & submits only Pending rows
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

-- Bill Sequence & App Meta: Owner / Service Role only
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

-- 5. SUPABASE REALTIME PUBLICATION & REPLICA IDENTITY
ALTER TABLE public.daily_rates REPLICA IDENTITY FULL;
ALTER TABLE public.daily_rate_history REPLICA IDENTITY FULL;
ALTER TABLE public.bills REPLICA IDENTITY FULL;
ALTER TABLE public.payments REPLICA IDENTITY FULL;
ALTER TABLE public.hotels REPLICA IDENTITY FULL;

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
END
$$;

-- 6. PRIVATE SUPABASE STORAGE BUCKET FOR PAYMENT RECEIPTS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

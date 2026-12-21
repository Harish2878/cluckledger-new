-- ==============================================================================
-- 007_order_requests.sql
-- Additive migration for Hotel Order Requests with 30-Minute Edit Window & Lock
-- Safe to run on production: preserves all existing tables and data.
-- ==============================================================================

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

CREATE INDEX IF NOT EXISTS idx_order_requests_hotel_id
  ON public.order_requests(hotel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_requests_status
  ON public.order_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_request_items_order_id
  ON public.order_request_items(order_id);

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
  USING (
    hotel_id = public.current_hotel_id()
    AND status = 'Submitted'
    AND NOW() <= edit_deadline_at
  )
  WITH CHECK (
    hotel_id = public.current_hotel_id()
    AND status = 'Submitted'
    AND NOW() <= edit_deadline_at
  );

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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_requests;
  END IF;
END
$$;

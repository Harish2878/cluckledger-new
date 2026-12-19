-- ==============================================================================
-- 004_hotel_opening_balance.sql
-- Additive migration for Dynamic Hotel Registration Opening Balance & Audit Log
-- Safe to run on production: preserves all existing hotels, bills, and payments.
-- ==============================================================================

ALTER TABLE public.hotels
  ADD COLUMN IF NOT EXISTS opening_balance_paise BIGINT NOT NULL DEFAULT 0
  CHECK (opening_balance_paise >= 0);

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

ALTER TABLE public.hotel_opening_balance_history REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'hotel_opening_balance_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hotel_opening_balance_history;
  END IF;
END
$$;

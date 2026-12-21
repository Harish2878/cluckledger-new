-- ==============================================================================
-- 006_push_notifications.sql
-- Additive migration for Android / Web Push Notifications (device registrations)
-- Safe to run on production: preserves all existing tables and data.
-- ==============================================================================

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

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.push_subscriptions TO postgres, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;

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

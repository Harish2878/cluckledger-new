-- ==============================================================================
-- Migration 003: Non-Fixed Initial Bootstrap Metadata
--
-- IMPORTANT:
-- 1. Daily Paper Rate is NOT hardcoded or seeded to a fixed value here.
--    Existing rate (e.g. ₹2,889/KG in data/chicken_shop.db) is preserved by
--    scripts/migrate-sqlite-to-supabase.mjs, and the Shop Owner can edit it
--    anytime in real time across all Hotel portals.
-- 2. Authentication uses genuine Supabase Auth (auth.users). No legacy password
--    hashes are stored in public.users. Initial Shop Owner is provisioned via
--    Supabase Auth Admin API by migrate-sqlite-to-supabase.mjs or server bootstrap.
-- ==============================================================================

-- 1. Initial bill sequence
INSERT INTO public.bill_sequence (id, last_seq)
VALUES (1, 1000)
ON CONFLICT (id) DO NOTHING;

-- 2. Disable legacy demo sample seeding permanently
INSERT INTO public.app_meta (key, value)
VALUES ('disable_demo_seed', '1')
ON CONFLICT (key) DO UPDATE SET value = '1';

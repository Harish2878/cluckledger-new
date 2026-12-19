-- ==============================================================================
-- Migration 001: Initial CluckLedger PostgreSQL Schema
-- Chicken Shop & Hotel Billing Management System
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. HOTELS TABLE (Individual discounts & contact details)
CREATE TABLE IF NOT EXISTS public.hotels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  default_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (default_discount_paise >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_hotels_updated_at ON public.hotels;
CREATE TRIGGER trg_hotels_updated_at
  BEFORE UPDATE ON public.hotels
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. USERS TABLE (App roles & shop metadata linked strictly to Supabase Auth auth.users)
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

-- 3. DYNAMIC DAILY PAPER RATE & AUDIT HISTORY (Editable anytime by Shop Owner)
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

-- 4. BILL SEQUENCE TABLE (Invoice counter CS-YYYY-XXXX)
CREATE TABLE IF NOT EXISTS public.bill_sequence (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_seq BIGINT NOT NULL DEFAULT 1000
);

-- 5. BILLS TABLE (Preserves historical invoices & hotel snapshot even if hotel updated/removed)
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

-- 6. BILL LINE ITEMS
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

-- 7. PAYMENTS TABLE (Owner recorded + Hotel submitted/pending/approved/rejected + receipt refs)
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

-- 8. APP METADATA
CREATE TABLE IF NOT EXISTS public.app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

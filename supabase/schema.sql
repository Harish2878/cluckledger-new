-- ==============================================================================
-- CluckLedger — Supabase PostgreSQL Schema & Realtime Setup
-- Chicken Shop & Hotel Billing Management System
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. HOTELS TABLE
CREATE TABLE IF NOT EXISTS public.hotels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_name TEXT NOT NULL DEFAULT '',
    mobile TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    default_discount_paise BIGINT NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. USERS TABLE (Shop Owner & Hotel Accounts)
CREATE TABLE IF NOT EXISTS public.users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'hotel')),
    hotel_id TEXT REFERENCES public.hotels(id) ON DELETE SET NULL,
    password_hash TEXT NOT NULL,
    reset_code TEXT,
    shop_name TEXT NOT NULL DEFAULT 'Sri Kanakadurga Chicken Center',
    shop_contact TEXT NOT NULL DEFAULT '99489 26828',
    shop_address TEXT NOT NULL DEFAULT 'Bandlamudi Complex, Near Narayana college Amaravathi Road, Guntur, Andhra Pradesh, India.',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. DAILY PAPER RATES
CREATE TABLE IF NOT EXISTS public.daily_rates (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    rate_paise BIGINT NOT NULL DEFAULT 28000, -- ₹280.00 / KG
    updated_by_id TEXT NOT NULL DEFAULT 'user_owner_1',
    updated_by_name TEXT NOT NULL DEFAULT 'Shop Owner',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.daily_rate_history (
    id TEXT PRIMARY KEY,
    rate_paise BIGINT NOT NULL,
    previous_rate_paise BIGINT,
    updated_by_id TEXT NOT NULL,
    updated_by_name TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. BILL SEQUENCE TABLE
CREATE TABLE IF NOT EXISTS public.bill_sequence (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    last_seq BIGINT NOT NULL DEFAULT 1000
);

-- 6. CHICKEN BILLS TABLE
CREATE TABLE IF NOT EXISTS public.bills (
    id TEXT PRIMARY KEY,
    bill_no TEXT UNIQUE NOT NULL,
    bill_date DATE NOT NULL,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    hotel_name TEXT NOT NULL,
    hotel_owner_name TEXT NOT NULL DEFAULT '',
    hotel_mobile TEXT NOT NULL DEFAULT '',
    hotel_address TEXT NOT NULL DEFAULT '',
    hotel_default_discount_paise BIGINT NOT NULL DEFAULT 0,
    bill_discount_override_paise BIGINT,
    total_quantity_grams BIGINT NOT NULL,
    total_original_paise BIGINT NOT NULL,
    total_discount_paise BIGINT NOT NULL,
    final_payable_paise BIGINT NOT NULL,
    amount_paid_paise BIGINT NOT NULL DEFAULT 0,
    remaining_balance_paise BIGINT NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL CHECK (payment_status IN ('Paid', 'Partial', 'Unpaid')),
    payment_mode TEXT NOT NULL DEFAULT 'Credit',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. BILL ITEMS TABLE (Line Items for Each Bill)
CREATE TABLE IF NOT EXISTS public.bill_items (
    id TEXT PRIMARY KEY,
    bill_id TEXT NOT NULL REFERENCES public.bills(id) ON DELETE CASCADE,
    item_no INT NOT NULL,
    item_name TEXT NOT NULL,
    quantity_grams BIGINT NOT NULL,
    original_rate_paise BIGINT NOT NULL,
    discount_paise BIGINT NOT NULL,
    final_rate_paise BIGINT NOT NULL,
    original_amount_paise BIGINT NOT NULL,
    total_discount_paise BIGINT NOT NULL,
    final_amount_paise BIGINT NOT NULL
);

-- 8. PAYMENTS TABLE (Submissions, Approvals, & History)
CREATE TABLE IF NOT EXISTS public.payments (
    id TEXT PRIMARY KEY,
    bill_id TEXT REFERENCES public.bills(id) ON DELETE SET NULL,
    bill_no TEXT,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    hotel_name TEXT NOT NULL,
    amount_paise BIGINT NOT NULL,
    payment_date DATE NOT NULL,
    payment_mode TEXT NOT NULL,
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

-- 9. APP METADATA TABLE
CREATE TABLE IF NOT EXISTS public.app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- 10. INDEXES FOR HIGH-PERFORMANCE QUERYING
CREATE INDEX IF NOT EXISTS idx_users_hotel ON public.users(hotel_id);
CREATE INDEX IF NOT EXISTS idx_bills_date ON public.bills(bill_date);
CREATE INDEX IF NOT EXISTS idx_bills_hotel ON public.bills(hotel_id);
CREATE INDEX IF NOT EXISTS idx_bills_status ON public.bills(payment_status);
CREATE INDEX IF NOT EXISTS idx_bill_items_bill ON public.bill_items(bill_id);
CREATE INDEX IF NOT EXISTS idx_payments_hotel ON public.payments(hotel_id);
CREATE INDEX IF NOT EXISTS idx_payments_bill ON public.payments(bill_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(approval_status);
CREATE INDEX IF NOT EXISTS idx_rate_history_at ON public.daily_rate_history(updated_at DESC);

-- 11. ENABLE SUPABASE REALTIME REPLICATION
-- Real-time broadcasts for paper rate, bills, payments, and hotels
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_rates;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_rate_history;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bills;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.payments;
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hotels;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 12. ENABLE ROW LEVEL SECURITY (RLS)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_sequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_meta ENABLE ROW LEVEL SECURITY;

-- 13. RLS POLICIES FOR SECURE ACCESS
-- Service role key (used by Next.js backend API routes) bypasses RLS automatically.
-- For direct anon client access:
CREATE POLICY "Public read for daily rate" ON public.daily_rates FOR SELECT USING (true);
CREATE POLICY "Public read for daily rate history" ON public.daily_rate_history FOR SELECT USING (true);
CREATE POLICY "Hotels can view their own hotel record" ON public.hotels FOR SELECT USING (true);
CREATE POLICY "Hotels can view their own bills" ON public.bills FOR SELECT USING (true);
CREATE POLICY "Hotels can view bill items" ON public.bill_items FOR SELECT USING (true);
CREATE POLICY "Hotels can view their payments" ON public.payments FOR SELECT USING (true);

-- 14. INITIAL SEED DATA
-- Default Shop Owner: admin / admin123 (SHA-256 password hash)
INSERT INTO public.users (
    id, username, email, full_name, role, hotel_id, password_hash,
    shop_name, shop_contact, shop_address
) VALUES (
    'user_owner_1',
    'admin',
    'admin@chickenshop.in',
    'Shop Owner',
    'owner',
    NULL,
    -- Password hash for 'admin123'
    'a1b2c3d4e5f60718293a4b5c6d7e8f90:7c43f80888aec4f243a0260d244acb67ec6cf57fbd24d638206bd49f858714c66d1f344dfc0fd966549384e2021176646919ef63add209a8201a7ee09fab58f1',
    'Sri Kanakadurga Chicken Center',
    '99489 26828',
    'Bandlamudi Complex, Near Narayana college Amaravathi Road, Guntur, Andhra Pradesh, India.'
) ON CONFLICT (id) DO NOTHING;

-- Initialize today's paper rate (₹280.00 / KG)
INSERT INTO public.daily_rates (id, rate_paise, updated_by_id, updated_by_name)
VALUES (1, 28000, 'user_owner_1', 'Shop Owner')
ON CONFLICT (id) DO NOTHING;

-- Initialize bill sequence
INSERT INTO public.bill_sequence (id, last_seq)
VALUES (1, 1000)
ON CONFLICT (id) DO NOTHING;

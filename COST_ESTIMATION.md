# CluckLedger — Capacity Model & Estimated Monthly Cost (INR)

> **Important**: Estimates below are approximate planning figures converted at **1 USD ≈ ₹85 INR** based on typical Supabase and Vercel published tier structures. Verify live pricing directly on [vercel.com/pricing](https://vercel.com/pricing) and [supabase.com/pricing](https://supabase.com/pricing) before enabling any paid plan. **No paid subscriptions or billing alerts have been activated.**

## 1. Capacity Assumptions
- Average shop bills: **5 bills / hotel / day** (~150 bills / hotel / month)
- Average hotel payment submissions with receipt: **10 / hotel / month** (~500 KB compressed image avg, max 5 MB)
- Real-time listeners: 1 persistent WebSocket channel per active concurrent tab
- Polling fallback: 20s silent poll per active open tab

## 2. Scaling Model

| Tier | Registered Hotels (Users) | Est. Daily Active Users | Est. Concurrent Users | Est. Monthly Bills | Est. Storage / Month | Recommended Stack |
| --- | --- | --- | --- | --- | --- | --- |
| **Starter** | 100 | 40–60 | 10–20 | ~15,000 | ~500 MB receipts | Vercel Hobby/Pro + Supabase Free or Pro |
| **Growth** | 1,000 | 300–500 | 60–150 | ~150,000 | ~5 GB receipts | Vercel Pro + Supabase Pro (add pagination) |
| **Scale** | 10,000 | 2,500–4,000 | 400–1,000 | ~1.5M | ~50 GB receipts | Vercel Pro/Team + Supabase Pro/Large + Upstash Redis + CDN |
| **Enterprise** | 100,000 | 20,000–35,000 | 3,000–8,000 | ~15M | ~500 GB receipts | Multi-region Compute + Read Replicas + Dedicated PgBouncer + WAF + S3/R2 archive |

## 3. Current Architectural Bottlenecks to Address Above 1,000 Hotels
- `supabaseListBills` / `supabaseListPayments` / `supabaseListHotels` currently fetch full tables without cursor pagination. Add server-side pagination + SQL aggregate RPCs before scaling past ~1,000–5,000 bills.
- In-memory rate limiter (`checkRateLimit`) is per serverless instance; add Upstash Redis or Vercel WAF above Starter scale.
- Disable/increase the 20s silent polling fallback when Supabase Realtime WebSocket is connected to lower egress and function invocations.

## 4. Estimated Monthly Operating Cost (INR)

| Component | Current / Trial (< 100 users) | Commercial Production (~1,000 users) | High Growth (~10,000 users) |
| --- | --- | --- | --- |
| **Vercel Hosting** | ₹0 (Hobby — non-commercial only) | ~₹1,700 / mo (Pro, \$20/seat) | ~₹3,400–₹8,500 / mo (Pro + bandwidth) |
| **Supabase (DB, Auth, Realtime, Storage)** | ₹0 (Free: 500 MB DB, 1 GB storage, pauses after 7d idle) | ~₹2,125 / mo (Pro, \$25 base + usage) | ~₹6,500–₹15,000 / mo (Compute + storage egress) |
| **Custom Domain (`.in` / `.com`)** | ~₹70–₹120 / mo amortized | ~₹70–₹120 / mo amortized | ~₹70–₹120 / mo amortized |
| **Global Rate Limiting (Upstash Redis)** | ₹0 (free tier) | ₹0–₹850 / mo | ~₹1,500–₹3,500 / mo |
| **Transactional SMTP (Resend / Brevo)** | ₹0 (free tier) | ₹0–₹1,700 / mo | ~₹1,700–₹4,250 / mo |
| **Total Estimate** | **₹0 – ₹120 / mo** *(non-commercial limits)* | **~₹3,900 – ₹6,500 / mo** | **~₹13,200 – ₹31,400 / mo** |

> **Cost-saving note**: Move to Supabase Pro + Vercel Pro before commercial client onboarding to avoid Vercel Hobby commercial-use restrictions and Supabase Free 7-day inactivity pausing.

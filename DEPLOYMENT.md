# BuildTek Events Referral & Partner Tracking System — Deployment & Operations Guide

## 1. Architecture Overview
- **Static Frontend (`AWS Amplify` / any CDN)**:
  - Summit landing page (`aisecsummit.html`), registration portal (`ai-sec-register.html`), partner portal (`aisecsummit-partners.html`), and static redirect bridge (`r/nuoecurity/index.html`).
  - Client attribution engine (`assets/ai-sec/referral-tracker.js` + `assets/ai-sec/config.js` + `assets/ai-sec/main.js`).
  - Private admin SPA (`admin/referrals/index.html`, `admin/referrals/app.js`, `admin/referrals/styles.css`).
- **Backend Server (`Node.js >= 22`, zero external npm dependencies, built-in `node:sqlite`)**:
  - Entrypoint: `server/index.js` (`npm start`)
  - Migrations & seed: `server/db/migrations/001_initial_referral_schema.sql`, `server/db/schema.sql`, `server/db/database.js`
  - Public API + Branded Redirects: `GET /r/:code`, `GET /api/partners/validate`, `POST /api/track`, `POST /api/registrations`, `GET /api/registrations/:id/status`, `POST /api/webhooks/razorpay`
  - Protected Admin API (`/api/admin/*`) with `scrypt` password hashing, `HttpOnly; SameSite=Strict` HMAC-SHA256 signed session cookies, QR code SVG/PNG binary generator, and CSV exporters.

---

## 2. Production Deployment Steps

### Step A — Deploy the Backend Runtime (Free/Low-Cost Persistent Node Host)
Because `buildtekevents.com` currently hosts static files via AWS Amplify (`amplify.yml`), run the Node.js + SQLite backend on a Node host with persistent disk storage (e.g., Render, Railway, Fly.io with volume, or an AWS Lightsail / EC2 Ubuntu instance):

1. Clone the repository on the server (requires Node.js 22+):
   ```bash
   node -v   # must be >= v22.0.0
   ```
2. Generate a strong password hash and random session secret:
   ```bash
   npm run hash-password -- "YOUR_STRONG_ADMIN_PASSWORD"
   openssl rand -hex 32
   ```
3. Create `.env` from `.env.example` (never commit `.env`):
   ```env
   PORT=3080
   HOST=0.0.0.0
   NODE_ENV=production
   PUBLIC_BASE_URL=https://buildtekevents.com
   ALLOWED_ORIGINS=https://buildtekevents.com,https://www.buildtekevents.com
   TRUST_PROXY=true
   SQLITE_PATH=/var/data/buildtek/referrals.sqlite

   ADMIN_USERNAME=admin
   ADMIN_PASSWORD_HASH=scrypt:...
   SESSION_SECRET=... # 64-char hex from openssl rand -hex 32
   IP_HASH_SALT=...     # 32-char random string

   RAZORPAY_WEBHOOK_SECRET=... # From Razorpay Dashboard -> Webhooks
   RAZORPAY_KEY_ID=            # Optional: enables personalized payment links with notes.registration_id
   RAZORPAY_KEY_SECRET=        # Optional: enables personalized payment links

   GA4_MEASUREMENT_ID=G-HJL88YELRT
   GA4_API_SECRET=             # Optional: GA4 Admin -> Data Streams -> Measurement Protocol API secrets
   GOOGLE_SHEETS_WEBHOOK_URL=  # Optional: Deployed scripts/google_apps_script_sheets_sync.js URL
   ```
4. Initialize database schema & seed NUOecurity:
   ```bash
   npm run migrate && npm run seed
   ```
5. Start the server (via `systemd` or PM2):
   ```bash
   npm start
   ```

### Step B — Connect `buildtekevents.com` (AWS Amplify Rewrites & Redirects)
In AWS Amplify Console -> **Hosting -> Rewrites and redirects**, add reverse-proxy (`200 Rewrite`) rules before any catch-all rule:

| Source Address | Target Address | Type |
|---|---|---|
| `/api/<*>` | `https://YOUR_BACKEND_HOST/api/<*>` | `200 (Rewrite)` |
| `/r/<*>` | `https://YOUR_BACKEND_HOST/r/<*>` | `200 (Rewrite)` |
| `/admin/<*>` | `https://YOUR_BACKEND_HOST/admin/<*>` | `200 (Rewrite)` |
| `/health` | `https://YOUR_BACKEND_HOST/health` | `200 (Rewrite)` |

Then enable API mode in `assets/ai-sec/config.js`:
```js
referral: {
    sameOriginApiEnabled: true, // set to true once /api/* rewrite is active in Amplify
    ...
}
```
*(Alternatively, if using a separate subdomain such as `https://referrals.buildtekevents.com` without Amplify rewrites, set `apiBaseUrl: "https://referrals.buildtekevents.com"` in `assets/ai-sec/config.js`, and keep `r/nuoecurity/index.html` or Cloudflare Worker for `/r/*` redirects.)*

### Step C — Configure Razorpay Webhooks
1. Log in to **Razorpay Dashboard -> Account & Settings -> Webhooks -> + Add New Webhook**.
2. Set Webhook URL: `https://buildtekevents.com/api/webhooks/razorpay` (or `https://YOUR_BACKEND_HOST/api/webhooks/razorpay`).
3. Copy your strong Webhook Secret into `RAZORPAY_WEBHOOK_SECRET`.
4. Subscribe to events:
   - `payment.captured`
   - `payment_link.paid`
   - `order.paid`
   - `payment.failed`
   - `refund.processed`
   - `refund.created`
5. *(Recommended)* Supply `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` so each Standard Virtual Pass registration dynamically receives a Razorpay payment link stamped with `notes.registration_id`, `notes.partner_id`, and `notes.referral_code`, plus automatic redirect back to `/ai-sec-register.html?reg_id=...`. Even with static `rzp.io` links, webhook reconciliation matches by customer email/phone against pending registrations.

### Step D — Optional Free Google Sheets Sync & GA4 Server-Side Purchase/Refund
- **Google Sheets ($0):** Deploy `scripts/google_apps_script_sheets_sync.js` as a Google Apps Script Web App and set `GOOGLE_SHEETS_WEBHOOK_URL`.
- **GA4 Measurement Protocol ($0):** Create an API secret in GA4 Data Stream `G-HJL88YELRT` and set `GA4_API_SECRET` so verified webhook `purchase` and `refund` events are reported server-side even if the delegate closes the browser tab after payment.

---

## 3. Adding Future Partners & Events

1. Sign in to the private dashboard at `/admin/referrals/`.
2. **New Summit / Event**: Click **+ NEW EVENT** -> enter Event Name, Slug, Date, Landing Path, and Default Campaign -> **CREATE EVENT**.
3. **New Partner**: Click **+ ADD PARTNER** -> choose Event, Partner Name, Category (`Community Partner`, `Media Partner`, `Strategic Partner`, `Affiliate Partner`, `Sponsorship Partner`, `Individual Referrer`), Referral Code, UTM Defaults, Partnership Model, Commission %, Target, Complimentary Quota, and Status -> **SAVE PARTNER**.
4. Open **REPORT & QR** on the partner row to:
   - Copy the primary referral link (`?ref=<code>`), UTM link (`?utm_source=...`), or branded short link (`/r/<code>`).
   - Copy channel-specific links for **LinkedIn**, **Instagram**, **Email**, and **Website**, or generate custom `utm_content` links.
   - Download vector **SVG** or raster **PNG** QR codes.
5. **Complimentary Passes**: Never issued automatically. When a Community Partner completes promotional commitments, locate their pending Standard Pass delegate in the Registrations table, click **APPROVE COMP**, and enter the verification note.


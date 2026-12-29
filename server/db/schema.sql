-- Canonical Schema Snapshot for BuildTek Events Referral Tracking System
-- Source of truth is server/db/migrations/001_initial_referral_schema.sql.
-- Run `npm run migrate && npm run seed` to initialize or upgrade SQLite.

-- Entities:
--   schema_migrations  : Tracks applied SQL migration files idempotently.
--   events             : Multi-event registry (initially AI-Sec Global Virtual Summit 2027, 2027-02-12).
--   partners           : Community, Media, Strategic, Affiliate, Sponsorship & Individual Referrer partners.
--   partner_links      : Pre-built & custom channel links (Website, LinkedIn, Instagram, Email, Short Redirect).
--   visitors           : 30-day first-party visitor attribution storing separate first-touch and last-touch partner data.
--   referral_clicks    : Bot-filtered referral link clicks and landing entries.
--   tracking_events    : Deduplicated funnel events (referral_visit, registration_click, registration_start, registration_complete, purchase, refund).
--   registrations      : Full registration attribution + active dedupe key + server payment status reconciliation.
--   payment_transactions : Server-verified webhook transactions & manual complimentary/refund audit trail.
--   webhook_logs       : Webhook verification & processing telemetry.
--   admin_audit_logs   : Admin actions log (partner updates, complimentary pass approvals, payment updates).


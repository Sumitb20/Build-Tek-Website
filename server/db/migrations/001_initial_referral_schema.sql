-- Migration 001: Initial BuildTek Events Referral & Partner Attribution Schema
-- Compatible with SQLite 3.45+ (node:sqlite DatabaseSync).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    event_date TEXT NOT NULL,
    landing_path TEXT NOT NULL DEFAULT '/aisecsummit.html',
    registration_path TEXT NOT NULL DEFAULT '/ai-sec-register.html',
    default_campaign TEXT NOT NULL DEFAULT 'aisec2027',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'upcoming', 'completed', 'archived')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    partner_name TEXT NOT NULL,
    partner_type TEXT NOT NULL CHECK (
        partner_type IN (
            'Community Partner',
            'Media Partner',
            'Strategic Partner',
            'Affiliate Partner',
            'Sponsorship Partner',
            'Individual Referrer'
        )
    ),
    referral_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    utm_source_alias TEXT NOT NULL COLLATE NOCASE,
    default_utm_medium TEXT NOT NULL DEFAULT 'community_partner',
    default_utm_campaign TEXT NOT NULL DEFAULT 'aisec2027',
    partnership_type TEXT NOT NULL DEFAULT 'Non-financial',
    commission_rate REAL NOT NULL DEFAULT 0.0,
    mandatory_target TEXT NOT NULL DEFAULT 'None',
    complimentary_passes_limit INTEGER NOT NULL DEFAULT 0 CHECK (complimentary_passes_limit >= 0),
    complimentary_passes_approved INTEGER NOT NULL DEFAULT 0 CHECK (complimentary_passes_approved >= 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_partners_event ON partners(event_id);
CREATE INDEX IF NOT EXISTS idx_partners_utm_alias ON partners(utm_source_alias);
CREATE INDEX IF NOT EXISTS idx_partners_status ON partners(status);

CREATE TABLE IF NOT EXISTS partner_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    partner_id INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    channel TEXT NOT NULL DEFAULT 'website',
    label TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL,
    utm_medium TEXT NOT NULL,
    utm_campaign TEXT NOT NULL,
    utm_content TEXT NOT NULL DEFAULT '',
    full_url TEXT NOT NULL,
    short_url TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (partner_id, channel, utm_content)
);

CREATE INDEX IF NOT EXISTS idx_partner_links_partner ON partner_links(partner_id);

CREATE TABLE IF NOT EXISTS visitors (
    visitor_id TEXT PRIMARY KEY,
    first_touch_partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    first_touch_code TEXT NOT NULL DEFAULT '',
    first_touch_source TEXT NOT NULL DEFAULT '',
    first_touch_medium TEXT NOT NULL DEFAULT '',
    first_touch_campaign TEXT NOT NULL DEFAULT '',
    first_touch_content TEXT NOT NULL DEFAULT '',
    first_touch_at TEXT NOT NULL,
    last_touch_partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    last_touch_code TEXT NOT NULL DEFAULT '',
    last_touch_source TEXT NOT NULL DEFAULT '',
    last_touch_medium TEXT NOT NULL DEFAULT '',
    last_touch_campaign TEXT NOT NULL DEFAULT '',
    last_touch_content TEXT NOT NULL DEFAULT '',
    last_touch_at TEXT NOT NULL,
    attribution_expires_at TEXT NOT NULL,
    consent_state TEXT NOT NULL DEFAULT 'functional',
    last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ip_hash TEXT NOT NULL DEFAULT '',
    ua_hash TEXT NOT NULL DEFAULT '',
    is_bot INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_visitors_last_partner ON visitors(last_touch_partner_id);
CREATE INDEX IF NOT EXISTS idx_visitors_expires ON visitors(attribution_expires_at);

CREATE TABLE IF NOT EXISTS referral_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    partner_id INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    visitor_id TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    referral_code TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'direct_ref',
    entry_type TEXT NOT NULL DEFAULT 'short_redirect' CHECK (entry_type IN ('short_redirect', 'query_ref', 'utm_alias', 'returning_visit')),
    landing_url TEXT NOT NULL DEFAULT '',
    http_referrer TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_medium TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    utm_content TEXT NOT NULL DEFAULT '',
    utm_term TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    is_bot INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT UNIQUE,
    clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_clicks_partner_date ON referral_clicks(partner_id, clicked_at);
CREATE INDEX IF NOT EXISTS idx_clicks_visitor ON referral_clicks(visitor_id);

CREATE TABLE IF NOT EXISTS tracking_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    visitor_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'referral_visit',
            'registration_click',
            'registration_start',
            'registration_complete',
            'purchase',
            'refund',
            'invalid_referral_attempt'
        )
    ),
    referral_code TEXT NOT NULL DEFAULT '',
    page_url TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_medium TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    utm_content TEXT NOT NULL DEFAULT '',
    meta_json TEXT NOT NULL DEFAULT '{}',
    is_bot INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_events_partner_type ON tracking_events(partner_id, event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_events_type_date ON tracking_events(event_type, created_at);

CREATE TABLE IF NOT EXISTS registrations (
    id TEXT PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    partner_name_snapshot TEXT NOT NULL DEFAULT '',
    referral_code TEXT NOT NULL DEFAULT '',
    first_touch_partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    first_touch_code TEXT NOT NULL DEFAULT '',
    first_touch_timestamp TEXT NOT NULL DEFAULT '',
    visitor_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL,
    work_email TEXT NOT NULL COLLATE NOCASE,
    phone TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL DEFAULT '',
    organization TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    linkedin_url TEXT NOT NULL DEFAULT '',
    pass_tier TEXT NOT NULL DEFAULT 'standard' CHECK (pass_tier IN ('standard', 'executive', 'provider')),
    pass_type TEXT NOT NULL,
    amount_expected REAL NOT NULL DEFAULT 0.0,
    currency TEXT NOT NULL DEFAULT 'USD',
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
        payment_status IN ('pending', 'paid', 'complimentary', 'cancelled', 'refunded', 'failed')
    ),
    amount_paid REAL NOT NULL DEFAULT 0.0,
    transaction_id TEXT NOT NULL DEFAULT '',
    payment_provider TEXT NOT NULL DEFAULT '',
    payment_link_url TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_medium TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    utm_content TEXT NOT NULL DEFAULT '',
    utm_term TEXT NOT NULL DEFAULT '',
    http_referrer TEXT NOT NULL DEFAULT '',
    tax_invoice_requested INTEGER NOT NULL DEFAULT 0,
    dedupe_email_event_key TEXT NOT NULL,
    registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reg_active_dedupe
    ON registrations(dedupe_email_event_key)
    WHERE payment_status NOT IN ('cancelled', 'refunded', 'failed');

CREATE INDEX IF NOT EXISTS idx_reg_partner_date ON registrations(partner_id, registered_at);
CREATE INDEX IF NOT EXISTS idx_reg_email ON registrations(work_email);
CREATE INDEX IF NOT EXISTS idx_reg_status ON registrations(payment_status);

CREATE TABLE IF NOT EXISTS payment_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    registration_id TEXT REFERENCES registrations(id) ON DELETE SET NULL,
    partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
    provider TEXT NOT NULL DEFAULT 'razorpay',
    gateway_event_id TEXT NOT NULL UNIQUE,
    transaction_id TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    payment_link_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    status TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0.0,
    currency TEXT NOT NULL DEFAULT 'USD',
    signature_verified INTEGER NOT NULL DEFAULT 0,
    raw_payload_json TEXT NOT NULL DEFAULT '{}',
    processed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_pay_tx_reg ON payment_transactions(registration_id);
CREATE INDEX IF NOT EXISTS idx_pay_tx_id ON payment_transactions(transaction_id);

CREATE TABLE IF NOT EXISTS webhook_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,
    event_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL DEFAULT '',
    signature_valid INTEGER NOT NULL DEFAULT 0,
    http_status INTEGER NOT NULL DEFAULT 200,
    processing_note TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL DEFAULT 'admin',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);


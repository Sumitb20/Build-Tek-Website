import crypto from 'node:crypto';
import {
  sanitizeReferralCode,
  sanitizeText,
  normalizeEmail,
  normalizePhoneDigits,
  verifyRazorpaySignature,
  escapeCsvCell
} from './security.js';
import { sendGa4ServerEvent } from './ga4-mp.js';
import { syncToGoogleSheetsWebhook } from './sheets-webhook.js';
import { syncPartnerLinks } from '../db/database.js';

export const ALLOWED_PARTNER_TYPES = [
  'Community Partner',
  'Media Partner',
  'Strategic Partner',
  'Affiliate Partner',
  'Sponsorship Partner',
  'Individual Referrer'
];

export const PASS_CATALOG = {
  standard: {
    tier: 'standard',
    label: 'Standard Virtual Pass ($199 USD)',
    amount: 199,
    currency: 'USD',
    defaultPaymentLink: 'https://rzp.io/rzp/i0saXC2M'
  },
  executive: {
    tier: 'executive',
    label: 'Executive Delegate Pass ($399 USD)',
    amount: 399,
    currency: 'USD',
    defaultPaymentLink: 'https://rzp.io/rzp/0WlrjSCw'
  },
  provider: {
    tier: 'provider',
    label: 'Solution Provider Pass ($999 USD)',
    amount: 999,
    currency: 'USD',
    defaultPaymentLink: 'https://rzp.io/rzp/lsBnDSki'
  }
};

export function inferPassTier(rawPassType = '', rawTier = '') {
  const tierNorm = String(rawTier || '').trim().toLowerCase();
  if (PASS_CATALOG[tierNorm]) return PASS_CATALOG[tierNorm];
  const s = String(rawPassType || '').toLowerCase();
  if (s.includes('provider') || s.includes('999')) return PASS_CATALOG.provider;
  if (s.includes('executive') || s.includes('399') || s.includes('ciso')) return PASS_CATALOG.executive;
  return PASS_CATALOG.standard;
}

export function resolveEvent(db, eventSlugOrId) {
  if (typeof eventSlugOrId === 'number' || /^\d+$/.test(String(eventSlugOrId || ''))) {
    const byId = db.prepare('SELECT * FROM events WHERE id = ?').get(Number(eventSlugOrId));
    if (byId) return byId;
  }
  if (eventSlugOrId) {
    const bySlug = db.prepare('SELECT * FROM events WHERE lower(slug) = lower(?)').get(String(eventSlugOrId).trim());
    if (bySlug) return bySlug;
  }
  return db.prepare("SELECT * FROM events WHERE status = 'active' ORDER BY id ASC LIMIT 1").get() || null;
}

/**
 * Strictly validate referral codes or UTM source aliases against DB.
 * Returns { valid, reason, partner } where disabled or unknown partners never receive attribution.
 */
export function resolvePartnerByInput(db, { ref = '', utmSource = '' } = {}) {
  const cleanRef = sanitizeReferralCode(ref);
  const cleanSource = sanitizeReferralCode(utmSource);
  const candidate = cleanRef || cleanSource;

  if (!candidate) {
    return { valid: false, reason: 'none', candidate: '', partner: null };
  }

  let row = null;
  if (cleanRef) {
    row = db
      .prepare(
        `SELECT p.*, e.slug AS event_slug, e.name AS event_name, e.event_date, e.landing_path
         FROM partners p
         JOIN events e ON e.id = p.event_id
         WHERE lower(p.referral_code) = lower(?)
         LIMIT 1`
      )
      .get(cleanRef);
  }
  if (!row && cleanSource) {
    row = db
      .prepare(
        `SELECT p.*, e.slug AS event_slug, e.name AS event_name, e.event_date, e.landing_path
         FROM partners p
         JOIN events e ON e.id = p.event_id
         WHERE lower(p.utm_source_alias) = lower(?) OR lower(p.referral_code) = lower(?)
         LIMIT 1`
      )
      .get(cleanSource, cleanSource);
  }

  if (!row) {
    return { valid: false, reason: 'not_found', candidate, partner: null };
  }
  if (row.status !== 'active') {
    return { valid: false, reason: 'disabled', candidate, partner: row };
  }
  return { valid: true, reason: 'ok', candidate, partner: row };
}

export function sanitizePublicPartner(partner) {
  if (!partner) return null;
  return {
    partner_id: partner.id,
    partner_name: partner.partner_name,
    partner_type: partner.partner_type,
    referral_code: partner.referral_code,
    event_slug: partner.event_slug || 'ai-sec-2027',
    event_name: partner.event_name || 'AI-Sec Global Virtual Summit 2027',
    default_utm_medium: partner.default_utm_medium,
    default_utm_campaign: partner.default_utm_campaign,
    landing_path: partner.landing_path || '/aisecsummit.html',
    status: partner.status
  };
}

/**
 * Maintain 30-day first-party visitor attribution in SQLite.
 * Rules enforced:
 * - First-touch stays preserved for valid 30-day window.
 * - Last-touch updates ONLY on a valid partner referral.
 * - Direct visits NEVER overwrite an existing valid referral within window.
 */
export function upsertVisitorAttribution(
  db,
  {
    visitorId,
    partner = null,
    utmSource = '',
    utmMedium = '',
    utmCampaign = '',
    utmContent = '',
    ipHash = '',
    uaHash = '',
    consentState = 'functional',
    isBot = false,
    nowIso = new Date().toISOString()
  }
) {
  if (!visitorId || isBot) return null;

  const existing = db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(visitorId);
  const nowMs = Date.parse(nowIso) || Date.now();
  const expiresIso = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();

  if (!existing) {
    if (!partner) return null;
    const src = sanitizeText(utmSource || partner.utm_source_alias || partner.referral_code, 80);
    const med = sanitizeText(utmMedium || partner.default_utm_medium, 80);
    const camp = sanitizeText(utmCampaign || partner.default_utm_campaign, 80);
    const cont = sanitizeText(utmContent, 80);

    db.prepare(`
      INSERT INTO visitors (
        visitor_id,
        first_touch_partner_id, first_touch_code, first_touch_source, first_touch_medium, first_touch_campaign, first_touch_content, first_touch_at,
        last_touch_partner_id, last_touch_code, last_touch_source, last_touch_medium, last_touch_campaign, last_touch_content, last_touch_at,
        attribution_expires_at, consent_state, last_seen_at, ip_hash, ua_hash, is_bot
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      visitorId,
      partner.id,
      partner.referral_code,
      src,
      med,
      camp,
      cont,
      nowIso,
      partner.id,
      partner.referral_code,
      src,
      med,
      camp,
      cont,
      nowIso,
      expiresIso,
      consentState,
      nowIso,
      ipHash,
      uaHash
    );
    return db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(visitorId);
  }

  const isExpired = Date.parse(existing.attribution_expires_at) < nowMs;
  if (!partner) {
    // Direct visit: update last_seen_at ONLY; never overwrite existing referral within 30d window
    db.prepare('UPDATE visitors SET last_seen_at = ?, ip_hash = COALESCE(NULLIF(?, \'\'), ip_hash) WHERE visitor_id = ?').run(
      nowIso,
      ipHash,
      visitorId
    );
    return isExpired ? null : existing;
  }

  const src = sanitizeText(utmSource || partner.utm_source_alias || partner.referral_code, 80);
  const med = sanitizeText(utmMedium || partner.default_utm_medium, 80);
  const camp = sanitizeText(utmCampaign || partner.default_utm_campaign, 80);
  const cont = sanitizeText(utmContent, 80);

  if (isExpired || !existing.first_touch_partner_id) {
    db.prepare(`
      UPDATE visitors SET
        first_touch_partner_id = ?, first_touch_code = ?, first_touch_source = ?, first_touch_medium = ?, first_touch_campaign = ?, first_touch_content = ?, first_touch_at = ?,
        last_touch_partner_id = ?, last_touch_code = ?, last_touch_source = ?, last_touch_medium = ?, last_touch_campaign = ?, last_touch_content = ?, last_touch_at = ?,
        attribution_expires_at = ?, consent_state = ?, last_seen_at = ?, ip_hash = ?, ua_hash = ?
      WHERE visitor_id = ?
    `).run(
      partner.id, partner.referral_code, src, med, camp, cont, nowIso,
      partner.id, partner.referral_code, src, med, camp, cont, nowIso,
      expiresIso, consentState, nowIso, ipHash, uaHash, visitorId
    );
  } else {
    // Preserve first_touch_*, update last_touch_* and refresh 30-day attribution window
    db.prepare(`
      UPDATE visitors SET
        last_touch_partner_id = ?, last_touch_code = ?, last_touch_source = ?, last_touch_medium = ?, last_touch_campaign = ?, last_touch_content = ?, last_touch_at = ?,
        attribution_expires_at = ?, consent_state = ?, last_seen_at = ?, ip_hash = COALESCE(NULLIF(?, ''), ip_hash), ua_hash = COALESCE(NULLIF(?, ''), ua_hash)
      WHERE visitor_id = ?
    `).run(
      partner.id, partner.referral_code, src, med, camp, cont, nowIso,
      expiresIso, consentState, nowIso, ipHash, uaHash, visitorId
    );
  }

  return db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(visitorId);
}

export function recordClick(
  db,
  {
    eventId,
    partner,
    visitorId,
    sessionId = '',
    channel = 'direct_ref',
    entryType = 'query_ref',
    landingUrl = '',
    httpReferrer = '',
    utmSource = '',
    utmMedium = '',
    utmCampaign = '',
    utmContent = '',
    utmTerm = '',
    ipHash = '',
    userAgent = '',
    isBot = false,
    dedupeKey = null
  }
) {
  if (isBot || !partner) {
    return { recorded: false, reason: isBot ? 'bot_excluded' : 'no_partner' };
  }

  if (dedupeKey) {
    const existing = db.prepare('SELECT id FROM referral_clicks WHERE dedupe_key = ?').get(dedupeKey);
    if (existing) {
      return { recorded: false, duplicate: true, id: existing.id };
    }
  }

  const info = db.prepare(`
    INSERT INTO referral_clicks (
      event_id, partner_id, visitor_id, session_id, referral_code, channel, entry_type,
      landing_url, http_referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
      ip_hash, user_agent, is_bot, dedupe_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    eventId,
    partner.id,
    visitorId,
    sanitizeText(sessionId, 80),
    partner.referral_code,
    sanitizeText(channel || 'direct_ref', 48),
    entryType,
    sanitizeText(landingUrl, 512),
    sanitizeText(httpReferrer, 512),
    sanitizeText(utmSource || partner.utm_source_alias, 80),
    sanitizeText(utmMedium || partner.default_utm_medium, 80),
    sanitizeText(utmCampaign || partner.default_utm_campaign, 80),
    sanitizeText(utmContent, 80),
    sanitizeText(utmTerm, 80),
    ipHash,
    sanitizeText(userAgent, 250),
    dedupeKey
  );

  return { recorded: true, id: info.lastInsertRowid };
}

export function recordTrackingEvent(
  db,
  {
    eventId,
    partner = null,
    visitorId = '',
    sessionId = '',
    eventType,
    referralCode = '',
    pageUrl = '',
    utmSource = '',
    utmMedium = '',
    utmCampaign = '',
    utmContent = '',
    meta = {},
    isBot = false,
    dedupeKey = null
  }
) {
  if (isBot) {
    return { recorded: false, reason: 'bot_excluded' };
  }
  const allowed = [
    'referral_visit',
    'registration_click',
    'registration_start',
    'registration_complete',
    'purchase',
    'refund',
    'invalid_referral_attempt'
  ];
  if (!allowed.includes(eventType)) {
    throw new Error(`INVALID_EVENT_TYPE:${eventType}`);
  }
  if (dedupeKey) {
    const existing = db.prepare('SELECT id FROM tracking_events WHERE dedupe_key = ?').get(dedupeKey);
    if (existing) {
      return { recorded: false, duplicate: true, id: existing.id };
    }
  }

  // Filter any accidental PII out of meta
  const cleanMeta = {};
  for (const [k, v] of Object.entries(meta || {})) {
    if (/email|phone|name|mobile|linkedin|password/i.test(k)) continue;
    cleanMeta[k] = v;
  }

  const info = db.prepare(`
    INSERT INTO tracking_events (
      event_id, partner_id, visitor_id, session_id, event_type, referral_code,
      page_url, utm_source, utm_medium, utm_campaign, utm_content, meta_json, is_bot, dedupe_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    eventId,
    partner ? partner.id : null,
    sanitizeText(visitorId, 80),
    sanitizeText(sessionId, 80),
    eventType,
    sanitizeReferralCode(referralCode || (partner ? partner.referral_code : '')),
    sanitizeText(pageUrl, 512),
    sanitizeText(utmSource, 80),
    sanitizeText(utmMedium, 80),
    sanitizeText(utmCampaign, 80),
    sanitizeText(utmContent, 80),
    JSON.stringify(cleanMeta),
    dedupeKey
  );

  return { recorded: true, id: info.lastInsertRowid };
}

async function createDynamicRazorpayPaymentLink(config, reg, passMeta) {
  if (!config.razorpayKeyId || !config.razorpayKeySecret) {
    return null;
  }
  try {
    const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');
    const amountSubunit = Math.round(Number(passMeta.amount) * 100);
    const callbackUrl = `${config.publicBaseUrl.replace(/\/+$/, '')}/ai-sec-register.html?reg_id=${encodeURIComponent(
      reg.id
    )}&payment_callback=1`;

    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`
      },
      body: JSON.stringify({
        amount: amountSubunit,
        currency: passMeta.currency,
        reference_id: reg.id,
        description: `AI-Sec Global Summit 2027 - ${passMeta.label}`,
        customer: {
          name: reg.full_name,
          email: reg.work_email,
          contact: reg.phone || undefined
        },
        notify: { email: true, sms: false },
        notes: {
          registration_id: reg.id,
          partner_id: reg.partner_id ? String(reg.partner_id) : '',
          referral_code: reg.referral_code || '',
          event_slug: reg.event_slug || 'ai-sec-2027'
        },
        callback_url: callbackUrl,
        callback_method: 'get'
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.short_url) {
      return { shortUrl: data.short_url, paymentLinkId: data.id };
    }
    return null;
  } catch {
    return null;
  }
}

export async function createOrDedupeRegistration(db, config, payload, { isBot = false } = {}) {
  if (isBot) {
    return { rejected: true, reason: 'bot_excluded' };
  }

  const event = resolveEvent(db, payload.event_slug || payload.event_id);
  if (!event) throw new Error('EVENT_NOT_FOUND');

  const fullName = sanitizeText(payload.full_name, 160);
  const workEmail = normalizeEmail(payload.work_email);
  const phone = sanitizeText(payload.phone, 40);
  const jobTitle = sanitizeText(payload.job_title, 160);
  const organization = sanitizeText(payload.organization, 160);
  const country = sanitizeText(payload.country, 100);
  const linkedinUrl = sanitizeText(payload.linkedin_url, 300);

  if (!fullName || !workEmail || !workEmail.includes('@')) {
    return { error: 'VALID_NAME_AND_EMAIL_REQUIRED', statusCode: 400 };
  }

  const passMeta = inferPassTier(payload.pass_type, payload.pass_tier);
  const visitorId = sanitizeText(payload.visitor_id, 80);
  const sessionId = sanitizeText(payload.session_id, 80);

  // Check duplicate active registration for same email & event
  const dedupeEmailKey = `${event.id}:${workEmail}`;
  const existing = db
    .prepare(
      `SELECT r.*, p.partner_name AS current_partner_name
       FROM registrations r
       LEFT JOIN partners p ON p.id = r.partner_id
       WHERE r.dedupe_email_event_key = ? AND r.payment_status NOT IN ('cancelled', 'refunded', 'failed')
       LIMIT 1`
    )
    .get(dedupeEmailKey);

  if (existing) {
    return {
      duplicate: true,
      registration: existing,
      payment_link_url: existing.payment_link_url || passMeta.defaultPaymentLink
    };
  }

  // Server-side attribution resolution (last valid touch wins, first-touch also preserved)
  const inputPartnerRes = resolvePartnerByInput(db, {
    ref: payload.referral_code || payload.last_touch_code,
    utmSource: payload.utm_source
  });
  let primaryPartner = inputPartnerRes.valid ? inputPartnerRes.partner : null;

  const visitorRow = visitorId
    ? db.prepare('SELECT * FROM visitors WHERE visitor_id = ?').get(visitorId)
    : null;
  const nowMs = Date.now();
  const visitorWindowValid = visitorRow && Date.parse(visitorRow.attribution_expires_at) >= nowMs;

  if (!primaryPartner && visitorWindowValid && visitorRow.last_touch_partner_id) {
    const pRow = db
      .prepare("SELECT * FROM partners WHERE id = ? AND status = 'active'")
      .get(visitorRow.last_touch_partner_id);
    if (pRow) primaryPartner = pRow;
  }

  let firstTouchPartnerId = null;
  let firstTouchCode = '';
  let firstTouchTimestamp = sanitizeText(payload.first_visit_timestamp, 64);

  if (visitorWindowValid && visitorRow.first_touch_partner_id) {
    const ftPartner = db
      .prepare("SELECT * FROM partners WHERE id = ? AND status = 'active'")
      .get(visitorRow.first_touch_partner_id);
    if (ftPartner) {
      firstTouchPartnerId = ftPartner.id;
      firstTouchCode = ftPartner.referral_code;
      if (!firstTouchTimestamp) firstTouchTimestamp = visitorRow.first_touch_at;
    }
  } else if (payload.first_touch_code) {
    const ftRes = resolvePartnerByInput(db, { ref: payload.first_touch_code });
    if (ftRes.valid) {
      firstTouchPartnerId = ftRes.partner.id;
      firstTouchCode = ftRes.partner.referral_code;
    }
  }

  if (!firstTouchPartnerId && primaryPartner) {
    firstTouchPartnerId = primaryPartner.id;
    firstTouchCode = primaryPartner.referral_code;
  }
  if (!firstTouchTimestamp) {
    firstTouchTimestamp = new Date(nowMs).toISOString();
  }

  const regId = `REG-AISEC27-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const utmSource = sanitizeText(
    payload.utm_source || (primaryPartner ? primaryPartner.utm_source_alias : ''),
    80
  );
  const utmMedium = sanitizeText(
    payload.utm_medium || (primaryPartner ? primaryPartner.default_utm_medium : ''),
    80
  );
  const utmCampaign = sanitizeText(
    payload.utm_campaign || (primaryPartner ? primaryPartner.default_utm_campaign : event.default_campaign),
    80
  );
  const utmContent = sanitizeText(payload.utm_content, 80);
  const utmTerm = sanitizeText(payload.utm_term, 80);
  const httpReferrer = sanitizeText(payload.http_referrer || payload.referrer, 512);
  const taxInvoice = payload.tax_invoice_requested ? 1 : 0;

  let paymentLinkUrl = passMeta.defaultPaymentLink;
  if (passMeta.tier === 'standard') {
    const dyn = await createDynamicRazorpayPaymentLink(config, {
      id: regId,
      full_name: fullName,
      work_email: workEmail,
      phone,
      partner_id: primaryPartner ? primaryPartner.id : null,
      referral_code: primaryPartner ? primaryPartner.referral_code : '',
      event_slug: event.slug
    }, passMeta);
    if (dyn?.shortUrl) {
      paymentLinkUrl = dyn.shortUrl;
    }
  }

  db.prepare(`
    INSERT INTO registrations (
      id, event_id, partner_id, partner_name_snapshot, referral_code,
      first_touch_partner_id, first_touch_code, first_touch_timestamp,
      visitor_id, session_id, full_name, work_email, phone, job_title, organization, country, linkedin_url,
      pass_tier, pass_type, amount_expected, currency, payment_status, amount_paid, transaction_id, payment_provider, payment_link_url,
      utm_source, utm_medium, utm_campaign, utm_content, utm_term, http_referrer, tax_invoice_requested,
      dedupe_email_event_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    regId,
    event.id,
    primaryPartner ? primaryPartner.id : null,
    primaryPartner ? primaryPartner.partner_name : '',
    primaryPartner ? primaryPartner.referral_code : '',
    firstTouchPartnerId,
    firstTouchCode,
    firstTouchTimestamp,
    visitorId,
    sessionId,
    fullName,
    workEmail,
    phone,
    jobTitle,
    organization,
    country,
    linkedinUrl,
    passMeta.tier,
    passMeta.label,
    passMeta.amount,
    passMeta.currency,
    paymentLinkUrl,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    httpReferrer,
    taxInvoice,
    dedupeEmailKey
  );

  recordTrackingEvent(db, {
    eventId: event.id,
    partner: primaryPartner,
    visitorId,
    sessionId,
    eventType: 'registration_complete',
    referralCode: primaryPartner ? primaryPartner.referral_code : '',
    pageUrl: '/ai-sec-register.html',
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    meta: {
      registration_id: regId,
      pass_tier: passMeta.tier,
      payment_status: 'pending'
    },
    isBot: false,
    dedupeKey: `reg_complete:${regId}`
  });

  const saved = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId);

  if (config.googleSheetsWebhookUrl) {
    syncToGoogleSheetsWebhook(config.googleSheetsWebhookUrl, {
      action: 'registration_created',
      registration: saved
    }).catch(() => {});
  }

  return {
    duplicate: false,
    registration: saved,
    payment_link_url: paymentLinkUrl
  };
}

/**
 * Authenticated Razorpay Server-Side Webhook Reconciliation.
 * NEVER trusts browser redirects; requires HMAC-SHA256 verified payload.
 */
export async function processRazorpayWebhook(db, config, rawBodyBuffer, headers) {
  const sig = headers['x-razorpay-signature'] || '';
  const eventHeaderId = sanitizeText(headers['x-razorpay-event-id'] || '', 120);

  let parsed = null;
  try {
    parsed = JSON.parse(rawBodyBuffer.toString('utf8'));
  } catch {
    db.prepare(
      'INSERT INTO webhook_logs (provider, event_id, event_type, signature_valid, http_status, processing_note) VALUES (?, ?, ?, 0, 400, ?)'
    ).run('razorpay', eventHeaderId, '', 'invalid_json');
    return { statusCode: 400, ok: false, error: 'INVALID_JSON' };
  }

  const sigValid = verifyRazorpaySignature(rawBodyBuffer, sig, config.razorpayWebhookSecret);
  const eventType = sanitizeText(parsed.event || '', 80);

  if (!sigValid) {
    db.prepare(
      'INSERT INTO webhook_logs (provider, event_id, event_type, signature_valid, http_status, processing_note) VALUES (?, ?, ?, 0, 401, ?)'
    ).run('razorpay', eventHeaderId, eventType, 'invalid_signature');
    return { statusCode: 401, ok: false, error: 'INVALID_WEBHOOK_SIGNATURE' };
  }

  const payEntity = parsed.payload?.payment?.entity || {};
  const refundEntity = parsed.payload?.refund?.entity || {};
  const linkEntity = parsed.payload?.payment_link?.entity || {};
  const orderEntity = parsed.payload?.order?.entity || {};

  const txId = sanitizeText(
    refundEntity.id || payEntity.id || linkEntity.id || orderEntity.id || '',
    120
  );
  const gatewayEventId =
    eventHeaderId ||
    `rzp:${eventType}:${txId}:${parsed.created_at || ''}`;

  // Duplicate webhook replay protection
  const dupEvent = db
    .prepare('SELECT id, status, registration_id FROM payment_transactions WHERE gateway_event_id = ?')
    .get(gatewayEventId);
  if (dupEvent) {
    db.prepare(
      'INSERT INTO webhook_logs (provider, event_id, event_type, signature_valid, http_status, processing_note) VALUES (?, ?, ?, 1, 200, ?)'
    ).run('razorpay', gatewayEventId, eventType, 'duplicate_event_ignored');
    return {
      statusCode: 200,
      ok: true,
      duplicate: true,
      registration_id: dupEvent.registration_id
    };
  }

  const notes = payEntity.notes || refundEntity.notes || linkEntity.notes || orderEntity.notes || {};
  const candidateRegId = sanitizeText(
    notes.registration_id || linkEntity.reference_id || orderEntity.receipt || '',
    80
  );
  const paymentIdForRefund = sanitizeText(refundEntity.payment_id || payEntity.id || '', 120);
  const orderId = sanitizeText(payEntity.order_id || orderEntity.id || '', 120);
  const linkId = sanitizeText(linkEntity.id || '', 120);
  const rawEmail = normalizeEmail(payEntity.email || linkEntity.customer?.email || '');
  const rawPhoneDigits = normalizePhoneDigits(payEntity.contact || linkEntity.customer?.contact || '');

  // Match registration cleanly
  let reg = null;
  if (candidateRegId) {
    reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(candidateRegId);
  }
  if (!reg && paymentIdForRefund) {
    reg = db
      .prepare('SELECT * FROM registrations WHERE transaction_id = ? ORDER BY registered_at DESC LIMIT 1')
      .get(paymentIdForRefund);
    if (!reg) {
      const priorTx = db
        .prepare('SELECT registration_id FROM payment_transactions WHERE transaction_id = ? AND registration_id IS NOT NULL LIMIT 1')
        .get(paymentIdForRefund);
      if (priorTx) {
        reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(priorTx.registration_id);
      }
    }
  }
  if (!reg && rawEmail) {
    reg = db
      .prepare(
        `SELECT * FROM registrations
         WHERE lower(work_email) = lower(?)
         ORDER BY CASE WHEN payment_status = 'pending' THEN 0 ELSE 1 END, registered_at DESC
         LIMIT 1`
      )
      .get(rawEmail);
  }
  if (!reg && rawPhoneDigits.length >= 8) {
    const tail = rawPhoneDigits.slice(-10);
    const candidates = db
      .prepare(
        `SELECT * FROM registrations
         WHERE phone != ''
         ORDER BY CASE WHEN payment_status = 'pending' THEN 0 ELSE 1 END, registered_at DESC
         LIMIT 100`
      )
      .all();
    reg = candidates.find((c) => normalizePhoneDigits(c.phone).endsWith(tail)) || null;
  }

  const isPaidEvent = ['payment.captured', 'order.paid', 'payment_link.paid'].includes(eventType);
  const isRefundEvent = ['refund.processed', 'refund.created'].includes(eventType);
  const isFailedEvent = ['payment.failed', 'payment_link.cancelled', 'payment_link.expired'].includes(eventType);

  const amountSubunit = Number(
    refundEntity.amount ?? payEntity.amount ?? linkEntity.amount_paid ?? linkEntity.amount ?? orderEntity.amount ?? 0
  );
  const amountMajor = Math.round((amountSubunit / 100) * 100) / 100;
  const currency = sanitizeText(
    refundEntity.currency || payEntity.currency || linkEntity.currency || orderEntity.currency || 'USD',
    10
  ).toUpperCase();

  let newStatus = reg ? reg.payment_status : 'unmatched';
  let ga4EventToSend = null;

  db.exec('BEGIN;');
  try {
    if (isPaidEvent) {
      // Prevent crediting same underlying pay_XXX transaction twice (e.g. payment.captured + payment_link.paid)
      const underlyingPayId = sanitizeText(payEntity.id || txId, 120);
      const alreadyCredited = underlyingPayId
        ? db
            .prepare(
              `SELECT id FROM payment_transactions
               WHERE transaction_id = ? AND status = 'paid' AND signature_verified = 1
               LIMIT 1`
            )
            .get(underlyingPayId)
        : null;

      db.prepare(`
        INSERT INTO payment_transactions (
          registration_id, partner_id, provider, gateway_event_id, transaction_id, order_id, payment_link_id,
          event_type, status, amount, currency, signature_verified, raw_payload_json
        ) VALUES (?, ?, 'razorpay', ?, ?, ?, ?, ?, 'paid', ?, ?, 1, ?)
      `).run(
        reg ? reg.id : null,
        reg ? reg.partner_id : null,
        gatewayEventId,
        underlyingPayId,
        orderId,
        linkId,
        eventType,
        amountMajor,
        currency,
        rawBodyBuffer.toString('utf8').slice(0, 16000)
      );

      if (reg && !alreadyCredited) {
        newStatus = 'paid';
        db.prepare(`
          UPDATE registrations
          SET payment_status = 'paid',
              amount_paid = ?,
              currency = ?,
              transaction_id = ?,
              payment_provider = 'razorpay',
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?
        `).run(amountMajor, currency, underlyingPayId, reg.id);

        if (reg.partner_id) {
          recordTrackingEvent(db, {
            eventId: reg.event_id,
            partner: { id: reg.partner_id, referral_code: reg.referral_code },
            visitorId: reg.visitor_id,
            sessionId: reg.session_id,
            eventType: 'purchase',
            referralCode: reg.referral_code,
            utmSource: reg.utm_source,
            utmMedium: reg.utm_medium,
            utmCampaign: reg.utm_campaign,
            utmContent: reg.utm_content,
            meta: {
              registration_id: reg.id,
              transaction_id: underlyingPayId,
              value: amountMajor,
              currency
            },
            dedupeKey: `purchase:${underlyingPayId}`
          });
        } else {
          recordTrackingEvent(db, {
            eventId: reg.event_id,
            partner: null,
            visitorId: reg.visitor_id,
            sessionId: reg.session_id,
            eventType: 'purchase',
            meta: {
              registration_id: reg.id,
              transaction_id: underlyingPayId,
              value: amountMajor,
              currency
            },
            dedupeKey: `purchase:${underlyingPayId}`
          });
        }
        ga4EventToSend = { name: 'purchase', txId: underlyingPayId, amount: amountMajor, currency };
      }
    } else if (isRefundEvent) {
      db.prepare(`
        INSERT INTO payment_transactions (
          registration_id, partner_id, provider, gateway_event_id, transaction_id, order_id, payment_link_id,
          event_type, status, amount, currency, signature_verified, raw_payload_json
        ) VALUES (?, ?, 'razorpay', ?, ?, ?, ?, ?, 'refunded', ?, ?, 1, ?)
      `).run(
        reg ? reg.id : null,
        reg ? reg.partner_id : null,
        gatewayEventId,
        txId,
        orderId,
        linkId,
        eventType,
        amountMajor,
        currency,
        rawBodyBuffer.toString('utf8').slice(0, 16000)
      );

      if (reg && reg.payment_status !== 'refunded') {
        newStatus = 'refunded';
        db.prepare(`
          UPDATE registrations
          SET payment_status = 'refunded',
              amount_paid = 0.0,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?
        `).run(reg.id);

        recordTrackingEvent(db, {
          eventId: reg.event_id,
          partner: reg.partner_id ? { id: reg.partner_id, referral_code: reg.referral_code } : null,
          visitorId: reg.visitor_id,
          sessionId: reg.session_id,
          eventType: 'refund',
          referralCode: reg.referral_code,
          utmSource: reg.utm_source,
          utmMedium: reg.utm_medium,
          utmCampaign: reg.utm_campaign,
          utmContent: reg.utm_content,
          meta: {
            registration_id: reg.id,
            transaction_id: txId || reg.transaction_id,
            value: amountMajor,
            currency
          },
          dedupeKey: `refund:${txId}`
        });
        ga4EventToSend = { name: 'refund', txId: txId || reg.transaction_id, amount: amountMajor, currency };
      }
    } else if (isFailedEvent) {
      db.prepare(`
        INSERT INTO payment_transactions (
          registration_id, partner_id, provider, gateway_event_id, transaction_id, order_id, payment_link_id,
          event_type, status, amount, currency, signature_verified, raw_payload_json
        ) VALUES (?, ?, 'razorpay', ?, ?, ?, ?, ?, 'failed', ?, ?, 1, ?)
      `).run(
        reg ? reg.id : null,
        reg ? reg.partner_id : null,
        gatewayEventId,
        txId,
        orderId,
        linkId,
        eventType,
        amountMajor,
        currency,
        rawBodyBuffer.toString('utf8').slice(0, 16000)
      );
      if (reg && reg.payment_status === 'pending') {
        newStatus = 'failed';
        db.prepare(`
          UPDATE registrations
          SET payment_status = 'failed',
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?
        `).run(reg.id);
      }
    }

    db.prepare(
      'INSERT INTO webhook_logs (provider, event_id, event_type, signature_valid, http_status, processing_note) VALUES (?, ?, ?, 1, 200, ?)'
    ).run('razorpay', gatewayEventId, eventType, reg ? `matched:${reg.id}:${newStatus}` : 'unmatched_registration');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  if (reg && ga4EventToSend) {
    sendGa4ServerEvent({
      measurementId: config.ga4MeasurementId,
      apiSecret: config.ga4ApiSecret,
      clientId: reg.visitor_id,
      eventName: ga4EventToSend.name,
      params: {
        transaction_id: ga4EventToSend.txId,
        value: ga4EventToSend.amount,
        currency: ga4EventToSend.currency,
        registration_id: reg.id,
        partner_id: reg.partner_id ? String(reg.partner_id) : '',
        partner_name: reg.partner_name_snapshot || '',
        referral_code: reg.referral_code || '',
        utm_source: reg.utm_source || '',
        utm_medium: reg.utm_medium || '',
        utm_campaign: reg.utm_campaign || '',
        utm_content: reg.utm_content || '',
        pass_tier: reg.pass_tier,
        items: [
          {
            item_id: `aisec2027_${reg.pass_tier}`,
            item_name: reg.pass_type,
            price: ga4EventToSend.amount,
            quantity: 1
          }
        ]
      }
    }).catch(() => {});

    if (config.googleSheetsWebhookUrl) {
      const updated = db.prepare('SELECT * FROM registrations WHERE id = ?').get(reg.id);
      syncToGoogleSheetsWebhook(config.googleSheetsWebhookUrl, {
        action: `payment_${newStatus}`,
        registration: updated
      }).catch(() => {});
    }
  }

  return {
    statusCode: 200,
    ok: true,
    matched: Boolean(reg),
    registration_id: reg ? reg.id : null,
    payment_status: newStatus,
    event_type: eventType
  };
}

/**
 * Compute aggregate analytics, 10-column partner table, daily/weekly series & KPIs.
 */
export function buildAdminOverview(db, config, filters = {}) {
  const eventId = filters.event_id ? Number(filters.event_id) : null;
  const partnerType = filters.partner_type ? sanitizeText(filters.partner_type, 80) : '';
  const statusFilter = filters.status ? sanitizeText(filters.status, 32) : '';
  const search = filters.search ? sanitizeText(filters.search, 120).toLowerCase() : '';
  const fromDate = filters.from ? `${sanitizeText(filters.from, 20)}T00:00:00.000Z` : '';
  const toDate = filters.to ? `${sanitizeText(filters.to, 20)}T23:59:59.999Z` : '';

  const baseUrl = (config.publicBaseUrl || 'https://buildtekevents.com').replace(/\/+$/, '');

  const partnerWhere = [];
  const partnerParams = [];
  if (eventId) {
    partnerWhere.push('p.event_id = ?');
    partnerParams.push(eventId);
  }
  if (partnerType) {
    partnerWhere.push('p.partner_type = ?');
    partnerParams.push(partnerType);
  }
  if (statusFilter) {
    partnerWhere.push('p.status = ?');
    partnerParams.push(statusFilter);
  }
  if (search) {
    partnerWhere.push('(lower(p.partner_name) LIKE ? OR lower(p.referral_code) LIKE ? OR lower(p.partner_type) LIKE ?)');
    const like = `%${search}%`;
    partnerParams.push(like, like, like);
  }

  const partners = db
    .prepare(
      `SELECT p.*, e.slug AS event_slug, e.name AS event_name, e.event_date, e.landing_path
       FROM partners p
       JOIN events e ON e.id = p.event_id
       ${partnerWhere.length ? 'WHERE ' + partnerWhere.join(' AND ') : ''}
       ORDER BY p.created_at ASC, p.id ASC`
    )
    .all(...partnerParams);

  const dateCondClick = [];
  const dateParamsClick = [];
  if (fromDate) {
    dateCondClick.push('clicked_at >= ?');
    dateParamsClick.push(fromDate);
  }
  if (toDate) {
    dateCondClick.push('clicked_at <= ?');
    dateParamsClick.push(toDate);
  }
  const clickDateSql = dateCondClick.length ? ' AND ' + dateCondClick.join(' AND ') : '';

  const dateCondEv = [];
  const dateParamsEv = [];
  if (fromDate) {
    dateCondEv.push('created_at >= ?');
    dateParamsEv.push(fromDate);
  }
  if (toDate) {
    dateCondEv.push('created_at <= ?');
    dateParamsEv.push(toDate);
  }
  const evDateSql = dateCondEv.length ? ' AND ' + dateCondEv.join(' AND ') : '';

  const dateCondReg = [];
  const dateParamsReg = [];
  if (fromDate) {
    dateCondReg.push('registered_at >= ?');
    dateParamsReg.push(fromDate);
  }
  if (toDate) {
    dateCondReg.push('registered_at <= ?');
    dateParamsReg.push(toDate);
  }
  const regDateSql = dateCondReg.length ? ' AND ' + dateCondReg.join(' AND ') : '';

  const partnerRows = partners.map((p) => {
    const clickAgg = db
      .prepare(
        `SELECT
           COUNT(*) AS total_clicks,
           COUNT(DISTINCT NULLIF(visitor_id, '')) AS unique_visitors
         FROM referral_clicks
         WHERE partner_id = ? AND is_bot = 0${clickDateSql}`
      )
      .get(p.id, ...dateParamsClick);

    const evAgg = db
      .prepare(
        `SELECT
           SUM(CASE WHEN event_type = 'referral_visit' THEN 1 ELSE 0 END) AS referral_visits,
           SUM(CASE WHEN event_type = 'registration_click' THEN 1 ELSE 0 END) AS registration_clicks,
           SUM(CASE WHEN event_type = 'registration_start' THEN 1 ELSE 0 END) AS form_starts
         FROM tracking_events
         WHERE partner_id = ? AND is_bot = 0${evDateSql}`
      )
      .get(p.id, ...dateParamsEv);

    const regAgg = db
      .prepare(
        `SELECT
           COUNT(*) AS total_registrations,
           SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_registrations,
           SUM(CASE WHEN payment_status = 'complimentary' THEN 1 ELSE 0 END) AS complimentary_registrations,
           SUM(CASE WHEN payment_status IN ('cancelled', 'refunded') THEN 1 ELSE 0 END) AS cancelled_refunded,
           COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN amount_paid ELSE 0 END), 0) AS revenue
         FROM registrations
         WHERE partner_id = ?${regDateSql}`
      )
      .get(p.id, ...dateParamsReg);

    const uniqueVisitors = Number(clickAgg?.unique_visitors || 0);
    const totalClicks = Number(clickAgg?.total_clicks || 0);
    const effectiveVisitors = Math.max(
      uniqueVisitors,
      db
        .prepare(
          `SELECT COUNT(DISTINCT NULLIF(visitor_id, '')) AS c
           FROM tracking_events
           WHERE partner_id = ? AND is_bot = 0${evDateSql}`
        )
        .get(p.id, ...dateParamsEv)?.c || 0
    );

    const registrationsCount = Number(regAgg?.total_registrations || 0);
    const paidCount = Number(regAgg?.paid_registrations || 0);
    const denominator = effectiveVisitors > 0 ? effectiveVisitors : totalClicks;
    const convRate = denominator > 0 ? Math.round((registrationsCount / denominator) * 10000) / 100 : 0;

    const referralLink = `${baseUrl}${p.landing_path}?ref=${p.referral_code}`;
    const shortLink = `${baseUrl}/r/${p.referral_code}`;
    const links = db.prepare('SELECT * FROM partner_links WHERE partner_id = ? ORDER BY id ASC').all(p.id);

    return {
      id: p.id,
      event_id: p.event_id,
      event_name: p.event_name,
      event_slug: p.event_slug,
      event_date: p.event_date,
      partner_name: p.partner_name,
      partner_type: p.partner_type,
      referral_code: p.referral_code,
      utm_source_alias: p.utm_source_alias,
      default_utm_medium: p.default_utm_medium,
      default_utm_campaign: p.default_utm_campaign,
      partnership_type: p.partnership_type,
      commission_rate: p.commission_rate,
      mandatory_target: p.mandatory_target,
      complimentary_passes_limit: p.complimentary_passes_limit,
      complimentary_passes_approved: p.complimentary_passes_approved,
      notes: p.notes,
      referral_link: referralLink,
      short_link: shortLink,
      links,
      clicks: totalClicks,
      unique_visitors: effectiveVisitors,
      registration_button_clicks: Number(evAgg?.registration_clicks || 0),
      form_starts: Number(evAgg?.form_starts || 0),
      registrations: registrationsCount,
      paid_registrations: paidCount,
      complimentary_registrations: Number(regAgg?.complimentary_registrations || 0),
      cancelled_refunded: Number(regAgg?.cancelled_refunded || 0),
      conversion_rate: convRate,
      revenue: Math.round(Number(regAgg?.revenue || 0) * 100) / 100,
      status: p.status === 'active' ? 'Active' : 'Disabled',
      raw_status: p.status
    };
  });

  const activePartnersCount = partnerRows.filter((r) => r.raw_status === 'active').length;
  const totalVisitors = partnerRows.reduce((s, r) => s + r.unique_visitors, 0);
  const totalClicks = partnerRows.reduce((s, r) => s + r.clicks, 0);
  const totalRegistrations = partnerRows.reduce((s, r) => s + r.registrations, 0);
  const totalPaid = partnerRows.reduce((s, r) => s + r.paid_registrations, 0);
  const totalComp = partnerRows.reduce((s, r) => s + r.complimentary_registrations, 0);
  const totalRefunded = partnerRows.reduce((s, r) => s + r.cancelled_refunded, 0);
  const totalRevenue = Math.round(partnerRows.reduce((s, r) => s + r.revenue, 0) * 100) / 100;
  const overallConv =
    totalVisitors > 0 ? Math.round((totalRegistrations / totalVisitors) * 10000) / 100 : 0;

  // Daily & Weekly series for charts
  const partnerIds = partnerRows.map((p) => p.id);
  const idListSql = partnerIds.length ? partnerIds.map(() => '?').join(',') : '-1';

  const dailyClicks = db
    .prepare(
      `SELECT substr(clicked_at, 1, 10) AS day, COUNT(*) AS clicks
       FROM referral_clicks
       WHERE partner_id IN (${idListSql}) AND is_bot = 0${clickDateSql}
       GROUP BY day
       ORDER BY day ASC`
    )
    .all(...partnerIds, ...dateParamsClick);

  const dailyRegs = db
    .prepare(
      `SELECT substr(registered_at, 1, 10) AS day,
              COUNT(*) AS registrations,
              SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_registrations,
              COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN amount_paid ELSE 0 END), 0) AS revenue
       FROM registrations
       WHERE partner_id IN (${idListSql})${regDateSql}
       GROUP BY day
       ORDER BY day ASC`
    )
    .all(...partnerIds, ...dateParamsReg);

  const dayMap = new Map();
  for (const row of dailyClicks) {
    dayMap.set(row.day, { day: row.day, clicks: row.clicks, registrations: 0, paid_registrations: 0, revenue: 0 });
  }
  for (const row of dailyRegs) {
    const cur = dayMap.get(row.day) || { day: row.day, clicks: 0, registrations: 0, paid_registrations: 0, revenue: 0 };
    cur.registrations = row.registrations;
    cur.paid_registrations = Number(row.paid_registrations || 0);
    cur.revenue = Number(row.revenue || 0);
    dayMap.set(row.day, cur);
  }
  const dailySeries = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));

  // Weekly roll-up (ISO week key YYYY-Www)
  const weeklyMap = new Map();
  for (const row of dailySeries) {
    const d = new Date(`${row.day}T00:00:00Z`);
    const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
    const weekKey = `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
    const cur = weeklyMap.get(weekKey) || { week: weekKey, clicks: 0, registrations: 0, paid_registrations: 0, revenue: 0 };
    cur.clicks += row.clicks;
    cur.registrations += row.registrations;
    cur.paid_registrations += row.paid_registrations;
    cur.revenue += row.revenue;
    weeklyMap.set(weekKey, cur);
  }

  return {
    kpis: {
      total_active_partners: activePartnersCount,
      total_referral_clicks: totalClicks,
      total_referral_visitors: totalVisitors,
      total_registrations: totalRegistrations,
      total_paid_registrations: totalPaid,
      total_complimentary_registrations: totalComp,
      total_cancelled_refunded: totalRefunded,
      total_revenue: totalRevenue,
      overall_conversion_rate: overallConv
    },
    partners: partnerRows,
    charts: {
      daily: dailySeries,
      weekly: Array.from(weeklyMap.values())
    }
  };
}

export function listRegistrations(db, filters = {}) {
  const conds = [];
  const params = [];

  if (filters.event_id) {
    conds.push('r.event_id = ?');
    params.push(Number(filters.event_id));
  }
  if (filters.partner_id) {
    conds.push('r.partner_id = ?');
    params.push(Number(filters.partner_id));
  }
  if (filters.payment_status) {
    conds.push('r.payment_status = ?');
    params.push(sanitizeText(filters.payment_status, 32));
  }
  if (filters.from) {
    conds.push('r.registered_at >= ?');
    params.push(`${sanitizeText(filters.from, 20)}T00:00:00.000Z`);
  }
  if (filters.to) {
    conds.push('r.registered_at <= ?');
    params.push(`${sanitizeText(filters.to, 20)}T23:59:59.999Z`);
  }
  if (filters.search) {
    const like = `%${sanitizeText(filters.search, 120).toLowerCase()}%`;
    conds.push(
      '(lower(r.id) LIKE ? OR lower(r.full_name) LIKE ? OR lower(r.work_email) LIKE ? OR lower(r.organization) LIKE ? OR lower(r.referral_code) LIKE ? OR lower(r.transaction_id) LIKE ?)'
    );
    params.push(like, like, like, like, like, like);
  }

  return db
    .prepare(
      `SELECT r.*, e.name AS event_name, e.slug AS event_slug,
              COALESCE(p.partner_name, r.partner_name_snapshot) AS partner_name
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       LEFT JOIN partners p ON p.id = r.partner_id
       ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''}
       ORDER BY r.registered_at DESC
       LIMIT 1000`
    )
    .all(...params);
}

export function serializePartnersCsv(partnerRows) {
  const headers = [
    'Partner Name',
    'Partner Type',
    'Referral Code',
    'Referral Link',
    'Event',
    'Clicks',
    'Unique Visitors',
    'Registration Clicks',
    'Form Starts',
    'Registrations',
    'Paid Registrations',
    'Complimentary Registrations',
    'Cancelled/Refunded',
    'Conversion Rate (%)',
    'Revenue (USD)',
    'Status'
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of partnerRows) {
    lines.push(
      [
        r.partner_name,
        r.partner_type,
        r.referral_code,
        r.referral_link,
        r.event_name,
        r.clicks,
        r.unique_visitors,
        r.registration_button_clicks,
        r.form_starts,
        r.registrations,
        r.paid_registrations,
        r.complimentary_registrations,
        r.cancelled_refunded,
        r.conversion_rate,
        r.revenue.toFixed(2),
        r.status
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function serializeRegistrationsCsv(rows) {
  const headers = [
    'Registration ID',
    'Event',
    'Partner ID',
    'Partner Name',
    'Referral Code',
    'First Touch Code',
    'First Visit Timestamp',
    'Registration Timestamp',
    'Full Name',
    'Work Email',
    'Phone',
    'Organization',
    'Job Title',
    'Country',
    'Pass Type',
    'Payment Status',
    'Amount Paid',
    'Currency',
    'Transaction ID',
    'UTM Source',
    'UTM Medium',
    'UTM Campaign',
    'UTM Content'
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.event_name || r.event_slug,
        r.partner_id || '',
        r.partner_name || r.partner_name_snapshot || 'Direct / Organic',
        r.referral_code || '',
        r.first_touch_code || '',
        r.first_touch_timestamp || '',
        r.registered_at || '',
        r.full_name,
        r.work_email,
        r.phone,
        r.organization,
        r.job_title,
        r.country,
        r.pass_type,
        r.payment_status,
        Number(r.amount_paid || 0).toFixed(2),
        r.currency,
        r.transaction_id || '',
        r.utm_source || '',
        r.utm_medium || '',
        r.utm_campaign || '',
        r.utm_content || ''
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function refreshPartnerChannelLinks(db, partnerId, publicBaseUrl) {
  return syncPartnerLinks(db, partnerId, publicBaseUrl);
}


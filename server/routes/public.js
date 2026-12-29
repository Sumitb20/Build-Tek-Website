import crypto from 'node:crypto';
import {
  parseCookies,
  formatCookie,
  sanitizeReferralCode,
  sanitizeText,
  privacyHash
} from '../lib/security.js';
import { detectBot } from '../lib/bot-filter.js';
import {
  sendJson,
  sendRedirect,
  readJsonBody,
  readRawBody,
  getClientIp,
  isHttpsRequest
} from '../lib/http-helpers.js';
import {
  resolveEvent,
  resolvePartnerByInput,
  sanitizePublicPartner,
  upsertVisitorAttribution,
  recordClick,
  recordTrackingEvent,
  createOrDedupeRegistration,
  processRazorpayWebhook
} from '../lib/attribution-service.js';

export async function handlePublicRoutes(req, res, urlObj, ctx) {
  const { db, config, publicLimiter } = ctx;
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();
  const clientIp = getClientIp(req, config.trustProxy);
  const ipHash = privacyHash(clientIp, config.ipHashSalt);
  const ua = String(req.headers['user-agent'] || '');
  const uaHash = privacyHash(ua, config.ipHashSalt);
  const botInfo = detectBot(req.headers);

  // 1. Health check
  if (method === 'GET' && pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'buildtek-referral-backend',
      timestamp: new Date().toISOString()
    });
  }

  // 2. Short Branded Redirect: /r/:code
  if (method === 'GET' && pathname.startsWith('/r/')) {
    const seg = pathname.slice(3).replace(/\/+$/, '').split('/')[0];
    const code = sanitizeReferralCode(seg);
    const channel = sanitizeText(urlObj.searchParams.get('ch') || urlObj.searchParams.get('channel') || '', 48);
    const resolved = resolvePartnerByInput(db, { ref: code });
    const baseUrl = config.publicBaseUrl.replace(/\/+$/, '');
    const event = resolveEvent(db, urlObj.searchParams.get('event') || '');
    const defaultLanding = event ? event.landing_path : '/aisecsummit.html';

    if (!resolved.valid) {
      if (!botInfo.isBot) {
        recordTrackingEvent(db, {
          eventId: event ? event.id : null,
          partner: null,
          visitorId: parseCookies(req.headers.cookie).aisec_vid || '',
          eventType: 'invalid_referral_attempt',
          referralCode: code,
          pageUrl: pathname,
          meta: { reason: resolved.reason },
          isBot: false
        });
      }
      const target = `${defaultLanding}?ref_status=${encodeURIComponent(resolved.reason)}`;
      return sendRedirect(res, target, 302);
    }

    const partner = resolved.partner;
    const targetParams = new URLSearchParams();
    targetParams.set('ref', partner.referral_code);
    targetParams.set('utm_source', urlObj.searchParams.get('utm_source') || partner.utm_source_alias || partner.referral_code);
    targetParams.set('utm_medium', urlObj.searchParams.get('utm_medium') || partner.default_utm_medium || 'community_partner');
    targetParams.set('utm_campaign', urlObj.searchParams.get('utm_campaign') || partner.default_utm_campaign || 'aisec2027');
    const content = urlObj.searchParams.get('utm_content') || channel;
    if (content) targetParams.set('utm_content', content);
    const term = urlObj.searchParams.get('utm_term');
    if (term) targetParams.set('utm_term', term);
    const pass = urlObj.searchParams.get('pass');
    if (pass) targetParams.set('pass', pass);

    const cookies = [];
    if (!botInfo.isBot) {
      const existingCookies = parseCookies(req.headers.cookie);
      const vid = existingCookies.aisec_vid && /^[a-zA-Z0-9_-]{8,64}$/.test(existingCookies.aisec_vid)
        ? existingCookies.aisec_vid
        : `v_${crypto.randomBytes(12).toString('hex')}`;
      const sessionKey = `sr_${crypto.randomBytes(8).toString('hex')}`;
      targetParams.set('_rclk', sessionKey);

      const gpcDeclined = String(req.headers['sec-gpc'] || '') === '1';
      const consentCookie = existingCookies.aisec_cookie_consent_v1 || 'functional';
      const allowPersistent = !gpcDeclined && consentCookie !== 'declined';

      upsertVisitorAttribution(db, {
        visitorId: vid,
        partner,
        utmSource: targetParams.get('utm_source'),
        utmMedium: targetParams.get('utm_medium'),
        utmCampaign: targetParams.get('utm_campaign'),
        utmContent: content,
        ipHash,
        uaHash,
        consentState: consentCookie,
        isBot: false
      });

      recordClick(db, {
        eventId: partner.event_id,
        partner,
        visitorId: vid,
        sessionId: sessionKey,
        channel: channel || 'short_redirect',
        entryType: 'short_redirect',
        landingUrl: `${baseUrl}${partner.landing_path}?${targetParams.toString()}`,
        httpReferrer: sanitizeText(req.headers.referer || req.headers.referrer || '', 512),
        utmSource: targetParams.get('utm_source'),
        utmMedium: targetParams.get('utm_medium'),
        utmCampaign: targetParams.get('utm_campaign'),
        utmContent: content,
        utmTerm: term || '',
        ipHash,
        userAgent: ua,
        isBot: false,
        dedupeKey: `click:${sessionKey}`
      });

      if (allowPersistent) {
        const isSec = isHttpsRequest(req, config.trustProxy);
        cookies.push(
          formatCookie('aisec_vid', vid, {
            maxAge: 30 * 24 * 60 * 60,
            sameSite: 'Lax',
            secure: isSec
          })
        );
      }
    }

    const landingPath = partner.landing_path || defaultLanding;
    const redirectTarget = `${landingPath}?${targetParams.toString()}`;
    return sendRedirect(res, redirectTarget, 302, cookies);
  }

  // 3. Server-side Partner Validation: GET /api/partners/validate
  if (method === 'GET' && pathname === '/api/partners/validate') {
    const ref = urlObj.searchParams.get('ref') || '';
    const utmSource = urlObj.searchParams.get('utm_source') || '';
    const resolved = resolvePartnerByInput(db, { ref, utmSource });

    if (!resolved.valid) {
      return sendJson(res, 200, {
        valid: false,
        reason: resolved.reason,
        partner: null
      });
    }
    return sendJson(res, 200, {
      valid: true,
      reason: 'ok',
      partner: sanitizePublicPartner(resolved.partner)
    });
  }

  // 4. Event & Attribution Tracking: POST /api/track
  if (method === 'POST' && pathname === '/api/track') {
    if (!publicLimiter.allow(`track:${clientIp}`)) {
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    if (botInfo.isBot) {
      return sendJson(res, 200, { ok: true, ignored: true, reason: 'bot_excluded' });
    }

    const cookies = parseCookies(req.headers.cookie);
    const cookieVid = cookies.aisec_vid && /^[a-zA-Z0-9_-]{8,64}$/.test(cookies.aisec_vid) ? cookies.aisec_vid : '';
    const visitorId = sanitizeText(body.visitor_id || cookieVid, 64) || `v_${crypto.randomBytes(12).toString('hex')}`;
    const sessionId = sanitizeText(body.session_id || '', 64);
    const eventType = sanitizeText(body.event_type || '', 48);
    const event = resolveEvent(db, body.event_slug || 'ai-sec-2027');

    // Validate referral partner on server if ref or utm_source passed
    const resolved = resolvePartnerByInput(db, {
      ref: body.ref || body.referral_code || '',
      utmSource: body.utm_source || ''
    });

    let activePartner = resolved.valid ? resolved.partner : null;
    if (!activePartner && (body.ref || body.referral_code || body.utm_source) && resolved.reason !== 'none') {
      // Log invalid or disabled attempt without attributing or overwriting existing referral
      if (eventType === 'referral_visit' || body.ref || body.referral_code) {
        recordTrackingEvent(db, {
          eventId: event ? event.id : null,
          partner: null,
          visitorId,
          sessionId,
          eventType: 'invalid_referral_attempt',
          referralCode: body.ref || body.referral_code || body.utm_source || '',
          pageUrl: body.page_url || '',
          meta: { reason: resolved.reason },
          isBot: false
        });
      }
    }

    let visitorRow = null;
    if (eventType === 'referral_visit' && activePartner) {
      visitorRow = upsertVisitorAttribution(db, {
        visitorId,
        partner: activePartner,
        utmSource: body.utm_source || '',
        utmMedium: body.utm_medium || '',
        utmCampaign: body.utm_campaign || '',
        utmContent: body.utm_content || '',
        ipHash,
        uaHash,
        consentState: sanitizeText(body.consent_state || 'functional', 32),
        isBot: false
      });

      const fromShortRedirect = Boolean(body.short_redirect_token);
      if (!fromShortRedirect) {
        const entryType = body.ref || body.referral_code ? 'query_ref' : 'utm_alias';
        recordClick(db, {
          eventId: activePartner.event_id,
          partner: activePartner,
          visitorId,
          sessionId,
          channel: sanitizeText(body.utm_content || body.channel || entryType, 48),
          entryType,
          landingUrl: body.page_url || '',
          httpReferrer: body.referrer || req.headers.referer || '',
          utmSource: body.utm_source || activePartner.utm_source_alias,
          utmMedium: body.utm_medium || activePartner.default_utm_medium,
          utmCampaign: body.utm_campaign || activePartner.default_utm_campaign,
          utmContent: body.utm_content || '',
          utmTerm: body.utm_term || '',
          ipHash,
          userAgent: ua,
          isBot: false,
          dedupeKey: sessionId ? `visitclick:${sessionId}:${activePartner.id}` : null
        });
      }
    } else {
      // Returning direct visit or downstream funnel event: preserve existing attribution
      visitorRow = upsertVisitorAttribution(db, {
        visitorId,
        partner: null,
        ipHash,
        uaHash,
        isBot: false
      });
      if (!activePartner && visitorRow && visitorRow.last_touch_partner_id) {
        const existingPartner = db
          .prepare("SELECT * FROM partners WHERE id = ? AND status = 'active'")
          .get(visitorRow.last_touch_partner_id);
        if (existingPartner) activePartner = existingPartner;
      }
    }

    const dedupeKey = body.dedupe_key ? sanitizeText(body.dedupe_key, 140) : null;
    let trackRes = { recorded: false };
    if (['referral_visit', 'registration_click', 'registration_start'].includes(eventType)) {
      if (eventType !== 'referral_visit' || activePartner) {
        trackRes = recordTrackingEvent(db, {
          eventId: event ? event.id : null,
          partner: activePartner,
          visitorId,
          sessionId,
          eventType,
          referralCode: activePartner ? activePartner.referral_code : '',
          pageUrl: body.page_url || '',
          utmSource: body.utm_source || (visitorRow ? visitorRow.last_touch_source : ''),
          utmMedium: body.utm_medium || (visitorRow ? visitorRow.last_touch_medium : ''),
          utmCampaign: body.utm_campaign || (visitorRow ? visitorRow.last_touch_campaign : ''),
          utmContent: body.utm_content || (visitorRow ? visitorRow.last_touch_content : ''),
          meta: body.meta || {},
          isBot: false,
          dedupeKey
        });
      }
    }

    return sendJson(res, 200, {
      ok: true,
      visitor_id: visitorId,
      partner_validation: {
        valid: resolved.valid,
        reason: resolved.reason
      },
      attributed_partner: sanitizePublicPartner(activePartner),
      attribution: visitorRow
        ? {
            first_touch_code: visitorRow.first_touch_code,
            first_touch_at: visitorRow.first_touch_at,
            last_touch_code: visitorRow.last_touch_code,
            last_touch_at: visitorRow.last_touch_at,
            expires_at: visitorRow.attribution_expires_at
          }
        : null,
      event_recorded: Boolean(trackRes.recorded),
      duplicate: Boolean(trackRes.duplicate)
    });
  }

  // 5. Registration Persistence: POST /api/registrations
  if (method === 'POST' && pathname === '/api/registrations') {
    if (!publicLimiter.allow(`reg:${clientIp}`)) {
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    // Honeypot bot guard
    if (body.company_website_hp) {
      return sendJson(res, 400, { ok: false, error: 'BOT_REJECTED' });
    }

    const cookies = parseCookies(req.headers.cookie);
    if (!body.visitor_id && cookies.aisec_vid) {
      body.visitor_id = cookies.aisec_vid;
    }

    const result = await createOrDedupeRegistration(db, config, body, { isBot: botInfo.isBot });
    if (result.error) {
      return sendJson(res, result.statusCode || 400, { ok: false, error: result.error });
    }
    if (result.rejected) {
      return sendJson(res, 403, { ok: false, error: result.reason });
    }

    const r = result.registration;
    return sendJson(res, result.duplicate ? 200 : 201, {
      ok: true,
      duplicate: Boolean(result.duplicate),
      registration_id: r.id,
      partner_id: r.partner_id,
      partner_name: r.partner_name_snapshot || '',
      referral_code: r.referral_code || '',
      first_touch_code: r.first_touch_code || '',
      first_visit_timestamp: r.first_touch_timestamp || '',
      registration_timestamp: r.registered_at,
      pass_tier: r.pass_tier,
      pass_type: r.pass_type,
      payment_status: r.payment_status,
      amount_expected: r.amount_expected,
      amount_paid: r.amount_paid,
      currency: r.currency,
      transaction_id: r.transaction_id,
      payment_link_url: result.payment_link_url
    });
  }

  // 6. Non-PII Registration Payment Verification Polling: GET /api/registrations/:id/status
  const statusMatch = pathname.match(/^\/api\/registrations\/([A-Za-z0-9_-]+)\/status$/);
  if (method === 'GET' && statusMatch) {
    const regId = sanitizeText(statusMatch[1], 80);
    const row = db
      .prepare(
        `SELECT r.id, r.partner_id, r.partner_name_snapshot, r.referral_code, r.pass_tier, r.pass_type,
                r.payment_status, r.amount_paid, r.currency, r.transaction_id,
                r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, r.registered_at,
                e.slug AS event_slug
         FROM registrations r
         JOIN events e ON e.id = r.event_id
         WHERE r.id = ?
         LIMIT 1`
      )
      .get(regId);

    if (!row) {
      return sendJson(res, 404, { ok: false, error: 'REGISTRATION_NOT_FOUND' });
    }

    return sendJson(res, 200, {
      ok: true,
      registration_id: row.id,
      event_slug: row.event_slug,
      partner_id: row.partner_id,
      partner_name: row.partner_name_snapshot || '',
      referral_code: row.referral_code || '',
      pass_tier: row.pass_tier,
      pass_type: row.pass_type,
      payment_status: row.payment_status,
      amount_paid: row.amount_paid,
      currency: row.currency,
      transaction_id: row.transaction_id || '',
      utm_source: row.utm_source || '',
      utm_medium: row.utm_medium || '',
      utm_campaign: row.utm_campaign || '',
      utm_content: row.utm_content || '',
      registered_at: row.registered_at
    });
  }

  // 7. Authenticated Razorpay Webhook: POST /api/webhooks/razorpay
  if (method === 'POST' && pathname === '/api/webhooks/razorpay') {
    let rawBody;
    try {
      rawBody = await readRawBody(req, 1024 * 1024);
    } catch {
      return sendJson(res, 413, { ok: false, error: 'PAYLOAD_TOO_LARGE' });
    }

    const result = await processRazorpayWebhook(db, config, rawBody, req.headers);
    return sendJson(res, result.statusCode, result);
  }

  return false;
}


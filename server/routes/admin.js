import {
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  formatCookie,
  sanitizeReferralCode,
  sanitizeText
} from '../lib/security.js';
import {
  sendJson,
  readJsonBody,
  getClientIp,
  isHttpsRequest,
  setSecurityHeaders
} from '../lib/http-helpers.js';
import { renderQrSvg, renderQrPng } from '../lib/qr.js';
import { syncPartnerLinks } from '../db/database.js';
import { sendGa4ServerEvent } from '../lib/ga4-mp.js';
import { syncToGoogleSheetsWebhook } from '../lib/sheets-webhook.js';
import {
  ALLOWED_PARTNER_TYPES,
  buildAdminOverview,
  listRegistrations,
  serializePartnersCsv,
  serializeRegistrationsCsv,
  recordTrackingEvent,
  resolveEvent
} from '../lib/attribution-service.js';

const SESSION_COOKIE_NAME = 'buildtek_admin_session';

function getAdminSession(req, config) {
  if (!config.sessionSecret) return null;
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  return verifySessionToken(token, config.sessionSecret);
}

function logAdminAudit(db, actor, action, targetType, targetId, details = {}) {
  db.prepare(
    'INSERT INTO admin_audit_logs (actor, action, target_type, target_id, details_json) VALUES (?, ?, ?, ?, ?)'
  ).run(actor, action, targetType, String(targetId || ''), JSON.stringify(details));
}

export async function handleAdminRoutes(req, res, urlObj, ctx) {
  const { db, config, loginLimiter } = ctx;
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  if (!pathname.startsWith('/api/admin/')) {
    return false;
  }

  setSecurityHeaders(res, true);

  // 1. Login: POST /api/admin/login
  if (method === 'POST' && pathname === '/api/admin/login') {
    const clientIp = getClientIp(req, config.trustProxy);
    if (!loginLimiter.allow(`admin_login:${clientIp}`)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'TOO_MANY_LOGIN_ATTEMPTS',
        message: 'Too many login attempts. Please wait a few minutes before retrying.'
      });
    }

    if (!config.sessionSecret || (!config.adminPasswordHash && !config.adminPassword)) {
      return sendJson(res, 503, {
        ok: false,
        error: 'ADMIN_AUTH_NOT_CONFIGURED',
        message: 'Set ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH) and SESSION_SECRET in server environment variables.'
      });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    const username = sanitizeText(body.username || 'admin', 64);
    const password = String(body.password || '');

    const userMatches = username.toLowerCase() === String(config.adminUsername || 'admin').toLowerCase();
    const passMatches = verifyPassword(password, config.adminPasswordHash, config.adminPassword);

    if (!userMatches || !passMatches) {
      logAdminAudit(db, username, 'login_failed', 'admin', username, {});
      return sendJson(res, 401, { ok: false, error: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' });
    }

    const ttlSeconds = 12 * 60 * 60;
    const token = createSessionToken({
      username: config.adminUsername || 'admin',
      ttlSeconds,
      secret: config.sessionSecret
    });

    const isSec = isHttpsRequest(req, config.trustProxy);
    logAdminAudit(db, config.adminUsername, 'login_success', 'admin', config.adminUsername, {});

    return sendJson(
      res,
      200,
      {
        ok: true,
        user: { username: config.adminUsername, role: 'admin' }
      },
      {
        'Set-Cookie': formatCookie(SESSION_COOKIE_NAME, token, {
          maxAge: ttlSeconds,
          httpOnly: true,
          sameSite: 'Strict',
          secure: isSec,
          path: '/'
        })
      }
    );
  }

  // 2. Logout: POST /api/admin/logout
  if (method === 'POST' && pathname === '/api/admin/logout') {
    const isSec = isHttpsRequest(req, config.trustProxy);
    return sendJson(
      res,
      200,
      { ok: true },
      {
        'Set-Cookie': formatCookie(SESSION_COOKIE_NAME, '', {
          maxAge: 0,
          httpOnly: true,
          sameSite: 'Strict',
          secure: isSec,
          path: '/'
        })
      }
    );
  }

  // Lightweight session probe for login screen (returns 200 without leaking protected data)
  if (method === 'GET' && pathname === '/api/admin/session') {
    const sess = getAdminSession(req, config);
    return sendJson(res, 200, {
      ok: true,
      authenticated: Boolean(sess),
      user: sess ? { username: sess.sub, role: sess.role } : null
    });
  }

  // All subsequent /api/admin/* endpoints require a verified admin session cookie
  const session = getAdminSession(req, config);
  if (!session) {
    return sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED', message: 'Authentication required.' });
  }

  if (method === 'GET' && pathname === '/api/admin/me') {
    return sendJson(res, 200, {
      ok: true,
      user: { username: session.sub, role: session.role },
      partner_types: ALLOWED_PARTNER_TYPES
    });
  }

  // 3. Events List & Creation (multi-summit reusability)
  if (method === 'GET' && pathname === '/api/admin/events') {
    const events = db.prepare('SELECT * FROM events ORDER BY event_date ASC, id ASC').all();
    return sendJson(res, 200, { ok: true, events });
  }

  if (method === 'POST' && pathname === '/api/admin/events') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }
    const slug = sanitizeReferralCode(body.slug || body.name || '');
    const name = sanitizeText(body.name, 160);
    const eventDate = sanitizeText(body.event_date, 32);
    const landingPath = sanitizeText(body.landing_path || '/aisecsummit.html', 200);
    const registrationPath = sanitizeText(body.registration_path || '/ai-sec-register.html', 200);
    const defaultCampaign = sanitizeReferralCode(body.default_campaign || slug);

    if (!slug || !name || !eventDate) {
      return sendJson(res, 400, { ok: false, error: 'SLUG_NAME_AND_DATE_REQUIRED' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO events (slug, name, event_date, landing_path, registration_path, default_campaign, status)
           VALUES (?, ?, ?, ?, ?, ?, 'active')`
        )
        .run(slug, name, eventDate, landingPath, registrationPath, defaultCampaign);
      const created = db.prepare('SELECT * FROM events WHERE id = ?').get(info.lastInsertRowid);
      logAdminAudit(db, session.sub, 'create_event', 'event', created.id, { slug, name });
      return sendJson(res, 201, { ok: true, event: created });
    } catch (err) {
      return sendJson(res, 409, { ok: false, error: 'EVENT_SLUG_EXISTS', message: err.message });
    }
  }

  // 4. Dashboard Overview: GET /api/admin/overview
  if (method === 'GET' && pathname === '/api/admin/overview') {
    const overview = buildAdminOverview(db, config, {
      event_id: urlObj.searchParams.get('event_id'),
      partner_type: urlObj.searchParams.get('partner_type'),
      status: urlObj.searchParams.get('status'),
      search: urlObj.searchParams.get('search'),
      from: urlObj.searchParams.get('from'),
      to: urlObj.searchParams.get('to')
    });
    const events = db.prepare('SELECT * FROM events ORDER BY event_date ASC, id ASC').all();
    return sendJson(res, 200, {
      ok: true,
      ...overview,
      events,
      partner_types: ALLOWED_PARTNER_TYPES,
      public_base_url: config.publicBaseUrl
    });
  }

  // 5. Partner Management CRUD
  if (method === 'GET' && pathname === '/api/admin/partners') {
    const overview = buildAdminOverview(db, config, {
      event_id: urlObj.searchParams.get('event_id'),
      partner_type: urlObj.searchParams.get('partner_type'),
      status: urlObj.searchParams.get('status'),
      search: urlObj.searchParams.get('search'),
      from: urlObj.searchParams.get('from'),
      to: urlObj.searchParams.get('to')
    });
    return sendJson(res, 200, { ok: true, partners: overview.partners });
  }

  if (method === 'POST' && pathname === '/api/admin/partners') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    const event = resolveEvent(db, body.event_id || body.event_slug || 'ai-sec-2027');
    if (!event) {
      return sendJson(res, 400, { ok: false, error: 'EVENT_NOT_FOUND' });
    }

    const partnerName = sanitizeText(body.partner_name, 120);
    const partnerType = sanitizeText(body.partner_type, 80);
    const referralCode = sanitizeReferralCode(body.referral_code || partnerName);
    const utmAlias = sanitizeReferralCode(body.utm_source_alias || referralCode);
    const defaultMedium = sanitizeText(
      body.default_utm_medium || partnerType.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      80
    );
    const defaultCampaign = sanitizeText(body.default_utm_campaign || event.default_campaign, 80);
    const partnershipType = sanitizeText(body.partnership_type || 'Non-financial', 80);
    const commissionRate = Math.max(0, Math.min(100, Number(body.commission_rate || 0)));
    const mandatoryTarget = sanitizeText(body.mandatory_target || 'None', 120);
    const compLimit = Math.max(0, Math.floor(Number(body.complimentary_passes_limit || 0)));
    const status = body.status === 'disabled' ? 'disabled' : 'active';
    const notes = sanitizeText(body.notes || '', 500);

    if (!partnerName || !referralCode) {
      return sendJson(res, 400, { ok: false, error: 'PARTNER_NAME_AND_CODE_REQUIRED' });
    }
    if (!ALLOWED_PARTNER_TYPES.includes(partnerType)) {
      return sendJson(res, 400, { ok: false, error: 'INVALID_PARTNER_TYPE' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO partners (
            event_id, partner_name, partner_type, referral_code, utm_source_alias,
            default_utm_medium, default_utm_campaign, partnership_type, commission_rate,
            mandatory_target, complimentary_passes_limit, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          event.id,
          partnerName,
          partnerType,
          referralCode,
          utmAlias,
          defaultMedium,
          defaultCampaign,
          partnershipType,
          commissionRate,
          mandatoryTarget,
          compLimit,
          status,
          notes
        );

      syncPartnerLinks(db, info.lastInsertRowid, config.publicBaseUrl);
      const overview = buildAdminOverview(db, config, {});
      const created = overview.partners.find((p) => p.id === Number(info.lastInsertRowid));
      logAdminAudit(db, session.sub, 'create_partner', 'partner', info.lastInsertRowid, {
        partner_name: partnerName,
        referral_code: referralCode
      });
      return sendJson(res, 201, { ok: true, partner: created });
    } catch (err) {
      return sendJson(res, 409, { ok: false, error: 'REFERRAL_CODE_EXISTS', message: err.message });
    }
  }

  const partnerIdMatch = pathname.match(/^\/api\/admin\/partners\/(\d+)$/);
  if (method === 'PUT' && partnerIdMatch) {
    const partnerId = Number(partnerIdMatch[1]);
    const existing = db.prepare('SELECT * FROM partners WHERE id = ?').get(partnerId);
    if (!existing) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    const event = resolveEvent(db, body.event_id || existing.event_id);
    const partnerName = sanitizeText(body.partner_name || existing.partner_name, 120);
    const partnerType = sanitizeText(body.partner_type || existing.partner_type, 80);
    const referralCode = sanitizeReferralCode(body.referral_code || existing.referral_code);
    const utmAlias = sanitizeReferralCode(body.utm_source_alias || referralCode);
    const defaultMedium = sanitizeText(body.default_utm_medium || existing.default_utm_medium, 80);
    const defaultCampaign = sanitizeText(body.default_utm_campaign || existing.default_utm_campaign, 80);
    const partnershipType = sanitizeText(body.partnership_type || existing.partnership_type, 80);
    const commissionRate =
      body.commission_rate !== undefined
        ? Math.max(0, Math.min(100, Number(body.commission_rate)))
        : existing.commission_rate;
    const mandatoryTarget = sanitizeText(
      body.mandatory_target !== undefined ? body.mandatory_target : existing.mandatory_target,
      120
    );
    const compLimit =
      body.complimentary_passes_limit !== undefined
        ? Math.max(0, Math.floor(Number(body.complimentary_passes_limit)))
        : existing.complimentary_passes_limit;
    const status = body.status === 'disabled' ? 'disabled' : body.status === 'active' ? 'active' : existing.status;
    const notes = sanitizeText(body.notes !== undefined ? body.notes : existing.notes, 500);

    if (!ALLOWED_PARTNER_TYPES.includes(partnerType)) {
      return sendJson(res, 400, { ok: false, error: 'INVALID_PARTNER_TYPE' });
    }

    try {
      db.prepare(`
        UPDATE partners SET
          event_id = ?, partner_name = ?, partner_type = ?, referral_code = ?, utm_source_alias = ?,
          default_utm_medium = ?, default_utm_campaign = ?, partnership_type = ?, commission_rate = ?,
          mandatory_target = ?, complimentary_passes_limit = ?, status = ?, notes = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).run(
        event.id,
        partnerName,
        partnerType,
        referralCode,
        utmAlias,
        defaultMedium,
        defaultCampaign,
        partnershipType,
        commissionRate,
        mandatoryTarget,
        compLimit,
        status,
        notes,
        partnerId
      );
      syncPartnerLinks(db, partnerId, config.publicBaseUrl);
      const overview = buildAdminOverview(db, config, {});
      const updated = overview.partners.find((p) => p.id === partnerId);
      logAdminAudit(db, session.sub, 'update_partner', 'partner', partnerId, { status, partner_name: partnerName });
      return sendJson(res, 200, { ok: true, partner: updated });
    } catch (err) {
      return sendJson(res, 409, { ok: false, error: 'PARTNER_UPDATE_CONFLICT', message: err.message });
    }
  }

  const statusToggleMatch = pathname.match(/^\/api\/admin\/partners\/(\d+)\/status$/);
  if (method === 'PATCH' && statusToggleMatch) {
    const partnerId = Number(statusToggleMatch[1]);
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }
    const status = body.status === 'disabled' ? 'disabled' : 'active';
    const info = db
      .prepare("UPDATE partners SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
      .run(status, partnerId);
    if (!info.changes) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }
    logAdminAudit(db, session.sub, 'toggle_partner_status', 'partner', partnerId, { status });
    return sendJson(res, 200, { ok: true, id: partnerId, status: status === 'active' ? 'Active' : 'Disabled', raw_status: status });
  }

  // Custom channel tracking link creation for a partner
  const customLinkMatch = pathname.match(/^\/api\/admin\/partners\/(\d+)\/links$/);
  if (method === 'POST' && customLinkMatch) {
    const partnerId = Number(customLinkMatch[1]);
    const partner = db
      .prepare('SELECT p.*, e.landing_path FROM partners p JOIN events e ON e.id = p.event_id WHERE p.id = ?')
      .get(partnerId);
    if (!partner) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }
    const channel = sanitizeReferralCode(body.channel || 'custom') || 'custom';
    const content = sanitizeReferralCode(body.utm_content || channel);
    const medium = sanitizeText(body.utm_medium || partner.default_utm_medium, 80);
    const campaign = sanitizeText(body.utm_campaign || partner.default_utm_campaign, 80);
    const label = sanitizeText(body.label || `${channel} link`, 120);
    const baseUrl = config.publicBaseUrl.replace(/\/+$/, '');
    const fullUrl = `${baseUrl}${partner.landing_path}?utm_source=${encodeURIComponent(
      partner.utm_source_alias
    )}&utm_medium=${encodeURIComponent(medium)}&utm_campaign=${encodeURIComponent(
      campaign
    )}&utm_content=${encodeURIComponent(content)}`;
    const shortUrl = `${baseUrl}/r/${encodeURIComponent(partner.referral_code)}?ch=${encodeURIComponent(content)}`;

    db.prepare(`
      INSERT INTO partner_links (
        partner_id, channel, label, utm_source, utm_medium, utm_campaign, utm_content, full_url, short_url, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(partner_id, channel, utm_content) DO UPDATE SET
        label = excluded.label, utm_medium = excluded.utm_medium, utm_campaign = excluded.utm_campaign,
        full_url = excluded.full_url, short_url = excluded.short_url, is_active = 1
    `).run(partnerId, channel, label, partner.utm_source_alias, medium, campaign, content, fullUrl, shortUrl);

    const links = db.prepare('SELECT * FROM partner_links WHERE partner_id = ? ORDER BY id ASC').all(partnerId);
    return sendJson(res, 201, { ok: true, links });
  }

  // Individual Partner Report: GET /api/admin/partners/:id/report
  const reportMatch = pathname.match(/^\/api\/admin\/partners\/(\d+)\/report$/);
  if (method === 'GET' && reportMatch) {
    const partnerId = Number(reportMatch[1]);
    const from = urlObj.searchParams.get('from');
    const to = urlObj.searchParams.get('to');
    const overview = buildAdminOverview(db, config, { from, to });
    const partner = overview.partners.find((p) => p.id === partnerId);
    if (!partner) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }

    const channelBreakdown = db
      .prepare(
        `SELECT COALESCE(NULLIF(utm_content, ''), channel, 'direct') AS channel,
                COUNT(*) AS clicks,
                COUNT(DISTINCT NULLIF(visitor_id, '')) AS unique_visitors
         FROM referral_clicks
         WHERE partner_id = ? AND is_bot = 0
         GROUP BY channel
         ORDER BY clicks DESC`
      )
      .all(partnerId);

    const dailyClicks = db
      .prepare(
        `SELECT substr(clicked_at, 1, 10) AS day, COUNT(*) AS clicks
         FROM referral_clicks
         WHERE partner_id = ? AND is_bot = 0
         GROUP BY day
         ORDER BY day ASC`
      )
      .all(partnerId);

    const registrations = listRegistrations(db, { partner_id: partnerId, from, to });
    return sendJson(res, 200, {
      ok: true,
      partner,
      channel_breakdown: channelBreakdown,
      daily_clicks: dailyClicks,
      registrations
    });
  }

  // Downloadable QR Code: GET /api/admin/partners/:id/qr?format=svg|png&mode=short|ref|utm&channel=...
  const qrMatch = pathname.match(/^\/api\/admin\/partners\/(\d+)\/qr$/);
  if (method === 'GET' && qrMatch) {
    const partnerId = Number(qrMatch[1]);
    const partner = db
      .prepare('SELECT p.*, e.landing_path FROM partners p JOIN events e ON e.id = p.event_id WHERE p.id = ?')
      .get(partnerId);
    if (!partner) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }

    const format = (urlObj.searchParams.get('format') || 'svg').toLowerCase() === 'png' ? 'png' : 'svg';
    const mode = (urlObj.searchParams.get('mode') || 'short').toLowerCase();
    const channel = sanitizeReferralCode(urlObj.searchParams.get('channel') || '');
    const customUrl = sanitizeText(urlObj.searchParams.get('target_url') || '', 400);
    const baseUrl = config.publicBaseUrl.replace(/\/+$/, '');

    let qrTarget = `${baseUrl}/r/${encodeURIComponent(partner.referral_code)}`;
    if (customUrl && customUrl.startsWith(baseUrl)) {
      qrTarget = customUrl;
    } else if (mode === 'ref') {
      qrTarget = `${baseUrl}${partner.landing_path}?ref=${encodeURIComponent(partner.referral_code)}`;
    } else if (mode === 'utm') {
      qrTarget = `${baseUrl}${partner.landing_path}?utm_source=${encodeURIComponent(
        partner.utm_source_alias
      )}&utm_medium=${encodeURIComponent(partner.default_utm_medium)}&utm_campaign=${encodeURIComponent(
        partner.default_utm_campaign
      )}${channel ? '&utm_content=' + encodeURIComponent(channel) : ''}`;
    } else if (channel) {
      qrTarget += `?ch=${encodeURIComponent(channel)}`;
    }

    const filename = `${partner.referral_code}${channel ? '-' + channel : ''}-qr.${format}`;
    if (format === 'png') {
      const buf = renderQrPng(qrTarget, { scale: 10, margin: 4 });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.end(buf);
      return;
    }

    const svg = renderQrSvg(qrTarget, { size: 420, margin: 4 });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.end(svg);
    return;
  }

  // 6. Registrations List & Manual Approvals / Status Overrides
  if (method === 'GET' && pathname === '/api/admin/registrations') {
    const registrations = listRegistrations(db, {
      event_id: urlObj.searchParams.get('event_id'),
      partner_id: urlObj.searchParams.get('partner_id'),
      payment_status: urlObj.searchParams.get('payment_status'),
      from: urlObj.searchParams.get('from'),
      to: urlObj.searchParams.get('to'),
      search: urlObj.searchParams.get('search')
    });
    return sendJson(res, 200, { ok: true, registrations });
  }

  // Explicit Manual Complimentary Pass Approval (never auto-issued!)
  const compMatch = pathname.match(/^\/api\/admin\/registrations\/([A-Za-z0-9_-]+)\/complimentary$/);
  if (method === 'POST' && compMatch) {
    const regId = sanitizeText(compMatch[1], 80);
    const reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId);
    if (!reg) {
      return sendJson(res, 404, { ok: false, error: 'REGISTRATION_NOT_FOUND' });
    }
    if (reg.pass_tier !== 'standard') {
      return sendJson(res, 400, {
        ok: false,
        error: 'COMPLIMENTARY_STANDARD_PASS_ONLY',
        message: 'Complimentary allocation applies strictly to Standard Virtual Passes.'
      });
    }
    if (reg.payment_status === 'complimentary') {
      return sendJson(res, 200, { ok: true, duplicate: true, registration: reg });
    }
    if (reg.payment_status === 'paid') {
      return sendJson(res, 409, { ok: false, error: 'ALREADY_PAID' });
    }

    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }
    const approvalNote = sanitizeText(body.note || '', 300);
    if (!approvalNote) {
      return sendJson(res, 400, {
        ok: false,
        error: 'APPROVAL_NOTE_REQUIRED',
        message: 'Manual complimentary approval requires verification note (e.g. promotional deliverables verified).'
      });
    }

    if (reg.partner_id) {
      const partner = db.prepare('SELECT * FROM partners WHERE id = ?').get(reg.partner_id);
      if (partner && partner.complimentary_passes_approved >= partner.complimentary_passes_limit) {
        return sendJson(res, 409, {
          ok: false,
          error: 'COMPLIMENTARY_ALLOCATION_EXHAUSTED',
          message: `All ${partner.complimentary_passes_limit} complimentary passes for ${partner.partner_name} have already been approved.`
        });
      }
    }

    db.exec('BEGIN;');
    try {
      db.prepare(`
        UPDATE registrations
        SET payment_status = 'complimentary',
            amount_paid = 0.0,
            payment_provider = 'manual_admin_approval',
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).run(regId);

      if (reg.partner_id) {
        db.prepare(
          'UPDATE partners SET complimentary_passes_approved = complimentary_passes_approved + 1 WHERE id = ?'
        ).run(reg.partner_id);
      }

      db.prepare(`
        INSERT INTO payment_transactions (
          registration_id, partner_id, provider, gateway_event_id, transaction_id,
          event_type, status, amount, currency, signature_verified, raw_payload_json
        ) VALUES (?, ?, 'manual', ?, ?, 'manual_complimentary', 'complimentary', 0.0, ?, 1, ?)
      `).run(
        regId,
        reg.partner_id,
        `manual:comp:${regId}`,
        `COMP-${regId}`,
        reg.currency,
        JSON.stringify({ approved_by: session.sub, note: approvalNote })
      );

      logAdminAudit(db, session.sub, 'approve_complimentary_pass', 'registration', regId, {
        partner_id: reg.partner_id,
        note: approvalNote
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId);
    if (config.googleSheetsWebhookUrl) {
      syncToGoogleSheetsWebhook(config.googleSheetsWebhookUrl, {
        action: 'payment_complimentary',
        registration: updated
      }).catch(() => {});
    }
    return sendJson(res, 200, { ok: true, registration: updated });
  }

  // Manual Payment Status Reconciliation (for invoice/wire/refund adjustments)
  const payStatusMatch = pathname.match(/^\/api\/admin\/registrations\/([A-Za-z0-9_-]+)\/payment-status$/);
  if (method === 'POST' && payStatusMatch) {
    const regId = sanitizeText(payStatusMatch[1], 80);
    const reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId);
    if (!reg) {
      return sendJson(res, 404, { ok: false, error: 'REGISTRATION_NOT_FOUND' });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'INVALID_JSON' });
    }

    const nextStatus = sanitizeText(body.payment_status, 32);
    if (!['pending', 'paid', 'cancelled', 'refunded', 'failed'].includes(nextStatus)) {
      return sendJson(res, 400, { ok: false, error: 'INVALID_PAYMENT_STATUS' });
    }

    const txId = sanitizeText(body.transaction_id || reg.transaction_id || `MANUAL-${Date.now()}`, 120);
    const amountPaid =
      nextStatus === 'paid'
        ? Math.max(0, Number(body.amount_paid ?? reg.amount_expected ?? 0))
        : 0;

    db.exec('BEGIN;');
    try {
      if (reg.payment_status === 'complimentary' && nextStatus !== 'complimentary' && reg.partner_id) {
        db.prepare(
          'UPDATE partners SET complimentary_passes_approved = MAX(0, complimentary_passes_approved - 1) WHERE id = ?'
        ).run(reg.partner_id);
      }

      db.prepare(`
        UPDATE registrations
        SET payment_status = ?, amount_paid = ?, transaction_id = ?, payment_provider = 'manual_admin',
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).run(nextStatus, amountPaid, txId, regId);

      db.prepare(`
        INSERT INTO payment_transactions (
          registration_id, partner_id, provider, gateway_event_id, transaction_id,
          event_type, status, amount, currency, signature_verified, raw_payload_json
        ) VALUES (?, ?, 'manual', ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        regId,
        reg.partner_id,
        `manual:${nextStatus}:${regId}:${Date.now()}`,
        txId,
        `manual_${nextStatus}`,
        nextStatus,
        amountPaid,
        reg.currency,
        JSON.stringify({ updated_by: session.sub, note: sanitizeText(body.note || '', 300) })
      );

      if (nextStatus === 'paid' || nextStatus === 'refunded') {
        recordTrackingEvent(db, {
          eventId: reg.event_id,
          partner: reg.partner_id ? { id: reg.partner_id, referral_code: reg.referral_code } : null,
          visitorId: reg.visitor_id,
          sessionId: reg.session_id,
          eventType: nextStatus === 'paid' ? 'purchase' : 'refund',
          referralCode: reg.referral_code,
          utmSource: reg.utm_source,
          utmMedium: reg.utm_medium,
          utmCampaign: reg.utm_campaign,
          utmContent: reg.utm_content,
          meta: { registration_id: reg.id, transaction_id: txId, value: nextStatus === 'paid' ? amountPaid : reg.amount_paid || reg.amount_expected, currency: reg.currency },
          dedupeKey: `manual:${nextStatus}:${txId}`
        });
      }

      logAdminAudit(db, session.sub, 'update_payment_status', 'registration', regId, {
        from: reg.payment_status,
        to: nextStatus,
        amount_paid: amountPaid,
        transaction_id: txId
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId);
    if (nextStatus === 'paid' || nextStatus === 'refunded') {
      sendGa4ServerEvent({
        measurementId: config.ga4MeasurementId,
        apiSecret: config.ga4ApiSecret,
        clientId: reg.visitor_id,
        eventName: nextStatus === 'paid' ? 'purchase' : 'refund',
        params: {
          transaction_id: txId,
          value: nextStatus === 'paid' ? amountPaid : reg.amount_paid || reg.amount_expected,
          currency: reg.currency,
          registration_id: reg.id,
          partner_id: reg.partner_id ? String(reg.partner_id) : '',
          referral_code: reg.referral_code || ''
        }
      }).catch(() => {});
    }
    if (config.googleSheetsWebhookUrl) {
      syncToGoogleSheetsWebhook(config.googleSheetsWebhookUrl, {
        action: `payment_${nextStatus}`,
        registration: updated
      }).catch(() => {});
    }
    return sendJson(res, 200, { ok: true, registration: updated });
  }

  // 7. CSV Exports
  if (method === 'GET' && pathname === '/api/admin/export/partners.csv') {
    const overview = buildAdminOverview(db, config, {
      event_id: urlObj.searchParams.get('event_id'),
      partner_type: urlObj.searchParams.get('partner_type'),
      status: urlObj.searchParams.get('status'),
      search: urlObj.searchParams.get('search'),
      from: urlObj.searchParams.get('from'),
      to: urlObj.searchParams.get('to')
    });
    const csv = serializePartnersCsv(overview.partners);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="buildtek-partners-performance.csv"');
    res.end(csv);
    return;
  }

  const singlePartnerCsvMatch = pathname.match(/^\/api\/admin\/export\/partners\/(\d+)\.csv$/);
  if (method === 'GET' && singlePartnerCsvMatch) {
    const partnerId = Number(singlePartnerCsvMatch[1]);
    const from = urlObj.searchParams.get('from');
    const to = urlObj.searchParams.get('to');
    const overview = buildAdminOverview(db, config, { from, to });
    const partner = overview.partners.find((p) => p.id === partnerId);
    if (!partner) {
      return sendJson(res, 404, { ok: false, error: 'PARTNER_NOT_FOUND' });
    }
    const regs = listRegistrations(db, { partner_id: partnerId, from, to });
    const summaryCsv = serializePartnersCsv([partner]);
    const regCsv = serializeRegistrationsCsv(regs);
    const combined = `${summaryCsv}\r\nRegistration Attribution Details\r\n${regCsv}`;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="partner-${partner.referral_code}-report.csv"`);
    res.end(combined);
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/export/registrations.csv') {
    const regs = listRegistrations(db, {
      event_id: urlObj.searchParams.get('event_id'),
      partner_id: urlObj.searchParams.get('partner_id'),
      payment_status: urlObj.searchParams.get('payment_status'),
      from: urlObj.searchParams.get('from'),
      to: urlObj.searchParams.get('to'),
      search: urlObj.searchParams.get('search')
    });
    const csv = serializeRegistrationsCsv(regs);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="buildtek-registrations-attribution.csv"');
    res.end(csv);
    return;
  }

  return sendJson(res, 404, { ok: false, error: 'ADMIN_ENDPOINT_NOT_FOUND' });
}


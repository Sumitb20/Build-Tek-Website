/**
 * AI-SEC GLOBAL SUMMIT 2027 — CLIENT REFERRAL ATTRIBUTION, PERSISTENCE & GA4 ENGINE
 * Supports:
 * - ?ref=<code_or_partner> AND ?utm_source=<code>&utm_medium=...&utm_campaign=...
 * - Branded short links (/r/<code>)
 * - 30-day consent-aware first-party storage (localStorage + first-party cookie, session fallback)
 * - Separate First-Touch & Last-Touch storage (Last valid referral wins; direct visits NEVER overwrite)
 * - Server-side partner ID validation when API is connected (strict active-only enforcement)
 * - Deduplicated, PII-free GA4 events: referral_visit, registration_click, registration_start, registration_complete, purchase
 */
(function () {
    'use strict';

    const CFG = window.AI_SEC_CONFIG || {};
    const REF_CFG = CFG.referral || {};
    const TRACK_CFG = CFG.tracking || {};

    const ATTRIBUTION_DAYS = Number(REF_CFG.attributionWindowDays || 30);
    const ATTRIBUTION_MS = ATTRIBUTION_DAYS * 24 * 60 * 60 * 1000;
    const STORAGE_KEY = REF_CFG.storageKey || 'aisec_ref_attr_v1';
    const COOKIE_NAME = REF_CFG.cookieName || 'aisec_ref_attr';
    const VISITOR_COOKIE = REF_CFG.visitorCookieName || 'aisec_vid';
    const CONSENT_KEY = TRACK_CFG.cookieConsentCookieName || 'aisec_cookie_consent_v1';
    const SESSION_KEY = 'aisec_ref_session_id';

    function getApiBase() {
        const host = (window.location.hostname || '').toLowerCase();
        const isLocal = host === 'localhost' || host === '127.0.0.1';
        if (isLocal || REF_CFG.sameOriginApiEnabled === true) {
            return '';
        }
        if (REF_CFG.apiBaseUrl && typeof REF_CFG.apiBaseUrl === 'string') {
            return REF_CFG.apiBaseUrl.replace(/\/+$/, '');
        }
        return null;
    }

    function randomId(prefix) {
        try {
            const bytes = new Uint8Array(10);
            window.crypto.getRandomValues(bytes);
            const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
            return `${prefix}_${hex}`;
        } catch {
            return `${prefix}_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
        }
    }

    function getCookie(name) {
        try {
            const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
            return m ? decodeURIComponent(m[1]) : '';
        } catch {
            return '';
        }
    }

    function setCookie(name, value, maxAgeSeconds) {
        try {
            const isHttps = window.location.protocol === 'https:';
            const parts = [
                `${name}=${encodeURIComponent(value)}`,
                'Path=/',
                `Max-Age=${Math.floor(maxAgeSeconds)}`,
                'SameSite=Lax'
            ];
            if (isHttps) parts.push('Secure');
            document.cookie = parts.join('; ');
        } catch {}
    }

    function deleteCookie(name) {
        setCookie(name, '', 0);
    }

    function getConsentState() {
        if (navigator.globalPrivacyControl === true) return 'gpc_declined';
        try {
            const ls = localStorage.getItem(CONSENT_KEY);
            if (ls === 'declined' || ls === 'granted') return ls;
        } catch {}
        const ck = getCookie(CONSENT_KEY);
        if (ck === 'declined' || ck === 'granted') return ck;
        // Functional analytics/attribution active unless explicitly declined per site policy
        return 'functional';
    }

    function isPersistentStorageAllowed() {
        const st = getConsentState();
        return st !== 'declined' && st !== 'gpc_declined';
    }

    function getOrCreateVisitorId() {
        const cookieVid = getCookie(VISITOR_COOKIE);
        if (cookieVid && /^[a-zA-Z0-9_-]{8,64}$/.test(cookieVid)) {
            try { sessionStorage.setItem(VISITOR_COOKIE, cookieVid); } catch {}
            return cookieVid;
        }
        try {
            const lsVid = localStorage.getItem(VISITOR_COOKIE);
            if (lsVid && /^[a-zA-Z0-9_-]{8,64}$/.test(lsVid)) {
                if (isPersistentStorageAllowed()) setCookie(VISITOR_COOKIE, lsVid, ATTRIBUTION_DAYS * 86400);
                return lsVid;
            }
            const ssVid = sessionStorage.getItem(VISITOR_COOKIE);
            if (ssVid && /^[a-zA-Z0-9_-]{8,64}$/.test(ssVid)) return ssVid;
        } catch {}

        const newVid = randomId('v');
        try { sessionStorage.setItem(VISITOR_COOKIE, newVid); } catch {}
        if (isPersistentStorageAllowed()) {
            try { localStorage.setItem(VISITOR_COOKIE, newVid); } catch {}
            setCookie(VISITOR_COOKIE, newVid, ATTRIBUTION_DAYS * 86400);
        }
        return newVid;
    }

    function getSessionId() {
        try {
            let sid = sessionStorage.getItem(SESSION_KEY);
            if (!sid) {
                sid = randomId('s');
                sessionStorage.setItem(SESSION_KEY, sid);
            }
            return sid;
        } catch {
            return randomId('s');
        }
    }

    function loadAttribution() {
        const now = Date.now();
        const tryParse = (raw) => {
            if (!raw) return null;
            try {
                const obj = JSON.parse(raw);
                if (!obj || typeof obj !== 'object') return null;
                if (obj.expires_at && Date.parse(obj.expires_at) < now) return null;
                if (!obj.last_touch && !obj.first_touch) return null;
                return obj;
            } catch {
                return null;
            }
        };

        try {
            const ssObj = tryParse(sessionStorage.getItem(STORAGE_KEY));
            if (isPersistentStorageAllowed()) {
                const lsObj = tryParse(localStorage.getItem(STORAGE_KEY));
                if (lsObj) return lsObj;
                const ckObj = tryParse(getCookie(COOKIE_NAME));
                if (ckObj) return ckObj;
            }
            return ssObj;
        } catch {
            return null;
        }
    }

    function saveAttribution(state) {
        if (!state) return;
        const serialized = JSON.stringify(state);
        try { sessionStorage.setItem(STORAGE_KEY, serialized); } catch {}

        if (isPersistentStorageAllowed()) {
            try { localStorage.setItem(STORAGE_KEY, serialized); } catch {}
            const remainingSec = Math.max(
                60,
                Math.floor((Date.parse(state.expires_at) - Date.now()) / 1000)
            );
            setCookie(COOKIE_NAME, serialized, Math.min(ATTRIBUTION_DAYS * 86400, remainingSec));
            if (state.visitor_id) {
                setCookie(VISITOR_COOKIE, state.visitor_id, ATTRIBUTION_DAYS * 86400);
            }
        } else {
            try { localStorage.removeItem(STORAGE_KEY); } catch {}
            deleteCookie(COOKIE_NAME);
            deleteCookie(VISITOR_COOKIE);
        }
    }

    function applyConsentChange(newConsent) {
        setCookie(CONSENT_KEY, newConsent, 365 * 86400);
        if (newConsent === 'declined') {
            try { localStorage.removeItem(STORAGE_KEY); } catch {}
            try { localStorage.removeItem(VISITOR_COOKIE); } catch {}
            deleteCookie(COOKIE_NAME);
            deleteCookie(VISITOR_COOKIE);
        } else if (newConsent === 'granted') {
            try {
                const ssRaw = sessionStorage.getItem(STORAGE_KEY);
                if (ssRaw) {
                    saveAttribution(JSON.parse(ssRaw));
                }
            } catch {}
        }
    }

    function cleanCode(val) {
        return String(val || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    }

    function lookupStaticPartner({ ref, utmSource }) {
        const map = REF_CFG.staticPartners || {};
        const cand = cleanCode(ref) || cleanCode(utmSource);
        if (!cand) return { valid: false, reason: 'none', partner: null };
        const p = map[cand];
        if (!p) return { valid: false, reason: 'not_found', partner: null };
        if (p.status !== 'active') return { valid: false, reason: 'disabled', partner: null };
        return { valid: true, reason: 'ok', partner: p };
    }

    async function validatePartner({ ref, utmSource }) {
        const apiBase = getApiBase();
        if (apiBase === null) {
            return lookupStaticPartner({ ref, utmSource });
        }
        try {
            const q = new URLSearchParams();
            if (ref) q.set('ref', ref);
            if (utmSource) q.set('utm_source', utmSource);
            const res = await fetch(`${apiBase}/api/partners/validate?${q.toString()}`, {
                method: 'GET',
                credentials: 'include'
            });
            if (!res.ok) return lookupStaticPartner({ ref, utmSource });
            return await res.json();
        } catch {
            return lookupStaticPartner({ ref, utmSource });
        }
    }

    /**
     * Strip any accidental PII before calling GA4 gtag.
     */
    function scrubGa4Params(params) {
        const out = {};
        const forbidden = /^(email|work_email|name|full_name|phone|phone_number|mobile|linkedin|linkedin_url|password)$/i;
        for (const [k, v] of Object.entries(params || {})) {
            if (forbidden.test(k)) continue;
            if (typeof v === 'string' && /@/.test(v) && k !== 'page_location') continue;
            if (v !== undefined && v !== null && v !== '') {
                out[k] = v;
            }
        }
        if (out.page_location) {
            try {
                const u = new URL(out.page_location);
                ['email', 'name', 'phone', 'linkedin', 'work_email', 'full_name'].forEach((p) => u.searchParams.delete(p));
                out.page_location = u.toString();
            } catch {}
        }
        return out;
    }

    function sendGa4Once(eventName, dedupeKey, params) {
        if (typeof window.gtag !== 'function') return false;
        const storageToken = `aisec_ga4_sent:${dedupeKey}`;
        try {
            if (dedupeKey && sessionStorage.getItem(storageToken)) return false;
            if (eventName === 'purchase' && dedupeKey && localStorage.getItem(storageToken)) return false;
        } catch {}

        const safeParams = scrubGa4Params(params);
        window.gtag('event', eventName, safeParams);

        try {
            if (dedupeKey) sessionStorage.setItem(storageToken, '1');
            if (eventName === 'purchase' && dedupeKey) localStorage.setItem(storageToken, '1');
        } catch {}
        return true;
    }

    async function postServerTrack(payload) {
        const apiBase = getApiBase();
        if (apiBase === null) return null;
        try {
            const res = await fetch(`${apiBase}/api/track`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                keepalive: true,
                body: JSON.stringify(payload)
            });
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    }

    let currentState = loadAttribution();
    const visitorId = getOrCreateVisitorId();
    const sessionId = getSessionId();

    function buildTouchFromPartner(partner, urlParams, externalReferrer, nowIso) {
        const code = partner.referral_code;
        return {
            partner_id: partner.partner_id || partner.id,
            partner_name: partner.partner_name,
            partner_type: partner.partner_type || '',
            referral_code: code,
            utm_source: urlParams.get('utm_source') || partner.utm_source_alias || code,
            utm_medium: urlParams.get('utm_medium') || partner.default_utm_medium || 'community_partner',
            utm_campaign: urlParams.get('utm_campaign') || partner.default_utm_campaign || 'aisec2027',
            utm_content: urlParams.get('utm_content') || urlParams.get('ch') || '',
            utm_term: urlParams.get('utm_term') || '',
            referrer: externalReferrer || '',
            timestamp: nowIso
        };
    }

    function syncUtmSessionCache(attr) {
        if (!attr || !attr.last_touch) return;
        const lt = attr.last_touch;
        try {
            const utmObj = {
                partner_id: lt.partner_id,
                partner_name: lt.partner_name,
                referral_code: lt.referral_code,
                utm_source: lt.utm_source,
                utm_medium: lt.utm_medium,
                utm_campaign: lt.utm_campaign
            };
            if (lt.utm_content) utmObj.utm_content = lt.utm_content;
            if (lt.utm_term) utmObj.utm_term = lt.utm_term;
            sessionStorage.setItem('aisec_utm_params', JSON.stringify(utmObj));
        } catch {}
    }

    const readyPromise = (async () => {
        const urlParams = new URLSearchParams(window.location.search);
        const refParam = urlParams.get('ref') || '';
        const utmSourceParam = urlParams.get('utm_source') || '';
        const shortRedirectToken = urlParams.get('_rclk') || '';
        const externalReferrer =
            document.referrer && !document.referrer.includes(window.location.hostname)
                ? document.referrer
                : '';

        if (refParam || utmSourceParam) {
            const validation = await validatePartner({ ref: refParam, utmSource: utmSourceParam });
            if (validation && validation.valid && validation.partner) {
                const nowIso = new Date().toISOString();
                const expiresAt = new Date(Date.now() + ATTRIBUTION_MS).toISOString();
                const touch = buildTouchFromPartner(validation.partner, urlParams, externalReferrer, nowIso);
                const existing = loadAttribution();

                const nextState = {
                    visitor_id: visitorId,
                    first_touch: existing && existing.first_touch ? existing.first_touch : touch,
                    last_touch: touch,
                    expires_at: expiresAt,
                    updated_at: nowIso
                };
                currentState = nextState;
                saveAttribution(nextState);
                syncUtmSessionCache(nextState);

                const visitDedupe = `referral_visit:${sessionId}:${touch.referral_code}`;
                sendGa4Once('referral_visit', visitDedupe, {
                    partner_id: String(touch.partner_id),
                    partner_name: touch.partner_name,
                    referral_code: touch.referral_code,
                    utm_source: touch.utm_source,
                    utm_medium: touch.utm_medium,
                    utm_campaign: touch.utm_campaign,
                    utm_content: touch.utm_content,
                    touch_type: existing && existing.first_touch ? 'last_touch_update' : 'first_and_last_touch',
                    event_slug: REF_CFG.eventSlug || 'ai-sec-2027'
                });

                await postServerTrack({
                    event_type: 'referral_visit',
                    event_slug: REF_CFG.eventSlug || 'ai-sec-2027',
                    visitor_id: visitorId,
                    session_id: sessionId,
                    ref: refParam,
                    referral_code: touch.referral_code,
                    utm_source: touch.utm_source,
                    utm_medium: touch.utm_medium,
                    utm_campaign: touch.utm_campaign,
                    utm_content: touch.utm_content,
                    utm_term: touch.utm_term,
                    referrer: externalReferrer,
                    page_url: window.location.href,
                    consent_state: getConsentState(),
                    short_redirect_token: shortRedirectToken,
                    dedupe_key: visitDedupe
                });

                // Strip temporary internal _rclk token from address bar without reload
                if (shortRedirectToken && window.history && window.history.replaceState) {
                    try {
                        urlParams.delete('_rclk');
                        const qs = urlParams.toString();
                        const cleanUrl = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
                        window.history.replaceState({}, '', cleanUrl);
                    } catch {}
                }
            } else if (refParam) {
                // Invalid or disabled partner: preserve existing valid attribution untouched
                syncUtmSessionCache(currentState);
                await postServerTrack({
                    event_type: 'invalid_referral_attempt',
                    event_slug: REF_CFG.eventSlug || 'ai-sec-2027',
                    visitor_id: visitorId,
                    session_id: sessionId,
                    ref: refParam,
                    page_url: window.location.href
                });
            } else {
                syncUtmSessionCache(currentState);
            }
        } else {
            // Direct visit or cross-page navigation: NEVER overwrite existing referral attribution
            // and never count plain navigation/returning visits as new partner link clicks
            syncUtmSessionCache(currentState);
        }

        // Handle return from Razorpay checkout (?reg_id=...&payment_callback=1) cleanly via server verification
        const regIdParam = urlParams.get('reg_id');
        if (regIdParam) {
            await verifyRegistrationPaymentStatus(regIdParam);
        }

        return currentState;
    })();

    async function verifyRegistrationPaymentStatus(regId) {
        const apiBase = getApiBase();
        if (apiBase === null || !regId) return null;
        try {
            const res = await fetch(`${apiBase}/api/registrations/${encodeURIComponent(regId)}/status`, {
                method: 'GET',
                credentials: 'include'
            });
            if (!res.ok) return null;
            const statusData = await res.json();
            if (statusData && statusData.payment_status === 'paid' && statusData.transaction_id) {
                sendGa4Once('purchase', `purchase:${statusData.transaction_id}`, {
                    transaction_id: statusData.transaction_id,
                    value: Number(statusData.amount_paid || 0),
                    currency: statusData.currency || 'USD',
                    registration_id: statusData.registration_id,
                    partner_id: statusData.partner_id ? String(statusData.partner_id) : '',
                    partner_name: statusData.partner_name || '',
                    referral_code: statusData.referral_code || '',
                    utm_source: statusData.utm_source || '',
                    utm_medium: statusData.utm_medium || '',
                    utm_campaign: statusData.utm_campaign || '',
                    utm_content: statusData.utm_content || '',
                    pass_tier: statusData.pass_tier || '',
                    items: [
                        {
                            item_id: `aisec2027_${statusData.pass_tier || 'standard'}`,
                            item_name: statusData.pass_type || 'Standard Virtual Pass',
                            price: Number(statusData.amount_paid || 0),
                            quantity: 1
                        }
                    ]
                });
            }
            return statusData;
        } catch {
            return null;
        }
    }

    function ensureHiddenField(form, name, id, value) {
        let el = (id && document.getElementById(id)) || form.querySelector(`input[name="${name}"]`);
        if (!el) {
            el = document.createElement('input');
            el.type = 'hidden';
            el.name = name;
            if (id) el.id = id;
            form.appendChild(el);
        }
        el.value = value === undefined || value === null ? '' : String(value);
        return el;
    }

    function hydrateRegistrationForm(form) {
        if (!form) return;
        const attr = loadAttribution() || currentState;
        const lt = attr?.last_touch || null;
        const ft = attr?.first_touch || null;
        const nowIso = new Date().toISOString();

        const checkedRadio = form.querySelector('input[name="Pass Type"]:checked');
        const passLabel = checkedRadio ? checkedRadio.value : 'Standard Virtual Pass ($199 USD)';

        ensureHiddenField(form, 'partner_id', 'ref_partner_id', lt ? lt.partner_id : '');
        ensureHiddenField(form, 'partner_name', 'ref_partner_name', lt ? lt.partner_name : '');
        ensureHiddenField(form, 'referral_code', 'ref_code', lt ? lt.referral_code : '');
        ensureHiddenField(form, 'first_touch_partner_id', 'ref_first_partner_id', ft ? ft.partner_id : '');
        ensureHiddenField(form, 'first_touch_code', 'ref_first_code', ft ? ft.referral_code : '');
        ensureHiddenField(form, 'utm_source', 'utm_source', lt ? lt.utm_source : '');
        ensureHiddenField(form, 'utm_medium', 'utm_medium', lt ? lt.utm_medium : '');
        ensureHiddenField(form, 'utm_campaign', 'utm_campaign', lt ? lt.utm_campaign : '');
        ensureHiddenField(form, 'utm_content', 'utm_content', lt ? lt.utm_content : '');
        ensureHiddenField(form, 'utm_term', 'utm_term', lt ? lt.utm_term : '');
        ensureHiddenField(
            form,
            'referrer',
            'traffic_referrer',
            (lt && lt.referrer) || document.referrer || ''
        );
        ensureHiddenField(
            form,
            'first_visit_timestamp',
            'first_visit_timestamp',
            (ft && ft.timestamp) || (lt && lt.timestamp) || nowIso
        );
        ensureHiddenField(form, 'registration_timestamp', 'submission_timestamp', nowIso);
        ensureHiddenField(form, 'registration_id', 'registration_id', '');
        ensureHiddenField(form, 'delegate_pass_type', 'delegate_pass_type', passLabel);
        ensureHiddenField(form, 'payment_status', 'payment_status', 'pending');
        ensureHiddenField(form, 'amount_paid', 'amount_paid', '0');
        ensureHiddenField(form, 'currency', 'currency', 'USD');
        ensureHiddenField(form, 'transaction_id', 'transaction_id', '');
        ensureHiddenField(form, 'visitor_id', 'ref_visitor_id', visitorId);
    }

    function trackRegistrationClick(meta = {}) {
        const attr = loadAttribution() || currentState;
        const lt = attr?.last_touch || null;
        const passType = meta.pass_type || 'general';
        const dedupeKey = `reg_click:${sessionId}:${passType}:${Math.floor(Date.now() / 2000)}`;

        sendGa4Once('registration_click', dedupeKey, {
            partner_id: lt ? String(lt.partner_id) : '',
            partner_name: lt ? lt.partner_name : '',
            referral_code: lt ? lt.referral_code : '',
            utm_source: lt ? lt.utm_source : '',
            utm_medium: lt ? lt.utm_medium : '',
            utm_campaign: lt ? lt.utm_campaign : '',
            utm_content: lt ? lt.utm_content : '',
            pass_type: passType,
            event_slug: REF_CFG.eventSlug || 'ai-sec-2027'
        });

        postServerTrack({
            event_type: 'registration_click',
            event_slug: REF_CFG.eventSlug || 'ai-sec-2027',
            visitor_id: visitorId,
            session_id: sessionId,
            referral_code: lt ? lt.referral_code : '',
            utm_source: lt ? lt.utm_source : '',
            utm_medium: lt ? lt.utm_medium : '',
            utm_campaign: lt ? lt.utm_campaign : '',
            utm_content: lt ? lt.utm_content : '',
            page_url: window.location.href,
            meta: { pass_type: passType },
            dedupe_key: `rclick:${sessionId}:${lt ? lt.referral_code : 'direct'}:${passType}`
        });
    }

    function trackRegistrationStart(form) {
        if (!form) return;
        let started = false;
        const handler = () => {
            if (started) return;
            started = true;
            const attr = loadAttribution() || currentState;
            const lt = attr?.last_touch || null;
            const dedupeKey = `reg_start:${sessionId}`;

            sendGa4Once('registration_start', dedupeKey, {
                partner_id: lt ? String(lt.partner_id) : '',
                partner_name: lt ? lt.partner_name : '',
                referral_code: lt ? lt.referral_code : '',
                utm_source: lt ? lt.utm_source : '',
                utm_medium: lt ? lt.utm_medium : '',
                utm_campaign: lt ? lt.utm_campaign : '',
                utm_content: lt ? lt.utm_content : '',
                event_slug: REF_CFG.eventSlug || 'ai-sec-2027'
            });

            postServerTrack({
                event_type: 'registration_start',
                event_slug: REF_CFG.eventSlug || 'ai-sec-2027',
                visitor_id: visitorId,
                session_id: sessionId,
                referral_code: lt ? lt.referral_code : '',
                utm_source: lt ? lt.utm_source : '',
                utm_medium: lt ? lt.utm_medium : '',
                utm_campaign: lt ? lt.utm_campaign : '',
                utm_content: lt ? lt.utm_content : '',
                page_url: window.location.href,
                dedupe_key: `rstart:${sessionId}:${lt ? lt.referral_code : 'direct'}`
            });
        };

        form.addEventListener('focusin', handler, { once: true });
        form.addEventListener('input', handler, { once: true });
    }

    async function submitRegistration(form, payload) {
        await readyPromise;
        hydrateRegistrationForm(form);
        const attr = loadAttribution() || currentState;
        const lt = attr?.last_touch || null;
        const ft = attr?.first_touch || null;

        const regBody = {
            event_slug: REF_CFG.eventSlug || 'ai-sec-2027',
            visitor_id: visitorId,
            session_id: sessionId,
            full_name: payload.full_name,
            work_email: payload.work_email,
            phone: payload.phone,
            job_title: payload.job_title,
            organization: payload.organization,
            country: payload.country,
            linkedin_url: payload.linkedin_url,
            pass_tier: payload.pass_tier,
            pass_type: payload.pass_type,
            tax_invoice_requested: Boolean(payload.tax_invoice_requested),
            company_website_hp: payload.company_website_hp || '',
            referral_code: lt ? lt.referral_code : '',
            last_touch_code: lt ? lt.referral_code : '',
            first_touch_code: ft ? ft.referral_code : '',
            first_visit_timestamp: (ft && ft.timestamp) || (lt && lt.timestamp) || '',
            utm_source: lt ? lt.utm_source : '',
            utm_medium: lt ? lt.utm_medium : '',
            utm_campaign: lt ? lt.utm_campaign : '',
            utm_content: lt ? lt.utm_content : '',
            utm_term: lt ? lt.utm_term : '',
            http_referrer: (lt && lt.referrer) || document.referrer || ''
        };

        const apiBase = getApiBase();
        let serverReg = null;
        if (apiBase !== null) {
            try {
                const res = await fetch(`${apiBase}/api/registrations`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify(regBody)
                });
                if (res.ok) {
                    serverReg = await res.json();
                }
            } catch {}
        }

        const finalRegId = (serverReg && serverReg.registration_id) || `REG-AISEC27-${randomId('L').slice(2, 10).toUpperCase()}`;
        const finalStatus = (serverReg && serverReg.payment_status) || 'pending';
        const finalAmount = serverReg ? serverReg.amount_paid || 0 : 0;
        const finalCurrency = (serverReg && serverReg.currency) || 'USD';
        const finalTxId = (serverReg && serverReg.transaction_id) || '';

        ensureHiddenField(form, 'registration_id', 'registration_id', finalRegId);
        ensureHiddenField(form, 'payment_status', 'payment_status', finalStatus);
        ensureHiddenField(form, 'amount_paid', 'amount_paid', String(finalAmount));
        ensureHiddenField(form, 'currency', 'currency', finalCurrency);
        ensureHiddenField(form, 'transaction_id', 'transaction_id', finalTxId);
        ensureHiddenField(form, 'delegate_pass_type', 'delegate_pass_type', payload.pass_type);
        ensureHiddenField(form, 'registration_timestamp', 'submission_timestamp', new Date().toISOString());

        return {
            serverReg,
            registration_id: finalRegId,
            payment_status: finalStatus,
            payment_link_url: serverReg && serverReg.payment_link_url ? serverReg.payment_link_url : null
        };
    }

    function trackRegistrationComplete({ registration_id, pass_tier, pass_type, value, currency, payment_status }) {
        const attr = loadAttribution() || currentState;
        const lt = attr?.last_touch || null;
        sendGa4Once('registration_complete', `reg_complete:${registration_id}`, {
            registration_id,
            partner_id: lt ? String(lt.partner_id) : '',
            partner_name: lt ? lt.partner_name : '',
            referral_code: lt ? lt.referral_code : '',
            utm_source: lt ? lt.utm_source : '',
            utm_medium: lt ? lt.utm_medium : '',
            utm_campaign: lt ? lt.utm_campaign : '',
            utm_content: lt ? lt.utm_content : '',
            pass_tier,
            pass_type,
            value: Number(value || 0),
            currency: currency || 'USD',
            payment_status: payment_status || 'pending',
            event_slug: REF_CFG.eventSlug || 'ai-sec-2027'
        });
    }

    window.aiSecReferral = {
        ready: () => readyPromise,
        getVisitorId: () => visitorId,
        getSessionId: () => sessionId,
        getAttribution: () => loadAttribution() || currentState,
        applyConsentChange,
        hydrateRegistrationForm,
        trackRegistrationClick,
        trackRegistrationStart,
        submitRegistration,
        trackRegistrationComplete,
        verifyRegistrationPaymentStatus
    };
})();


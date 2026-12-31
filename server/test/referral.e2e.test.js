import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReferralApp } from '../app.js';

function signWebhook(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

function makeCookieJar() {
  const jar = new Map();
  return {
    ingest(setCookieHeaders = []) {
      const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
      for (const raw of list) {
        if (!raw) continue;
        const first = raw.split(';')[0];
        const eq = first.indexOf('=');
        if (eq > 0) {
          const name = first.slice(0, eq).trim();
          const val = first.slice(eq + 1).trim();
          if (!val) jar.delete(name);
          else jar.set(name, val);
        }
      }
    },
    header() {
      return Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    get(name) {
      return jar.get(name);
    }
  };
}

test('BuildTek Referral Tracking System — Full E2E Flow', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buildtek-ref-test-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const webhookSecret = 'rzp_test_webhook_secret_987654';
  const adminPassword = 'StrongTestAdminPassword!2027';
  const sessionSecret = 'session_secret_hex_0123456789abcdef0123456789abcdef';

  const { server, db } = createReferralApp({
    port: 0,
    host: '127.0.0.1',
    sqlitePath,
    publicBaseUrl: 'https://buildtekevents.com',
    adminUsername: 'admin',
    adminPassword,
    sessionSecret,
    razorpayWebhookSecret: webhookSecret
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Helper fetch with realistic browser UA
  async function browserFetch(urlPath, opts = {}, jar = null) {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      ...(opts.headers || {})
    };
    if (jar && jar.header()) headers.Cookie = jar.header();
    const res = await fetch(`${baseUrl}${urlPath}`, {
      redirect: opts.redirect || 'manual',
      ...opts,
      headers
    });
    if (jar && typeof res.headers.getSetCookie === 'function') {
      jar.ingest(res.headers.getSetCookie());
    }
    return res;
  }

  await t.test('1. Pre-seeded NUOecurity satisfies exact partnership conditions', () => {
    const nuo = db.prepare("SELECT p.*, e.name AS event_name, e.event_date FROM partners p JOIN events e ON e.id = p.event_id WHERE p.referral_code = 'nuoecurity'").get();
    assert.ok(nuo);
    assert.equal(nuo.partner_name, 'NUOecurity');
    assert.equal(nuo.partner_type, 'Community Partner');
    assert.equal(nuo.event_name, 'AI-Sec Global Virtual Summit 2027');
    assert.equal(nuo.event_date, '2027-02-12');
    assert.equal(nuo.partnership_type, 'Non-financial');
    assert.equal(nuo.commission_rate, 0);
    assert.equal(nuo.mandatory_target, 'None');
    assert.equal(nuo.complimentary_passes_limit, 2);
    assert.equal(nuo.complimentary_passes_approved, 0);
    assert.equal(nuo.status, 'active');

    const wb = db.prepare("SELECT p.*, e.name AS event_name FROM partners p JOIN events e ON e.id = p.event_id WHERE p.referral_code = 'wiredbusiness'").get();
    assert.ok(wb);
    assert.equal(wb.partner_name, 'WiredBusiness');
    assert.equal(wb.partner_type, 'Media Partner');
    assert.equal(wb.default_utm_medium, 'media_partner');
    assert.equal(wb.complimentary_passes_limit, 2);
    assert.equal(wb.status, 'active');
  });

  await t.test('2. Admin endpoints reject unauthenticated access cleanly (401)', async () => {
    const r1 = await browserFetch('/api/admin/overview');
    assert.equal(r1.status, 401);
    const r2 = await browserFetch('/api/admin/registrations');
    assert.equal(r2.status, 401);
    const r3 = await browserFetch('/api/admin/export/partners.csv');
    assert.equal(r3.status, 401);
  });

  await t.test('3. Branded short redirect /r/nuoecurity, bot exclusion, and UTM equivalence', async () => {
    const jar = makeCookieJar();

    // Bot hit must be ignored
    const botRes = await fetch(`${baseUrl}/r/nuoecurity`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }
    });
    assert.equal(botRes.status, 302);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM referral_clicks').get().c, 0);

    // Real visitor hit
    const realRes = await browserFetch('/r/nuoecurity', { redirect: 'manual' }, jar);
    assert.equal(realRes.status, 302);
    const loc = realRes.headers.get('location');
    assert.match(loc, /^\/aisecsummit\.html\?ref=nuoecurity&utm_source=nuoecurity&utm_medium=community_partner&utm_campaign=aisec2027/);
    assert.ok(jar.get('aisec_vid'));

    // Validate ?ref=nuoecurity and ?utm_source=nuoecurity resolve identically
    const vRef = await (await browserFetch('/api/partners/validate?ref=nuoecurity')).json();
    const vUtm = await (await browserFetch('/api/partners/validate?utm_source=nuoecurity&utm_medium=community_partner&utm_campaign=aisec2027')).json();
    assert.equal(vRef.valid, true);
    assert.equal(vUtm.valid, true);
    assert.equal(vRef.partner.partner_id, vUtm.partner.partner_id);
    assert.equal(vRef.partner.partner_name, 'NUOecurity');

    // WiredBusiness short redirect & UTM alias verification
    const wbRedirect = await browserFetch('/r/wiredbusiness?ch=linkedin', { redirect: 'manual' });
    assert.equal(wbRedirect.status, 302);
    assert.match(wbRedirect.headers.get('location'), /^\/aisecsummit\.html\?ref=wiredbusiness&utm_source=wiredbusiness&utm_medium=media_partner&utm_campaign=aisec2027&utm_content=linkedin/);
    const vWb = await (await browserFetch('/api/partners/validate?utm_source=wiredbusiness&utm_medium=media_partner&utm_campaign=aisec2027')).json();
    assert.equal(vWb.valid, true);
    assert.equal(vWb.partner.partner_name, 'WiredBusiness');

    // Invalid referral code rejected without recording partner click
    const vInv = await (await browserFetch('/api/partners/validate?ref=nonexistent_partner')).json();
    assert.equal(vInv.valid, false);
    assert.equal(vInv.reason, 'not_found');

    const badRedirect = await browserFetch('/r/nonexistent_partner', { redirect: 'manual' });
    assert.equal(badRedirect.status, 302);
    assert.match(badRedirect.headers.get('location'), /ref_status=not_found/);

    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM referral_clicks WHERE referral_code = 'nuoecurity'").get().c, 1);
  });

  await t.test('4. Admin auth, Partner CRUD, disabled partner guard & QR SVG/PNG generation', async () => {
    const adminJar = makeCookieJar();

    const badLogin = await browserFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong-password' })
    }, adminJar);
    assert.equal(badLogin.status, 401);

    const goodLogin = await browserFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: adminPassword })
    }, adminJar);
    assert.equal(goodLogin.status, 200);

    // Create second partner (Affiliate Partner) and third disabled partner
    const p2Res = await browserFetch('/api/admin/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partner_name: 'CyberSec Weekly',
        partner_type: 'Media Partner',
        referral_code: 'cybersecweekly',
        partnership_type: 'Revenue Share',
        commission_rate: 15,
        status: 'active'
      })
    }, adminJar);
    assert.equal(p2Res.status, 201);

    const p3Res = await browserFetch('/api/admin/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partner_name: 'Paused Partner',
        partner_type: 'Affiliate Partner',
        referral_code: 'pausedpartner',
        status: 'disabled'
      })
    }, adminJar);
    assert.equal(p3Res.status, 201);

    // Disabled partner must be rejected on validate & /r/:code
    const vDis = await (await browserFetch('/api/partners/validate?ref=pausedpartner')).json();
    assert.equal(vDis.valid, false);
    assert.equal(vDis.reason, 'disabled');
    const disRedirect = await browserFetch('/r/pausedpartner', { redirect: 'manual' });
    assert.equal(disRedirect.status, 302);
    assert.match(disRedirect.headers.get('location'), /ref_status=disabled/);

    // Verify QR SVG & PNG downloads for NUOecurity
    const svgRes = await browserFetch('/api/admin/partners/1/qr?format=svg', {}, adminJar);
    assert.equal(svgRes.status, 200);
    const svgText = await svgRes.text();
    assert.match(svgText, /<svg[\s\S]*<rect/);

    const pngRes = await browserFetch('/api/admin/partners/1/qr?format=png', {}, adminJar);
    assert.equal(pngRes.status, 200);
    const pngBuf = Buffer.from(await pngRes.arrayBuffer());
    assert.equal(pngBuf.subarray(0, 4).toString('binary'), '\x89PNG');
  });

  await t.test('5. 30-day attribution: direct return non-overwrite & multi-partner first/last-touch', async () => {
    const vJar = makeCookieJar();

    // First touch: NUOecurity
    const t1 = await (
      await browserFetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'referral_visit',
          visitor_id: 'v_multi_partner_001',
          session_id: 's_multi_1',
          ref: 'nuoecurity',
          page_url: 'https://buildtekevents.com/aisecsummit.html?ref=nuoecurity'
        })
      }, vJar)
    ).json();
    assert.equal(t1.attribution.first_touch_code, 'nuoecurity');
    assert.equal(t1.attribution.last_touch_code, 'nuoecurity');

    // Direct return visit: MUST NOT overwrite NUOecurity
    const tDirect = await (
      await browserFetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'referral_visit',
          visitor_id: 'v_multi_partner_001',
          session_id: 's_multi_2',
          ref: '',
          page_url: 'https://buildtekevents.com/aisecsummit.html'
        })
      }, vJar)
    ).json();
    assert.equal(tDirect.attribution.last_touch_code, 'nuoecurity');

    // Invalid code visit: MUST NOT overwrite NUOecurity
    const tBad = await (
      await browserFetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'referral_visit',
          visitor_id: 'v_multi_partner_001',
          session_id: 's_multi_3',
          ref: 'bogus_code',
          page_url: 'https://buildtekevents.com/aisecsummit.html?ref=bogus_code'
        })
      }, vJar)
    ).json();
    assert.equal(tBad.attribution.last_touch_code, 'nuoecurity');

    // Second valid partner visit (cybersecweekly): First touch stays nuoecurity, Last touch becomes cybersecweekly
    const t2 = await (
      await browserFetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'referral_visit',
          visitor_id: 'v_multi_partner_001',
          session_id: 's_multi_4',
          utm_source: 'cybersecweekly',
          utm_medium: 'newsletter',
          utm_campaign: 'aisec2027',
          page_url: 'https://buildtekevents.com/aisecsummit.html?utm_source=cybersecweekly'
        })
      }, vJar)
    ).json();
    assert.equal(t2.attribution.first_touch_code, 'nuoecurity');
    assert.equal(t2.attribution.last_touch_code, 'cybersecweekly');

    // Registration picks last valid touch = cybersecweekly while preserving first_touch_code = nuoecurity
    const regMulti = await (
      await browserFetch('/api/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitor_id: 'v_multi_partner_001',
          session_id: 's_multi_4',
          full_name: 'Alice Security',
          work_email: 'alice@enterprise-sec.com',
          phone: '+14155550199',
          job_title: 'CISO',
          organization: 'Enterprise Sec',
          country: 'United States',
          pass_tier: 'standard',
          pass_type: 'Standard Virtual Pass ($199 USD)'
        })
      })
    ).json();
    assert.equal(regMulti.ok, true);
    assert.equal(regMulti.referral_code, 'cybersecweekly');
    assert.equal(regMulti.first_touch_code, 'nuoecurity');
  });

  await t.test('6. NUOecurity registration, dedupe, sandbox Razorpay webhook + replay guard + refund + manual comp cap', async () => {
    const adminJar = makeCookieJar();
    await browserFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: adminPassword })
    }, adminJar);

    // Register 3 delegates under NUOecurity
    const makeReg = async (name, email, vid) => {
      await browserFetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type: 'referral_visit',
          visitor_id: vid,
          session_id: `s_${vid}`,
          ref: 'nuoecurity',
          utm_content: 'linkedin'
        })
      });
      const r = await browserFetch('/api/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitor_id: vid,
          session_id: `s_${vid}`,
          full_name: name,
          work_email: email,
          phone: '+14155550111',
          job_title: 'Head of Security',
          organization: 'ShieldCorp',
          country: 'India',
          pass_tier: 'standard',
          pass_type: 'Standard Virtual Pass ($199 USD)',
          referral_code: 'nuoecurity'
        })
      });
      return r.json();
    };

    const reg1 = await makeReg('Paid Delegate One', 'paid1@shieldcorp.com', 'v_nuo_1');
    const dupReg1 = await makeReg('Paid Delegate One', 'paid1@shieldcorp.com', 'v_nuo_1');
    assert.equal(reg1.duplicate, false);
    assert.equal(dupReg1.duplicate, true);
    assert.equal(reg1.registration_id, dupReg1.registration_id);

    // Browser status endpoint MUST show pending before webhook — redirects cannot spoof payment
    const preStatus = await (await browserFetch(`/api/registrations/${reg1.registration_id}/status`)).json();
    assert.equal(preStatus.payment_status, 'pending');
    assert.equal(preStatus.work_email, undefined, 'Status endpoint must not leak PII');

    // Forged Razorpay webhook rejected (401)
    const payPayload = JSON.stringify({
      event: 'payment.captured',
      created_at: 1766000000,
      payload: {
        payment: {
          entity: {
            id: 'pay_sandbox_nuo_001',
            amount: 19900,
            currency: 'USD',
            email: 'paid1@shieldcorp.com',
            notes: { registration_id: reg1.registration_id, referral_code: 'nuoecurity' }
          }
        }
      }
    });

    const forged = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'forged_sig' },
      body: payPayload
    });
    assert.equal(forged.status, 401);

    // Valid signed payment.captured webhook
    const validSig = signWebhook(Buffer.from(payPayload), webhookSecret);
    const wh1 = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': validSig,
        'X-Razorpay-Event-Id': 'evt_sandbox_001'
      },
      body: payPayload
    });
    assert.equal(wh1.status, 200);
    const wh1Json = await wh1.json();
    assert.equal(wh1Json.payment_status, 'paid');

    // Replay same Razorpay payment via payment_link.paid event must NOT double count revenue
    const replayPayload = JSON.stringify({
      event: 'payment_link.paid',
      created_at: 1766000005,
      payload: {
        payment: { entity: { id: 'pay_sandbox_nuo_001', amount: 19900, currency: 'USD' } },
        payment_link: { entity: { id: 'plink_001', reference_id: reg1.registration_id, amount_paid: 19900, currency: 'USD' } }
      }
    });
    const whReplay = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(Buffer.from(replayPayload), webhookSecret),
        'X-Razorpay-Event-Id': 'evt_sandbox_002'
      },
      body: replayPayload
    });
    assert.equal(whReplay.status, 200);

    // Verify NUOecurity stats after payment: paid=1, revenue=199
    let ov = await (await browserFetch('/api/admin/overview', {}, adminJar)).json();
    let nuoStats = ov.partners.find((p) => p.referral_code === 'nuoecurity');
    assert.equal(nuoStats.paid_registrations, 1);
    assert.equal(nuoStats.revenue, 199);

    // Process signed refund webhook -> net revenue drops to 0, cancelled_refunded=1
    const refundPayload = JSON.stringify({
      event: 'refund.processed',
      created_at: 1766000100,
      payload: {
        refund: {
          entity: {
            id: 'rfnd_sandbox_001',
            payment_id: 'pay_sandbox_nuo_001',
            amount: 19900,
            currency: 'USD'
          }
        }
      }
    });
    const whRefund = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(Buffer.from(refundPayload), webhookSecret),
        'X-Razorpay-Event-Id': 'evt_sandbox_003'
      },
      body: refundPayload
    });
    assert.equal(whRefund.status, 200);

    ov = await (await browserFetch('/api/admin/overview', {}, adminJar)).json();
    nuoStats = ov.partners.find((p) => p.referral_code === 'nuoecurity');
    assert.equal(nuoStats.paid_registrations, 0);
    assert.equal(nuoStats.revenue, 0);
    assert.equal(nuoStats.cancelled_refunded, 1);

    // Manual Complimentary Standard Pass Limit = 2 (no auto-issuance, requires note, capped at 2)
    const comp1 = await makeReg('Comp One', 'comp1@shieldcorp.com', 'v_nuo_c1');
    const comp2 = await makeReg('Comp Two', 'comp2@shieldcorp.com', 'v_nuo_c2');
    const comp3 = await makeReg('Comp Three', 'comp3@shieldcorp.com', 'v_nuo_c3');

    const failNoNote = await browserFetch(`/api/admin/registrations/${comp1.registration_id}/complimentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: '' })
    }, adminJar);
    assert.equal(failNoNote.status, 400);

    const okComp1 = await browserFetch(`/api/admin/registrations/${comp1.registration_id}/complimentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Verified NUOecurity LinkedIn post #1' })
    }, adminJar);
    assert.equal(okComp1.status, 200);

    const okComp2 = await browserFetch(`/api/admin/registrations/${comp2.registration_id}/complimentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Verified NUOecurity newsletter blast #2' })
    }, adminJar);
    assert.equal(okComp2.status, 200);

    const overCapComp3 = await browserFetch(`/api/admin/registrations/${comp3.registration_id}/complimentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Should fail over quota' })
    }, adminJar);
    assert.equal(overCapComp3.status, 409);

    // Verify CSV Exports work properly
    const csvAll = await (await browserFetch('/api/admin/export/partners.csv', {}, adminJar)).text();
    assert.match(csvAll, /Partner Name,Partner Type,Referral Code/);
    assert.match(csvAll, /NUOecurity,Community Partner,nuoecurity/);

    const csvRegs = await (await browserFetch('/api/admin/export/registrations.csv', {}, adminJar)).text();
    assert.match(csvRegs, /Registration ID,Event,Partner ID,Partner Name/);
    assert.match(csvRegs, /paid1@shieldcorp\.com/);
  });
});


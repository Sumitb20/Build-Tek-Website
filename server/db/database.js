import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export function ensureDirForFile(filePath) {
  if (!filePath || filePath === ':memory:') return;
  const dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

export function openDatabase(sqlitePath) {
  const resolved = sqlitePath === ':memory:' ? ':memory:' : path.resolve(sqlitePath);
  ensureDirForFile(resolved);
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolved !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedStmt = db.prepare('SELECT filename FROM schema_migrations WHERE filename = ?');
  const markStmt = db.prepare('INSERT INTO schema_migrations (filename) VALUES (?)');

  const newlyApplied = [];
  for (const file of files) {
    const exists = appliedStmt.get(file);
    if (exists) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.exec('BEGIN;');
    try {
      db.exec(sql);
      markStmt.run(file);
      db.exec('COMMIT;');
      newlyApplied.push(file);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  return newlyApplied;
}

export function buildPartnerChannelLinks(baseUrl, landingPath, partner) {
  const cleanBase = String(baseUrl || 'https://buildtekevents.com').replace(/\/+$/, '');
  const cleanPath = landingPath.startsWith('/') ? landingPath : `/${landingPath}`;
  const ref = partner.referral_code;
  const src = partner.utm_source_alias || ref;
  const med = partner.default_utm_medium || 'community_partner';
  const camp = partner.default_utm_campaign || 'aisec2027';

  const makeUtm = (channel, content) =>
    `${cleanBase}${cleanPath}?utm_source=${encodeURIComponent(src)}&utm_medium=${encodeURIComponent(
      med
    )}&utm_campaign=${encodeURIComponent(camp)}&utm_content=${encodeURIComponent(content)}`;

  return [
    {
      channel: 'direct_ref',
      label: 'Primary Clean Referral Link (?ref=)',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: '',
      full_url: `${cleanBase}${cleanPath}?ref=${encodeURIComponent(ref)}`,
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}`
    },
    {
      channel: 'utm_default',
      label: 'Primary UTM Attribution Link',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: '',
      full_url: `${cleanBase}${cleanPath}?utm_source=${encodeURIComponent(
        src
      )}&utm_medium=${encodeURIComponent(med)}&utm_campaign=${encodeURIComponent(camp)}`,
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}`
    },
    {
      channel: 'linkedin',
      label: 'LinkedIn Promotional Link',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: 'linkedin',
      full_url: makeUtm('linkedin', 'linkedin'),
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}?ch=linkedin`
    },
    {
      channel: 'instagram',
      label: 'Instagram Promotional Link',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: 'instagram',
      full_url: makeUtm('instagram', 'instagram'),
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}?ch=instagram`
    },
    {
      channel: 'email',
      label: 'Email Newsletter Link',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: 'email',
      full_url: makeUtm('email', 'email'),
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}?ch=email`
    },
    {
      channel: 'website',
      label: 'Partner Website Banner / Button Link',
      utm_source: src,
      utm_medium: med,
      utm_campaign: camp,
      utm_content: 'website',
      full_url: makeUtm('website', 'website'),
      short_url: `${cleanBase}/r/${encodeURIComponent(ref)}?ch=website`
    }
  ];
}

export function syncPartnerLinks(db, partnerId, baseUrl) {
  const partner = db
    .prepare(
      `SELECT p.*, e.landing_path
       FROM partners p
       JOIN events e ON e.id = p.event_id
       WHERE p.id = ?`
    )
    .get(partnerId);
  if (!partner) return [];

  const links = buildPartnerChannelLinks(baseUrl, partner.landing_path, partner);
  const upsert = db.prepare(`
    INSERT INTO partner_links (
      partner_id, channel, label, utm_source, utm_medium, utm_campaign, utm_content, full_url, short_url, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(partner_id, channel, utm_content) DO UPDATE SET
      label = excluded.label,
      utm_source = excluded.utm_source,
      utm_medium = excluded.utm_medium,
      utm_campaign = excluded.utm_campaign,
      full_url = excluded.full_url,
      short_url = excluded.short_url,
      is_active = 1
  `);

  for (const link of links) {
    upsert.run(
      partner.id,
      link.channel,
      link.label,
      link.utm_source,
      link.utm_medium,
      link.utm_campaign,
      link.utm_content,
      link.full_url,
      link.short_url
    );
  }
  return links;
}

export function seedInitialData(db, publicBaseUrl = 'https://buildtekevents.com') {
  db.exec('BEGIN;');
  try {
    db.prepare(`
      INSERT INTO events (slug, name, event_date, landing_path, registration_path, default_campaign, status)
      VALUES ('ai-sec-2027', 'AI-Sec Global Virtual Summit 2027', '2027-02-12', '/aisecsummit.html', '/ai-sec-register.html', 'aisec2027', 'active')
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        event_date = excluded.event_date,
        landing_path = excluded.landing_path,
        registration_path = excluded.registration_path,
        default_campaign = excluded.default_campaign
    `).run();

    const event = db.prepare("SELECT id FROM events WHERE slug = 'ai-sec-2027'").get();

    db.prepare(`
      INSERT INTO partners (
        event_id,
        partner_name,
        partner_type,
        referral_code,
        utm_source_alias,
        default_utm_medium,
        default_utm_campaign,
        partnership_type,
        commission_rate,
        mandatory_target,
        complimentary_passes_limit,
        complimentary_passes_approved,
        status,
        notes
      ) VALUES (
        ?,
        'NUOecurity',
        'Community Partner',
        'nuoecurity',
        'nuoecurity',
        'community_partner',
        'aisec2027',
        'Non-financial',
        0.0,
        'None',
        2,
        0,
        'active',
        'Initial Community Partner. Complimentary passes are approved manually only after promotional commitments are fulfilled. Never expose delegate PII to partner.'
      )
      ON CONFLICT(referral_code) DO NOTHING
    `).run(event.id);

    const nuo = db.prepare("SELECT id FROM partners WHERE referral_code = 'nuoecurity'").get();
    if (nuo) {
      syncPartnerLinks(db, nuo.id, publicBaseUrl);
    }

    db.prepare(`
      INSERT INTO partners (
        event_id,
        partner_name,
        partner_type,
        referral_code,
        utm_source_alias,
        default_utm_medium,
        default_utm_campaign,
        partnership_type,
        commission_rate,
        mandatory_target,
        complimentary_passes_limit,
        complimentary_passes_approved,
        status,
        notes
      ) VALUES (
        ?,
        'WiredBusiness',
        'Media Partner',
        'wiredbusiness',
        'wiredbusiness',
        'media_partner',
        'aisec2027',
        'Non-financial',
        0.0,
        'Website listing, 1 pre-event article, 3 LinkedIn, 2 social, newsletter, 1 post-event coverage',
        2,
        0,
        'active',
        'Official Media Partner (Vittoria Elliott, contact@thewiredbusiness.com). Asset exchange by 8 Jan 2027; listing & announcement 12 Jan 2027. Complimentary passes approved manually only after promotional deliverables go live. Never expose delegate PII.'
      )
      ON CONFLICT(referral_code) DO NOTHING
    `).run(event.id);

    const wb = db.prepare("SELECT id FROM partners WHERE referral_code = 'wiredbusiness'").get();
    if (wb) {
      syncPartnerLinks(db, wb.id, publicBaseUrl);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function initDatabase({ sqlitePath, publicBaseUrl = 'https://buildtekevents.com' }) {
  const db = openDatabase(sqlitePath);
  runMigrations(db);
  seedInitialData(db, publicBaseUrl);
  return db;
}


import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { initDatabase } from './db/database.js';
import { RateLimiter } from './lib/security.js';
import { applyCors, sendJson, setSecurityHeaders } from './lib/http-helpers.js';
import { handlePublicRoutes } from './routes/public.js';
import { handleAdminRoutes } from './routes/admin.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

export function loadConfigFromEnv(overrides = {}) {
  const allowedRaw = overrides.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? 'https://buildtekevents.com,https://www.buildtekevents.com';
  return {
    port: Number(overrides.port ?? process.env.PORT ?? 3080),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    publicBaseUrl: overrides.publicBaseUrl ?? process.env.PUBLIC_BASE_URL ?? 'https://buildtekevents.com',
    allowedOrigins: String(allowedRaw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    trustProxy: String(overrides.trustProxy ?? process.env.TRUST_PROXY ?? 'false').toLowerCase() === 'true',
    sqlitePath: overrides.sqlitePath ?? process.env.SQLITE_PATH ?? './server/data/referrals.sqlite',
    adminUsername: overrides.adminUsername ?? process.env.ADMIN_USERNAME ?? 'admin',
    adminPassword: overrides.adminPassword ?? process.env.ADMIN_PASSWORD ?? '',
    adminPasswordHash: overrides.adminPasswordHash ?? process.env.ADMIN_PASSWORD_HASH ?? '',
    sessionSecret: overrides.sessionSecret ?? process.env.SESSION_SECRET ?? '',
    ipHashSalt: overrides.ipHashSalt ?? process.env.IP_HASH_SALT ?? 'buildtek-default-salt',
    razorpayWebhookSecret: overrides.razorpayWebhookSecret ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
    razorpayKeyId: overrides.razorpayKeyId ?? process.env.RAZORPAY_KEY_ID ?? '',
    razorpayKeySecret: overrides.razorpayKeySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '',
    ga4MeasurementId: overrides.ga4MeasurementId ?? process.env.GA4_MEASUREMENT_ID ?? 'G-HJL88YELRT',
    ga4ApiSecret: overrides.ga4ApiSecret ?? process.env.GA4_API_SECRET ?? '',
    googleSheetsWebhookUrl: overrides.googleSheetsWebhookUrl ?? process.env.GOOGLE_SHEETS_WEBHOOK_URL ?? '',
    staticRoot: path.resolve(overrides.staticRoot ?? process.cwd())
  };
}

function serveStaticFile(req, res, urlObj, staticRoot) {
  let reqPath = '/';
  try {
    reqPath = decodeURIComponent(urlObj.pathname);
  } catch {
    return false;
  }

  // Block sensitive internal directories/files from static file serving
  const lower = reqPath.toLowerCase();
  if (
    lower.startsWith('/server') ||
    lower.startsWith('/.') ||
    lower.startsWith('/_backups') ||
    lower.includes('/.env') ||
    lower.endsWith('.sqlite') ||
    lower.endsWith('.db') ||
    lower === '/package.json' ||
    lower === '/package-lock.json'
  ) {
    res.statusCode = 403;
    res.end('Forbidden');
    return true;
  }

  let candidate = path.normalize(path.join(staticRoot, reqPath === '/' ? 'index.html' : reqPath));
  if (!candidate.startsWith(staticRoot)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return true;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    candidate = path.join(candidate, 'index.html');
  }

  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
    return false;
  }

  const ext = path.extname(candidate).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.statusCode = 200;
  res.setHeader('Content-Type', mime);
  if (lower.startsWith('/admin')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
  }
  fs.createReadStream(candidate).pipe(res);
  return true;
}

export function createReferralApp(configOverrides = {}) {
  const config = loadConfigFromEnv(configOverrides);
  const db = initDatabase({
    sqlitePath: config.sqlitePath,
    publicBaseUrl: config.publicBaseUrl
  });

  const ctx = {
    db,
    config,
    publicLimiter: new RateLimiter({ windowMs: 60_000, maxHits: 120 }),
    loginLimiter: new RateLimiter({ windowMs: 15 * 60_000, maxHits: 20 })
  };

  const server = http.createServer(async (req, res) => {
    try {
      setSecurityHeaders(res, req.url?.startsWith('/admin') || req.url?.startsWith('/api/admin'));
      applyCors(req, res, config.allowedOrigins);

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      const handledPublic = await handlePublicRoutes(req, res, urlObj, ctx);
      if (handledPublic !== false) return;

      const handledAdmin = await handleAdminRoutes(req, res, urlObj, ctx);
      if (handledAdmin !== false) return;

      if (req.method === 'GET' || req.method === 'HEAD') {
        const served = serveStaticFile(req, res, urlObj, config.staticRoot);
        if (served) return;
      }

      sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
    } catch (err) {
      console.error('[BuildTek Referral Server Error]', err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'INTERNAL_SERVER_ERROR' });
      }
    }
  });

  return { server, db, config };
}


import fs from 'node:fs';
import path from 'node:path';
import { initDatabase, openDatabase, runMigrations, seedInitialData } from './database.js';
import { hashPassword } from '../lib/security.js';
import { renderQrSvg, renderQrPng } from '../lib/qr.js';

const cmd = process.argv[2] || 'migrate';
const sqlitePath = process.env.SQLITE_PATH || './server/data/referrals.sqlite';
const publicBaseUrl = process.env.PUBLIC_BASE_URL || 'https://buildtekevents.com';

if (cmd === 'migrate') {
  const db = openDatabase(sqlitePath);
  const applied = runMigrations(db);
  db.close();
  console.log(`Migrations complete (${applied.length} newly applied):`, applied);
} else if (cmd === 'seed') {
  const db = initDatabase({ sqlitePath, publicBaseUrl });
  const partners = db.prepare('SELECT id, partner_name, referral_code, status FROM partners').all();
  db.close();
  console.log('Seed complete. Active partners:', partners);
} else if (cmd === 'hash-password') {
  const pw = process.argv[3];
  if (!pw || pw.length < 8) {
    console.error('Usage: npm run hash-password -- "<strong-password-min-8-chars>"');
    process.exit(1);
  }
  console.log(hashPassword(pw));
} else if (cmd === 'generate-qr') {
  const code = (process.argv[3] || 'nuoecurity').trim().toLowerCase();
  const targetUrl = `${publicBaseUrl.replace(/\/+$/, '')}/r/${encodeURIComponent(code)}`;
  const outDir = path.resolve('./assets/ai-sec/qr');
  fs.mkdirSync(outDir, { recursive: true });
  const svgPath = path.join(outDir, `${code}-referral-qr.svg`);
  const pngPath = path.join(outDir, `${code}-referral-qr.png`);
  fs.writeFileSync(svgPath, renderQrSvg(targetUrl, { size: 420, margin: 4 }), 'utf8');
  fs.writeFileSync(pngPath, renderQrPng(targetUrl, { scale: 10, margin: 4 }));
  console.log(`Generated QR codes for ${targetUrl}:\n- ${svgPath}\n- ${pngPath}`);
} else {
  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}


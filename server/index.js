import fs from 'node:fs';
import path from 'node:path';
import { createReferralApp } from './app.js';

// Load local .env if present (zero external dependency dotenv loader)
function loadDotEnv(envFile = path.resolve('.env')) {
  if (!fs.existsSync(envFile)) return;
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const { server, db, config } = createReferralApp();

server.listen(config.port, config.host, () => {
  console.log(`BuildTek Referral & Admin Server listening on http://${config.host}:${config.port}`);
  console.log(`Database: ${config.sqlitePath}`);
  console.log(`Admin Portal: http://127.0.0.1:${config.port}/admin/referrals/`);
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {}
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);


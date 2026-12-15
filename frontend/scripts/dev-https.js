#!/usr/bin/env node
/**
 * dev-https.js — start the React dev server over HTTPS.
 *
 *   npm run dev:https        https://localhost:3000                (this computer only)
 *   npm run dev:https:lan    also https://<LAN-IP>:3000            (other devices on your network)
 *
 * Cross-platform (Windows / macOS / Linux), no extra dependency. Environment overrides:
 *   PORT (default 3000) · SSL_CRT_FILE / SSL_KEY_FILE (use your own certificate instead of .cert/)
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { lanIPs, certSans } = require('./net');

const root = path.join(__dirname, '..');
const lan = process.argv.includes('--lan') || process.env.HTTPS_LAN === '1';
const port = process.env.PORT || '3000';
const crt = process.env.SSL_CRT_FILE || path.join(root, '.cert', 'localhost.pem');
const key = process.env.SSL_KEY_FILE || path.join(root, '.cert', 'localhost-key.pem');
const ips = lan ? lanIPs() : [];

function runSetup(extra = []) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'https-setup.js'), ...extra], { stdio: 'inherit' });
  return r.status === 0 && fs.existsSync(crt) && fs.existsSync(key);
}

if (!fs.existsSync(crt) || !fs.existsSync(key)) {
  console.log('No local HTTPS certificate found — running the one-time setup…\n');
  if (!runSetup(lan ? ['--lan'] : [])) {
    console.error('\n✖ Cannot start over HTTPS without a certificate. Fix the problem above, or run `npm start` for plain HTTP.');
    process.exit(1);
  }
}

// In LAN mode the certificate must contain this computer's current IP(s), otherwise other devices get a name-mismatch error.
if (lan) {
  if (ips.length === 0) {
    console.error('\n✖ No LAN IPv4 address found. Connect to your Wi-Fi/Ethernet network and try again.');
    process.exit(1);
  }
  const sans = certSans(fs.readFileSync(crt));
  const missing = sans ? ips.filter(ip => !sans.includes(ip)) : [];
  if (missing.length) {
    console.log(`\nThe certificate does not cover your LAN address(es): ${missing.join(', ')}`);
    if (process.env.SSL_CRT_FILE) { console.error('You supplied your own certificate — regenerate it with these IPs in its SANs.'); process.exit(1); }
    console.log('Regenerating it now (mkcert)…\n');
    if (!runSetup(['--force', '--lan'])) { console.error('\n✖ Could not regenerate the certificate.'); process.exit(1); }
  }
}

let reactScripts;
try { reactScripts = require.resolve('react-scripts/bin/react-scripts.js', { paths: [root] }); }
catch { console.error('✖ react-scripts is not installed. Run `npm install` in the frontend folder first.'); process.exit(1); }

const env = {
  ...process.env, HTTPS: 'true', SSL_CRT_FILE: crt, SSL_KEY_FILE: key, PORT: port,
  HOST: lan ? '0.0.0.0' : 'localhost',         // 0.0.0.0 = all interfaces (needed for other devices)
  BROWSER: process.env.BROWSER || 'none',
};

const line = '─'.repeat(64);
console.log(`\n${line}\n  ICAT development server (HTTPS)\n${line}`);
console.log(`  This computer :  https://localhost:${port}`);
if (lan) {
  ips.forEach(ip => console.log(`  Local network :  https://${ip}:${port}`));
  console.log(`\n  ⚠ LAN mode exposes the DEV server to everyone on this network.`);
  console.log(`    • Use only on a trusted private network (never public Wi-Fi).`);
  console.log(`    • Allow inbound TCP ${port} for the PRIVATE profile / local subnet only — see docs/LOCAL_HTTPS.md.`);
  console.log(`    • Other devices must trust the mkcert root CA (.cert/rootCA.pem) — see docs/LOCAL_HTTPS.md.`);
  console.log(`    • Set APP_BASE_URL=https://${ips[0]}:${port} in backend/.env so e-mailed links work for them.`);
  console.log(`    • The Django backend stays on 127.0.0.1:8000 and is NOT exposed (the dev server proxies /api).`);
} else {
  console.log(`  Other devices :  run  npm run dev:https:lan  to allow access from your network`);
}
console.log(`${line}\n`);

const child = spawn(process.execPath, [reactScripts, 'start'], { cwd: root, env, stdio: 'inherit' });
['SIGINT', 'SIGTERM'].forEach(sig => process.on(sig, () => child.kill(sig)));
child.on('exit', code => process.exit(code ?? 0));

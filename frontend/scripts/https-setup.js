#!/usr/bin/env node
/**
 * https-setup.js — create a locally TRUSTED development certificate with mkcert.
 *
 *   npm run https:setup            # create certs if missing (and install the local CA)
 *   npm run https:setup -- --force # regenerate
 *
 * Works on Windows, macOS and Linux (plain Node, no extra dependencies).
 * Output: frontend/.cert/localhost.pem + localhost-key.pem  (git-ignored — never commit keys).
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CERT_DIR = path.join(__dirname, '..', '.cert');
const CERT = path.join(CERT_DIR, 'localhost.pem');
const KEY = path.join(CERT_DIR, 'localhost-key.pem');
// Extra names/IPs (e.g. your LAN IP for testing on a phone):  npm run https:setup -- --force 192.168.1.20
const { lanIPs } = require('./net');
const LAN = process.argv.includes('--lan') || process.env.HTTPS_LAN === '1';
const EXTRA = process.argv.slice(2).filter(a => !a.startsWith('--'));
// SANs: localhost + loopback always; with --lan also every private IPv4 of this machine (a certificate valid for
// "localhost" is NOT valid for https://192.168.x.x — each name/IP that people type must be listed).
const HOSTS = [...new Set(['localhost', '127.0.0.1', '::1', ...(LAN ? lanIPs() : []), ...EXTRA])];

function installHelp() {
  const p = process.platform;
  const lines = ['', 'mkcert is not installed (or not on your PATH). Install it once, then re-run `npm run https:setup`:', ''];
  if (p === 'win32') {
    lines.push('  Windows (PowerShell / cmd):', '    winget install FiloSottile.mkcert', '      or  choco install mkcert', '      or  scoop install mkcert');
  } else if (p === 'darwin') {
    lines.push('  macOS:', '    brew install mkcert', '    brew install nss     # only needed for Firefox');
  } else {
    lines.push('  Linux:',
      '    Debian/Ubuntu:  sudo apt install libnss3-tools mkcert   (or download a binary from the releases page)',
      '    Fedora:         sudo dnf install nss-tools mkcert',
      '    Arch:           sudo pacman -S nss mkcert',
      '    Homebrew:       brew install mkcert');
  }
  lines.push('', '  Releases / other options: https://github.com/FiloSottile/mkcert#installation', '');
  return lines.join('\n');
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
}

function mkcertAvailable() {
  const r = spawnSync('mkcert', ['-version'], { stdio: 'ignore', shell: process.platform === 'win32' });
  return r.status === 0;
}

function main() {
  const force = process.argv.includes('--force');
  if (!force && fs.existsSync(CERT) && fs.existsSync(KEY)) {
    console.log(`✔ Certificate already present: ${path.relative(process.cwd(), CERT)}`);
    console.log('  If your LAN IP changed or you want LAN access, run: npm run https:setup -- --force --lan');
    console.log('  (use `npm run https:setup -- --force` to regenerate)');
    return 0;
  }
  if (!mkcertAvailable()) {
    console.error(installHelp());
    return 1;
  }
  console.log('Installing the mkcert local certificate authority (may ask for your admin password)…');
  const inst = run('mkcert', ['-install']);
  const caInstalled = inst.status === 0;
  if (!caInstalled) {
    console.warn('\n⚠ `mkcert -install` could not add the CA to your trust store (needs admin rights).\n' +
      '  The certificate will still be generated, but browsers will NOT trust it until you run\n' +
      '  `mkcert -install` in an elevated/admin terminal and restart the browser.');
  }
  fs.mkdirSync(CERT_DIR, { recursive: true });
  const gen = run('mkcert', ['-cert-file', CERT, '-key-file', KEY, ...HOSTS]);
  if (gen.status !== 0) {
    console.error('\n✖ Certificate generation failed.');
    return 1;
  }
  console.log(`\n✔ Created ${path.relative(process.cwd(), CERT)} and ${path.relative(process.cwd(), KEY)}`);
  console.log('  Valid for: ' + HOSTS.join(', '));
  try {                                   // public root CA only (never the CA key) — handy for installing on phones
    const root = spawnSync('mkcert', ['-CAROOT'], { encoding: 'utf8', shell: process.platform === 'win32' }).stdout.trim();
    const src = path.join(root, 'rootCA.pem');
    if (root && fs.existsSync(src)) { fs.copyFileSync(src, path.join(CERT_DIR, 'rootCA.pem')); console.log('  Root CA (public) copied to .cert/rootCA.pem — install it on other devices you want to trust this certificate.'); }
  } catch { /* optional convenience */ }
  console.log('  Firefox on Linux/Windows reads its own store — if it still warns, install nss/certutil and re-run with --force.');
  return 0;
}

process.exit(main());

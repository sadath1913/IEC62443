/** Helpers shared by the HTTPS dev scripts. Plain Node, no dependencies. */
const os = require('os');

/** Private IPv4 addresses of this computer (LAN), most likely first. Skips loopback and link-local. */
function lanIPs() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;                       // link-local (no DHCP)
      const virtual = /^(docker|br-|veth|virbr|vboxnet|vmnet|utun|awdl|llw|lo)/i.test(name);
      out.push({ name, address: a.address, virtual });
    }
  }
  return out.sort((x, y) => Number(x.virtual) - Number(y.virtual)).map(x => x.address);
}

/** IPs / DNS names covered by a PEM certificate's Subject Alternative Names (Node >= 15.6). */
function certSans(pem) {
  try {
    const { X509Certificate } = require('crypto');
    const san = new X509Certificate(pem).subjectAltName || '';
    return san.split(/,\s*/).map(x => x.replace(/^(DNS|IP Address):/i, '').trim().toLowerCase());
  } catch { return null; }
}

module.exports = { lanIPs, certSans };

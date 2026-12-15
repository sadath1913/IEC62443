/**
 * Dev-server proxy (replaces the "proxy" field in package.json).
 *
 * Why not the "proxy" field: with CRA 5 it makes webpack-dev-server compute an allowed host
 * from the machine's LAN IP and CRASHES at startup ("allowedHosts[0] should be a non-empty
 * string") on computers without a private network address (offline laptops, some VPN setups).
 * It also resolved "localhost" to ::1 first on Node >= 17 while Django listens on 127.0.0.1.
 *
 * The browser only ever talks to the dev server (https://localhost:3000); this middleware
 * forwards /api and /media to Django over loopback, so there is no mixed content, no CORS
 * preflight and the session cookie stays same-origin.
 *
 * Override the backend with API_PROXY_TARGET (e.g. http://127.0.0.1:9000).
 */
const { createProxyMiddleware } = require('http-proxy-middleware');

const TARGET = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8000';

// Security headers for the DEVELOPMENT server (production uses nginx — see nginx.conf / security-headers.conf).
// The dev server is only meant for localhost. If you must let others reach it, these headers keep it from
// advertising itself (X-Powered-By) and give browsers the same protections as production.
// Set DEV_CSP=0 to switch off just the Content-Security-Policy (e.g. when using a browser extension that
// injects scripts).
const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",          // style-loader injects <style> tags in development
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",               // webpack-dev-server hot reload socket
  "frame-src 'self' about: blob: data:",       // react-error-overlay renders in an iframe
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

module.exports = function setupProxy(app) {
  app.disable('x-powered-by');                 // no "X-Powered-By: Express" fingerprint
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.DEV_CSP !== '0') res.setHeader('Content-Security-Policy', DEV_CSP);
    next();
  });
  app.use(
    ['/api', '/media'],
    createProxyMiddleware({
      target: TARGET,
      changeOrigin: true,
      xfwd: true,                 // send X-Forwarded-Proto/Host/For so Django knows the original scheme
      ws: false,                  // the app uses Server-Sent Events (/api/events/), not WebSockets
      proxyTimeout: 120000,
      onProxyRes(proxyRes) {
        // Do not pass the backend's server/framework banner through to the browser.
        delete proxyRes.headers['server'];
        delete proxyRes.headers['x-powered-by'];
        // Server-Sent Events must not be buffered/compressed by the dev proxy.
        if (String(proxyRes.headers['content-type'] || '').includes('text/event-stream')) {
          proxyRes.headers['cache-control'] = 'no-cache, no-transform';
          proxyRes.headers['x-accel-buffering'] = 'no';
        }
      },
      onError(err, req, res) {
        if (res.writeHead && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
        }
        res.end(JSON.stringify({
          detail: `Cannot reach the backend at ${TARGET} (${err.code || err.message}). ` +
                  'Start Django first:  cd backend && python manage.py runserver 127.0.0.1:8000',
        }));
      },
    })
  );
};

// Serveur HTTP : sécurité, session, API, fichiers statiques, tâches de fond.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.ts';
import { configure, createAuth, type AuthConfig } from './auth.ts';
import { routes, readBody, HttpError, notFound, bad } from './http.ts';
import { PORT, HOST, PUBLIC_URL, DATA_DIR, NO_SCHEDULER, TZ } from './config.ts';
import { streamAnalysis } from './ai.ts';
import { startScheduler } from './scheduler.ts';
import './routes.ts';

const STATIC = path.resolve(process.env.STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));

let authConf: AuthConfig;
try { authConf = configure({ host: HOST }); } catch (e) { console.error(`\n  ✖ ${(e as Error).message}\n`); process.exit(1); }
for (const w of authConf.warnings) console.warn(`  ⚠ ${w}`);
const auth = createAuth(authConf, { secure: PUBLIC_URL.startsWith('https://') });

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; script-src 'self'",
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff',
};

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  if (host === req.headers.host) return true;
  try { return !!PUBLIC_URL && host === new URL(PUBLIC_URL).host; } catch { return false; }
}

function sendFile(res: ServerResponse, file: string, cache: string) {
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
}
const isFile = (file: string, base: string) => file.startsWith(base + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();

function serveFile(res: ServerResponse, pathname: string) {
  const file = path.join(STATIC, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (pathname !== '/' && isFile(file, STATIC)) {
    return sendFile(res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  if (path.extname(pathname) || /^\/api(\/|$)/.test(pathname)) throw notFound();
  const index = path.join(STATIC, 'index.html');
  if (!fs.existsSync(index)) throw new HttpError(503, 'Interface non compilée : lance « npm run build ».');
  sendFile(res, index, 'no-cache');
}

type Send = (status: number, data: unknown, headers?: Record<string, string>) => void;

async function handle(req: IncomingMessage, res: ServerResponse, url: URL, send: Send) {
  const method = req.method || 'GET';
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (url.pathname === '/healthz') return send(200, 'ok');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !sameOrigin(req)) throw new HttpError(403, 'Origine refusée');

  if (url.pathname === '/api/session' && method === 'GET') {
    return send(200, { auth_required: auth.required, authenticated: auth.check(req).ok });
  }
  if (url.pathname === '/api/login' && method === 'POST') {
    const body = await readBody(req);
    const r = auth.login(body.password);
    const headers: Record<string, string> = {};
    if (r.setCookie) headers['set-cookie'] = r.setCookie;
    if (r.retryAfter) headers['retry-after'] = String(r.retryAfter);
    return send(r.status, r.body, headers);
  }
  if (url.pathname === '/api/logout' && method === 'POST') {
    return send(200, { ok: true }, { 'set-cookie': auth.logout(req) });
  }
  if (url.pathname.startsWith('/api/')) {
    const session = auth.check(req);
    if (!session.ok) throw new HttpError(401, 'Connexion requise');
    if (session.setCookie) res.setHeader('set-cookie', session.setCookie);
  }

  // analyse Claude : réponse envoyée au fil de l'eau
  if (url.pathname === '/api/ai/analyze' && method === 'POST') {
    const body = await readBody(req);
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const days = Number(body.days);
    if (!question || question.length > 4000) throw bad('Question vide ou trop longue');
    if (!Number.isInteger(days) || days < 1 || days > 365) throw bad('Nombre de jours invalide');
    return streamAnalysis(res, question, days);
  }

  if (url.pathname.startsWith('/api/')) {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readBody(req) : {};
      const out = await r.handler({ params: { ...m.groups }, body, query: url.searchParams });
      return send(200, out ?? { ok: true });
    }
    throw notFound();
  }
  serveFile(res, url.pathname);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const send: Send = (status, data, headers = {}) => {
    const isStr = typeof data === 'string';
    res.writeHead(status, { 'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
    res.end(isStr ? data : JSON.stringify(data));
  };
  try {
    await handle(req, res, url, send);
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    if (!res.headersSent) send(known ? e.status : 500, { error: known ? e.message : 'Erreur serveur' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Move → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n  Données : ${DATA_DIR} · fuseau ${TZ}\n`);
});

const stopScheduler = NO_SCHEDULER ? () => {} : startScheduler();

function shutdown() {
  stopScheduler();
  server.close();
  server.closeAllConnections?.();
  try { db.close(); } catch { /* déjà fermée */ }
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
if (process.connected) process.once('disconnect', shutdown);

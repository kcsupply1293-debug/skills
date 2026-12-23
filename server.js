import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BadRequest, buildRequest, endpointFor, publicModels } from './lib/models.js';
import { ProviderError, createFal } from './lib/fal.js';

const ROOT = fileURLToPath(new URL('./public', import.meta.url));
const MAX_BODY = 15 * 1024 * 1024;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readJson(req) {
  // Requiring JSON makes browsers preflight cross-site posts, which this server never approves.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'That image is too large. Use one under 10 MB.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks)); } catch { throw new HttpError(400, 'Bad JSON.'); }
}

/** @param fal a client from createFal, or null when no key is set */
export function createApp({ fal }) {
  async function api(req, url) {
    if (url.pathname === '/api/status' && req.method === 'GET') {
      return { connected: Boolean(fal), models: publicModels() };
    }
    if (!fal) throw new HttpError(503, 'No API key yet. Add FAL_KEY to .env and restart the server.');
    if (url.pathname === '/api/shots' && req.method === 'POST') {
      const { endpoint, body } = buildRequest(await readJson(req));
      return { requestId: await fal.submit(endpoint, body) };
    }
    const job = url.pathname.match(/^\/api\/shots\/([^/]+)$/);
    if (job && req.method === 'GET') {
      const endpoint = endpointFor(url.searchParams.get('model'), url.searchParams.get('image') === '1');
      return fal.check(endpoint, job[1]);
    }
    throw new HttpError(404, 'Not found.');
  }

  async function file(url) {
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'Bad path.'); }
    const full = normalize(join(ROOT, path === '/' ? 'index.html' : path));
    if (!full.startsWith(ROOT + sep) || full.includes('\0')) throw new HttpError(404, 'Not found.');
    const body = await readFile(full).catch(() => { throw new HttpError(404, 'Not found.'); });
    return { body, type: TYPES[extname(full)] ?? 'application/octet-stream' };
  }

  return createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      // The API spends the owner's money, so only this machine's own pages may use it.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (!LOOPBACK.has(host)) throw new HttpError(403, 'Open this app at http://localhost.');
      const { origin } = req.headers;
      if (origin && origin !== `http://${req.headers.host}`) throw new HttpError(403, 'Cross-site requests are blocked.');

      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return json(200, await api(req, url));
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
      const { body, type } = await file(url);
      res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (err) {
      const status = err instanceof BadRequest ? 400
        : err instanceof ProviderError ? 502
        : err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) json(status, { error: status === 500 ? 'Something broke on the server. See its log.' : err.message });
      else res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const key = process.env.FAL_KEY?.trim();
  const port = Number(process.env.PORT) || 5173;
  createApp({ fal: key ? createFal({ key }) : null }).listen(port, '127.0.0.1', () => {
    console.log(`Keygrip is running at http://localhost:${port}`);
    console.log(key ? 'AI shots are on.' : 'AI shots are off: no FAL_KEY in .env. Everything else works.');
  });
}

// Minimal client for the fal.ai queue API. The key stays on the server.
import { BadRequest } from './models.js';

const REQUEST_ID = /^[A-Za-z0-9_-]{8,80}$/;

export class ProviderError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function explain(status, data) {
  if (status === 401) return 'fal.ai rejected the API key. Check FAL_KEY and restart the server.';
  if (status === 429) return 'fal.ai is rate limiting this key. Wait a minute and try again.';
  const detail = data?.detail ?? data?.error;
  const text = Array.isArray(detail) ? detail.map((d) => d?.msg).filter(Boolean).join('; ') : detail;
  if (status === 403 && !(typeof text === 'string' && text)) {
    return 'fal.ai refused the request. The account may be out of balance, or the key may lack access.';
  }
  return typeof text === 'string' && text ? `fal.ai: ${text.slice(0, 300)}` : `fal.ai answered with error ${status}.`;
}

export function createFal({ key, fetch = globalThis.fetch, base = 'https://queue.fal.run' }) {
  async function call(path, init = {}) {
    let res;
    try {
      res = await fetch(`${base}/${path}`, {
        ...init,
        headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new ProviderError('Could not reach fal.ai. Check the connection and try again.', 502);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ProviderError(explain(res.status, data), res.status);
    return data;
  }

  return {
    async submit(endpoint, body) {
      const data = await call(endpoint, { method: 'POST', body: JSON.stringify(body) });
      if (!REQUEST_ID.test(data?.request_id ?? '')) throw new ProviderError('fal.ai returned no job number.', 502);
      return data.request_id;
    },
    async check(endpoint, requestId) {
      if (!REQUEST_ID.test(requestId)) throw new BadRequest('Bad job number.');
      // Queue lookups use only the owner and app parts of the endpoint.
      const job = `${endpoint.split('/').slice(0, 2).join('/')}/requests/${requestId}`;
      const status = await call(`${job}/status`);
      if (status?.status !== 'COMPLETED') {
        return { state: status?.status === 'IN_QUEUE' ? 'queued' : 'running', position: status?.queue_position ?? null };
      }
      if (status.error) return { state: 'failed', error: `fal.ai: ${String(status.error).slice(0, 300)}` };
      let result;
      try {
        result = await call(job);
      } catch (err) {
        // The job itself failed (for example a safety refusal). Overload and outages are worth another poll.
        if (err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status)) {
          return { state: 'failed', error: err.message };
        }
        throw err;
      }
      const url = result?.video?.url ?? result?.images?.[0]?.url;
      if (!/^https:\/\//.test(url ?? '')) return { state: 'failed', error: 'fal.ai finished the job but returned no file.' };
      return { state: 'done', url };
    },
  };
}

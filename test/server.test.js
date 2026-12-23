import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createApp } from '../server.js';
import { createFal } from '../lib/fal.js';
import { MODELS, buildRequest } from '../lib/models.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const good = { model: 'kling-3-pro', prompt: 'A diver', ratio: '16:9', seconds: 5 };

/** A stand-in for fal.ai that records calls and answers from a script. */
function fakeFal(answers) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const [status, data] = answers.shift();
    return new Response(JSON.stringify(data), { status });
  };
  return { calls, fal: createFal({ key: 'secret-key', fetch }) };
}

async function withApp(fal, run) {
  const app = createApp({ fal });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const { port } = app.address();
  try { await run(`http://localhost:${port}`.replace('localhost', '127.0.0.1'), port); }
  finally { app.closeAllConnections(); app.close(); }
}
const post = (base, body, headers = {}) =>
  fetch(`${base}/api/shots`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const raw = (port, path, headers = {}) => new Promise((resolve, reject) => {
  request({ port, host: '127.0.0.1', path, headers }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
});

test('without a key the app is served and AI shots explain what to do', () => withApp(null, async (base) => {
  assert.equal((await fetch(base)).status, 200);
  const status = await (await fetch(`${base}/api/status`)).json();
  assert.equal(status.connected, false);
  assert.equal(status.models.length, MODELS.length);
  const res = await post(base, good);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /FAL_KEY/);
}));

test('a shot goes from submit to a finished file', async () => {
  const { calls, fal } = fakeFal([
    [200, { request_id: 'abc-12345678' }],
    [200, { status: 'IN_QUEUE', queue_position: 2 }],
    [200, { status: 'COMPLETED' }],
    [200, { video: { url: 'https://files.example/a.mp4' } }],
  ]);
  await withApp(fal, async (base) => {
    const res = await post(base, { ...good, image: PNG });
    assert.deepEqual(await res.json(), { requestId: 'abc-12345678' });
    const poll = async () => (await fetch(`${base}/api/shots/abc-12345678?model=kling-3-pro&image=1`)).json();
    assert.deepEqual(await poll(), { state: 'queued', position: 2 });
    assert.deepEqual(await poll(), { state: 'done', url: 'https://files.example/a.mp4' });
  });
  assert.equal(calls[0].url, 'https://queue.fal.run/fal-ai/kling-video/v3/pro/image-to-video');
  assert.equal(calls[0].init.headers.Authorization, 'Key secret-key');
  assert.equal(JSON.parse(calls[0].init.body).start_image_url, PNG);
  assert.equal(calls[1].url, 'https://queue.fal.run/fal-ai/kling-video/requests/abc-12345678/status');
});

test('a refused job is reported as failed, an outage is retryable', async () => {
  const { fal } = fakeFal([
    [200, { status: 'COMPLETED' }], [422, { detail: [{ msg: 'Content flagged' }] }],
    [200, { status: 'COMPLETED' }], [500, {}],
  ]);
  assert.deepEqual(await fal.check('a/b/c', 'abc-12345678'), { state: 'failed', error: 'fal.ai: Content flagged' });
  await assert.rejects(fal.check('a/b/c', 'abc-12345678'), /error 500/);
});

test('a refusal passes on the reason fal.ai gives', async () => {
  const { fal } = fakeFal([[403, { detail: 'Account locked' }], [403, {}]]);
  await assert.rejects(fal.submit('a/b', {}), { message: 'fal.ai: Account locked' });
  await assert.rejects(fal.submit('a/b', {}), /out of balance/);
});

test('bad input never reaches the provider', async () => {
  const { calls, fal } = fakeFal([]);
  await withApp(fal, async (base) => {
    for (const bad of [{ model: 'nope' }, { prompt: ' ' }, { image: 'https://evil.example/x.png' }, { ratio: '21:9' }]) {
      assert.equal((await post(base, { ...good, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await fetch(`${base}/api/shots/..%2F..%2Fx?model=kling-3-pro`)).status, 400);
  });
  assert.equal(calls.length, 0);
});

test('other sites and other hosts cannot spend the key', async () => {
  const { calls, fal } = fakeFal([]);
  await withApp(fal, async (base, port) => {
    assert.equal((await post(base, good, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await post(base, good, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal(await raw(port, '/api/status', { Host: 'evil.example' }), 403);
  });
  assert.equal(calls.length, 0);
});

test('files outside public are not served', () => withApp(null, async (_base, port) => {
  for (const path of ['/../server.js', '/%2e%2e/server.js', '/..%2f.env', '/../public-x/a']) {
    assert.equal(await raw(port, path), 404, path);
  }
}));

test('the draft model always asks for 512P and refuses to run without a frame', () => {
  const { endpoint, body } = buildRequest({ ...good, model: 'hailuo-02-draft', seconds: 6, image: PNG });
  assert.equal(endpoint, 'fal-ai/minimax/hailuo-02/standard/image-to-video');
  assert.deepEqual(body, { prompt: 'A diver', duration: '6', resolution: '512P', image_url: PNG });
  assert.throws(() => buildRequest({ ...good, model: 'hailuo-02-draft' }), /start frame/);
});

test('each model builds a request with a length it supports', () => {
  for (const m of MODELS) {
    const { endpoint, body } = buildRequest({ ...good, model: m.id, seconds: 8, image: PNG });
    assert.equal(endpoint, m.image);
    if (m.seconds) assert.ok(m.seconds.includes(Number(body.duration)));
    assert.ok(JSON.stringify(body).includes(PNG));
  }
});

import { GROUPS, MOVES, composePrompt, getMove } from './moves.js';
import { buildPlan, movePlan, sketch } from './plan.js';
import { LOOKS, RATIOS, Stage } from './stage.js';
import { SETS } from './sets.js';
import * as takes from './takes.js';

const $ = (id) => document.getElementById(id);
const PREFS = 'keygrip-setup';
const POLL_MS = 5000;

const defaults = {
  source: 'salt', move: 'arc-left', second: null, strength: 1, seconds: 5, ratio: '16:9', look: 'natural',
  tab: 'previs', model: null, scene: '', fromFrame: true, audio: false,
};

function loadPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(PREFS)) ?? {}; } catch { /* storage blocked */ }
  return clean({ ...defaults, ...saved });
}
/** Drops anything a stale or damaged save could hold. */
function clean(s) {
  const known = (list, v, fallback) => (list.some((i) => i.id === v) ? v : fallback);
  return {
    ...s,
    source: known(SETS, s.source, 'salt'), move: known(MOVES, s.move, 'arc-left'), second: known(MOVES, s.second, null),
    look: known(LOOKS, s.look, 'natural'), ratio: RATIOS[s.ratio] ? s.ratio : '16:9',
    strength: Math.min(1.75, Math.max(0.25, Number(s.strength) || 1)), seconds: Math.min(10, Math.max(3, Math.round(s.seconds) || 5)),
    tab: s.tab === 'ai' ? 'ai' : 'previs', scene: String(s.scene ?? ''),
  };
}

const state = loadPrefs();
let stage = null, t = 0, frame = 0, dirty = true, last = 0, recording = null, submitting = false;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let group = null, server = { connected: false, models: [] }, downloads = null, list = [];

/* ---------- Drawing ---------- */

function loop(now) {
  requestAnimationFrame(loop);
  if (!stage || $('view-shoot').hidden) { last = now; return; }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (recording) {
    t = Math.min(1, (now - recording.start) / 1000 / state.seconds);
    dirty = true;
  } else if (playing) {
    t += dt / state.seconds;
    if (t > 1) t = 0;
    dirty = true;
  }
  if (!dirty) return;
  dirty = false;
  stage.draw(state, t, frame++);
  movePlan($('plan'), t);
  $('scrub').value = t;
  $('scrub').style.setProperty('--p', `${t * 100}%`);
  $('clock').value = `${(t * state.seconds).toFixed(1)} of ${state.seconds} s`;
  if (recording && t >= 1) recording.finish();
}

/** Applies the state to every control and redraws. */
function refresh() {
  const move = getMove(state.move), isPhoto = state.source === 'photo';
  buildPlan($('plan'), state);
  $('about').innerHTML = `<strong>${move.name}${state.second ? ` + ${getMove(state.second).name.toLowerCase()}` : ''}</strong>${move.about}`;
  for (const b of $('tiles').children) {
    b.setAttribute('aria-pressed', b.dataset.id === state.move);
    b.hidden = Boolean(group) && getMove(b.dataset.id).group !== group;
  }
  for (const b of $('groups').children) b.setAttribute('aria-pressed', (b.dataset.id || null) === group);
  for (const b of $('sources').children) b.setAttribute('aria-pressed', b.dataset.id === state.source);
  $('strength').value = state.strength;
  $('strength').style.setProperty('--p', `${((state.strength - 0.25) / 1.5) * 100}%`);
  $('strength-out').value = `${Math.round(state.strength * 100)}%`;
  $('second').value = state.second ?? '';
  $('seconds').value = state.seconds;
  $('ratio').value = state.ratio;
  $('look').value = state.look;
  if (stage) stage.setRatio(state.ratio);
  const [w, h] = RATIOS[state.ratio];
  $('monitor').classList.toggle('tall', w / h < 16 / 9 - 0.01);
  $('monitor').classList.toggle('wide', w / h >= 16 / 9 - 0.01);
  $('monitor').classList.toggle('aim', isPhoto);
  $('hint').textContent = isPhoto ? 'Click the subject to set what the camera moves around. A photo has no back, so orbits become a swing.' : '';
  refreshAi();
  for (const el of $('sheet').querySelectorAll('button, select, input, textarea')) if (!el.matches('.go')) el.disabled = Boolean(recording);
  for (const b of $('tiles').children) b.disabled = Boolean(recording);
  $('play').disabled = $('scrub').disabled = Boolean(recording);
  $('play').classList.toggle('paused', !playing);
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  dirty = true;
  try {
    // The photo itself isn't stored, so a reload goes back to a set.
    localStorage.setItem(PREFS, JSON.stringify(state));
  } catch { /* storage blocked */ }
}

function currentModel() { return server.models.find((m) => m.id === state.model) ?? server.models[0]; }
function sceneText() {
  if (state.scene.trim()) return state.scene;
  return SETS.find((s) => s.id === state.source)?.prompt ?? '';
}

function refreshAi() {
  const ai = state.tab === 'ai', model = currentModel(), still = model?.kind === 'image';
  $('tab-previs').setAttribute('aria-selected', !ai);
  $('tab-ai').setAttribute('aria-selected', ai);
  $('pane-previs').hidden = ai;
  $('pane-ai').hidden = !ai;
  $('model-wrap').hidden = !model;
  if (model) $('model').value = model.id;
  $('scene').placeholder = SETS.find((s) => s.id === state.source)?.prompt ?? 'Describe what is in your photo and what happens';
  if ($('scene').value !== state.scene) $('scene').value = state.scene;
  $('from-frame').checked = state.fromFrame;
  $('audio').checked = state.audio;
  $('audio-wrap').hidden = !model || still || model.silent;
  $('prompt').textContent = composePrompt(sceneText(), state, { still });

  let block = '', note = '';
  if (model) {
    note = model.note;
    if (model.seconds && !model.seconds.includes(state.seconds)) {
      const near = model.seconds.reduce((a, b) => (Math.abs(b - state.seconds) < Math.abs(a - state.seconds) ? b : a));
      note += ` It can't shoot ${state.seconds} seconds, so this will run ${near}.`;
    }
    if (still) note += ' The camera move is left out of the prompt.';
  }
  $('model-note').textContent = note;
  if (!server.connected) block = 'AI shots run on your own fal.ai account. Start Keygrip on your computer with FAL_KEY in its .env file to turn them on. Until then you can copy the full prompt into any video tool.';
  else if (model.ratios && !model.ratios.includes(state.ratio)) block = `${model.name} can't shoot ${state.ratio}. Choose ${model.ratios.join(', ')} under Frame.`;
  else if (model.needsFrame && !state.fromFrame) block = `${model.name} needs a start frame. Tick "Start from the first frame in the monitor".`;
  else if (state.source === 'photo' && !state.scene.trim()) block = 'Describe what is in the shot first.';
  $('generate').disabled = Boolean(block) || submitting || Boolean(recording) || !stage;
  $('generate').textContent = submitting ? 'Sending' : still ? 'Generate still' : 'Generate shot';
  $('render').disabled = Boolean(recording) || !stage;
  $('render').textContent = recording ? 'Rendering' : 'Render take';
  $('ai-note').textContent = block || `Charged to your fal.ai account.${state.fromFrame ? ' The first frame is sent to fal.ai.' : ''}`;
}

function say(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

/* ---------- Render here ---------- */

const FORMATS = ['video/mp4;codecs=avc1.4d0028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

function setupOf() {
  const { source, move, second, strength, seconds, ratio, look } = state;
  return { source, move, second, strength, seconds, ratio, look };
}

function titleOf(setup) { return getMove(setup.move).name + (setup.second ? ` + ${getMove(setup.second).name.toLowerCase()}` : ''); }

async function keep(take) {
  const kept = await takes.save(take);
  await showTakes();
  return kept;
}

function render() {
  const type = window.MediaRecorder && $('canvas').captureStream && FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  if (!type) { say('This browser can\'t record video. Try a current Chrome, Edge, Firefox or Safari.', true); return; }
  const setup = setupOf();
  stage.draw(state, 0.5, 0);
  const poster = stage.still('image/jpeg', 0.75);
  stage.draw(state, 0, 0);
  const stream = $('canvas').captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
  const chunks = [];
  let cancelled = null;
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
  const hidden = () => { if (document.hidden) { cancelled = 'The render stopped because this tab was hidden. Keep it in view and render again.'; stop(); } };
  recorder.onerror = () => { cancelled = 'The browser stopped recording. Render again, or try a shorter length.'; stop(); };
  recorder.onstop = async () => {
    document.removeEventListener('visibilitychange', hidden);
    stream.getTracks().forEach((k) => k.stop());
    recording = null;
    refresh();
    if (cancelled || !chunks.length) { say(cancelled ?? 'Nothing was recorded. Render again.', true); return; }
    const blob = new Blob(chunks, { type: type.split(';')[0] });
    const kept = await keep({ id: crypto.randomUUID(), kind: 'video', origin: 'here', state: 'done', created: Date.now(), blob, poster, setup });
    say(kept ? 'Take saved. Find it under Takes.' : 'Take rendered, but this browser won\'t store it. Download it from Takes before you close the page.');
  };
  document.addEventListener('visibilitychange', hidden);
  recording = { start: performance.now(), finish: () => { if (!recording.done) { recording.done = true; setTimeout(stop, 120); } } };
  t = 0;
  recorder.start(250);
  say(`Rendering ${state.seconds} seconds`);
  refresh();
}

/* ---------- Shoot with AI ---------- */

async function api(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Object.assign(new Error(data?.error ?? 'The Keygrip server didn\'t answer. Check that it is still running.'), { status: res.status });
  return data;
}

async function generate() {
  const model = currentModel(), setup = setupOf(), still = model.kind === 'image';
  const prompt = composePrompt(sceneText(), state, { still });
  stage.draw(state, 0, 0);
  const image = state.fromFrame ? stage.still() : null, poster = stage.still('image/jpeg', 0.75);
  submitting = true;
  say('');
  refreshAi();
  try {
    const { requestId } = await api('api/shots', { model: model.id, prompt, image, ratio: state.ratio, seconds: state.seconds, audio: state.audio });
    await keep({
      id: crypto.randomUUID(), kind: model.kind, origin: 'ai', state: 'queued', created: Date.now(), poster: image ? poster : null,
      setup, prompt, scene: state.scene, model: model.id, modelName: model.name, withImage: Boolean(image), requestId,
    });
    say('Shot sent. It will appear under Takes when it is ready.');
    poll();
  } catch (err) {
    say(err.message, true);
  } finally {
    submitting = false;
    refreshAi();
  }
}

let polling = false;
async function poll() {
  if (polling || !server.connected) return;
  polling = true;
  try {
    for (;;) {
      const waiting = list.filter((k) => k.state === 'queued' || k.state === 'running');
      if (!waiting.length) break;
      for (const take of waiting) await check(take);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  } finally { polling = false; }
}

async function check(take) {
  let next;
  try {
    next = await api(`api/shots/${take.requestId}?model=${encodeURIComponent(take.model)}&image=${take.withImage ? 1 : 0}`);
  } catch (err) {
    // Only a request the server calls invalid is final. Anything else may recover, so keep asking.
    if (err.status !== 400) return;
    next = { state: 'failed', error: err.message };
  }
  if (!list.some((k) => k.id === take.id)) return; // Deleted while we asked.
  if (next.state === take.state) return;
  const updated = { ...take, state: next.state, error: next.error };
  if (next.state === 'done') {
    updated.url = next.url;
    // Provider links expire, so keep a copy when the file allows it.
    try {
      const res = await fetch(next.url);
      if (res.ok) updated.blob = await res.blob();
    } catch { /* the link still works for now */ }
    if (!list.some((k) => k.id === take.id)) return;
  }
  await keep(updated);
}

/* ---------- Takes ---------- */

const urls = new Map();
function srcOf(take) {
  if (!take.blob) return take.url;
  if (!urls.has(take.id)) urls.set(take.id, URL.createObjectURL(take.blob));
  return urls.get(take.id);
}
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

async function saveFile(take) {
  const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/png': 'png', 'image/webp': 'webp' }[take.blob.type] ?? (take.kind === 'video' ? 'mp4' : 'jpg');
  const filename = `keygrip-${take.setup.move}-${take.id.slice(0, 6)}.${ext}`;
  if (window.claude?.use) {
    try { await downloads.save({ filename, data: take.blob }); } catch { /* the viewer declined */ }
    return;
  }
  el('a', { href: srcOf(take), download: filename }).click();
}

function reuse(take) {
  if (take.setup.source === 'photo' && !stage?.photo) {
    Object.assign(state, clean({ ...state, ...take.setup, source: 'salt' }));
    say('The set-up is back, except the photo. Photos aren\'t kept, so add it again.');
  } else {
    const source = take.setup.source;
    Object.assign(state, clean({ ...state, ...take.setup }));
    if (source === 'photo') state.source = 'photo';
    say('');
  }
  if (take.origin === 'ai') Object.assign(state, { tab: 'ai', scene: take.scene ?? '', model: take.model });
  t = 0;
  location.hash = 'shoot';
  refresh();
}

function card(take) {
  const screen = el('div', { className: 'screen' });
  if (take.state === 'done') {
    screen.append(take.kind === 'video'
      ? el('video', { src: srcOf(take), controls: true, loop: true, playsInline: true, preload: 'metadata', ...(take.poster && { poster: take.poster }) })
      : el('img', { src: srcOf(take), alt: take.prompt ?? '', loading: 'lazy' }));
  } else {
    if (take.poster) screen.style.backgroundImage = `url(${take.poster})`;
    const text = take.state === 'failed' ? take.error : !server.connected ? 'Waiting. Start Keygrip with your key to fetch it' : take.state === 'queued' ? 'In line at fal.ai' : 'Shooting now';
    screen.append(el('p', { textContent: text }));
  }
  const when = new Date(take.created).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const how = take.origin === 'ai' ? take.modelName : `${take.setup.seconds} s, ${take.setup.ratio}`;
  const acts = el('div', { className: 'acts' });
  if (take.state === 'done' && take.blob && (!window.claude?.use || downloads)) acts.append(el('button', { type: 'button', textContent: 'Download', onclick: () => saveFile(take) }));
  if (take.state === 'done' && !take.blob) acts.append(el('a', { className: 'open', href: take.url, target: '_blank', rel: 'noopener', textContent: 'Open file' }));
  acts.append(
    el('button', { type: 'button', textContent: 'Use this set-up', onclick: () => reuse(take) }),
    el('button', { type: 'button', textContent: 'Delete', onclick: () => discard(take) }),
  );
  const node = el('article', { className: 'card' }, screen, el('h2', { textContent: titleOf(take.setup) }), el('p', { className: 'about', textContent: `${how}. ${when}` }), acts);
  node.dataset.id = take.id;
  node.dataset.state = take.state;
  return node;
}

async function showTakes() {
  list = await takes.all();
  $('count').textContent = list.length || '';
  $('takes-lead').textContent = list.length
    ? 'Takes are kept in this browser only. Download the ones you want to keep for good.'
    : 'No takes yet. Pick a move under Shoot, then choose Render take.';
  // Reuse unchanged cards so a playing video isn't interrupted by a poll.
  const old = new Map([...$('reel').children].map((n) => [n.dataset.id, n]));
  $('reel').replaceChildren(...list.map((take) => {
    const had = old.get(take.id);
    return had && had.dataset.state === take.state && take.state === 'done' ? had : card(take);
  }));
}

let toastTimer;
async function discard(take) {
  await takes.remove(take.id);
  await showTakes();
  const toast = $('toast');
  toast.firstElementChild.textContent = 'Take deleted';
  toast.hidden = false;
  toast.lastElementChild.onclick = async () => { toast.hidden = true; await keep(take); poll(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 8000);
}

/* ---------- Photo ---------- */

async function usePhoto(file) {
  if (!file) return;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { say('That file didn\'t open as a picture. Use a JPEG, PNG or WebP.', true); return; }
  const k = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const c = el('canvas', { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  stage.setPhoto(c);
  const shape = c.width / c.height;
  state.source = 'photo';
  state.ratio = shape > 2 ? '21:9' : shape > 1.25 ? '16:9' : shape > 0.8 ? '1:1' : '9:16';
  t = 0;
  say('');
  refresh();
}

/* ---------- Wiring ---------- */

const options = (select, items) => select.replaceChildren(...items.map(([value, text]) => new Option(text, value)));

function build() {
  $('groups').replaceChildren(...['', ...GROUPS].map((g) => {
    const b = el('button', { type: 'button', textContent: g || 'All' });
    b.dataset.id = g;
    b.onclick = () => { group = g || null; refresh(); };
    return b;
  }));
  $('tiles').replaceChildren(...MOVES.map((m) => {
    const b = el('button', { type: 'button', innerHTML: `${sketch(m.id)}${m.name}` });
    b.dataset.id = m.id;
    b.onclick = () => { state.move = m.id; if (state.second === m.id) state.second = null; t = 0; refresh(); };
    return b;
  }));
  $('sources').replaceChildren(...[...SETS, { id: 'photo', name: 'Your photo' }].map((s) => {
    const b = el('button', { type: 'button', textContent: s.name });
    b.dataset.id = s.id;
    b.onclick = () => {
      if (s.id === 'photo') { $('file').click(); return; }
      state.source = s.id; refresh();
    };
    return b;
  }));
  options($('second'), [['', 'None'], ...MOVES.filter((m) => m.id !== 'static').map((m) => [m.id, m.name])]);
  options($('seconds'), [3, 4, 5, 6, 8, 10].map((s) => [s, `${s} seconds`]));
  options($('ratio'), [['16:9', '16:9 wide'], ['9:16', '9:16 vertical'], ['1:1', '1:1 square'], ['21:9', '21:9 cinema']]);
  options($('look'), LOOKS.map((l) => [l.id, l.name]));
  if (![...$('seconds').options].some((o) => Number(o.value) === state.seconds)) state.seconds = 5;

  const bind = (id, key, read, event = 'change') => $(id).addEventListener(event, (e) => { state[key] = read(e.target); refresh(); });
  bind('strength', 'strength', (n) => Number(n.value), 'input');
  bind('second', 'second', (n) => n.value || null);
  bind('seconds', 'seconds', (n) => Number(n.value));
  bind('ratio', 'ratio', (n) => n.value);
  bind('look', 'look', (n) => n.value);
  bind('model', 'model', (n) => n.value);
  bind('scene', 'scene', (n) => n.value, 'input');
  bind('from-frame', 'fromFrame', (n) => n.checked);
  bind('audio', 'audio', (n) => n.checked);
  for (const tab of ['previs', 'ai']) $(`tab-${tab}`).onclick = () => { state.tab = tab; say(''); refresh(); };
  $('sheet').querySelector('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    state.tab = state.tab === 'ai' ? 'previs' : 'ai';
    refresh();
    $(`tab-${state.tab}`).focus();
  });

  $('file').addEventListener('change', (e) => { usePhoto(e.target.files[0]); e.target.value = ''; });
  $('monitor').addEventListener('dragover', (e) => e.preventDefault());
  $('monitor').addEventListener('drop', (e) => { e.preventDefault(); if (stage && !recording) usePhoto(e.dataTransfer.files[0]); });
  $('canvas').addEventListener('click', (e) => {
    if (state.source !== 'photo' || recording) return;
    const b = $('canvas').getBoundingClientRect(), m = $('monitor').getBoundingClientRect();
    const at = stage.photoPoint((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
    stage.setPhoto(stage.photo.image, at);
    Object.assign($('focus').style, { left: `${e.clientX - m.left}px`, top: `${e.clientY - m.top}px` });
    $('focus').hidden = false;
    setTimeout(() => { $('focus').hidden = true; }, 900);
    dirty = true;
  });

  $('play').onclick = () => { playing = !playing; refresh(); };
  $('scrub').addEventListener('input', (e) => { t = Number(e.target.value); playing = false; refresh(); });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || recording || $('view-shoot').hidden || e.target.closest('button, input, select, textarea, a, summary')) return;
    e.preventDefault();
    $('play').click();
  });
  $('sheet').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!stage || recording || submitting) return;
    if (state.tab === 'previs') render(); else if (!$('generate').disabled) generate();
  });
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('prompt').textContent); say('Prompt copied.'); }
    catch { say('The browser blocked copying. Select the prompt and copy it by hand.', true); }
  };
  addEventListener('hashchange', route);
}

function route() {
  const onTakes = location.hash === '#takes' && !recording;
  $('view-takes').hidden = !onTakes;
  $('view-shoot').hidden = onTakes;
  $('nav-takes').toggleAttribute('aria-current', onTakes);
  $('nav-shoot').toggleAttribute('aria-current', !onTakes);
  dirty = true;
}

async function connect() {
  try { server = await api('api/status'); } catch { /* opened without the server */ }
  options($('model'), server.models.map((m) => [m.id, `${m.name}${m.kind === 'image' ? ' (still)' : ''}`]));
  refresh();
  await showTakes();
  poll();
}

build();
refresh();
route();
connect();
window.claude?.use?.('downloads').then((d) => { downloads = d; $('reel').replaceChildren(); showTakes(); });
// Give the page a chance to paint before the set is built.
requestAnimationFrame(() => setTimeout(() => {
  try {
    stage = new Stage($('canvas'));
    refresh();
    stage.draw(state, 0, 0);
    $('veil').hidden = true;
  } catch (err) {
    console.error(err);
    stage = null;
    $('veil').textContent = 'The 3D view needs WebGL, which this browser has turned off. Turn on hardware acceleration and reload.';
  }
  refresh();
  requestAnimationFrame(loop);
}, 30));

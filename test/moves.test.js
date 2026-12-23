import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, NEUTRAL, composePrompt, offsets, photoRig, rig } from '../public/moves.js';

const shot = (move, extra = {}) => ({ move, second: null, strength: 1, ...extra });
const flatDist = ([x, , z]) => Math.hypot(x, z);

test('every move stays finite, above ground and inside the lens range at every strength', () => {
  for (const { id } of MOVES) for (const strength of [0.25, 1, 1.75]) for (let i = 0; i <= 40; i++) {
    const s = shot(id, { strength, second: 'drone-dive' });
    const r = rig(s, i / 40);
    assert.ok([...r.pos, ...r.look, r.fov, r.pan, r.tilt, r.roll].every(Number.isFinite), id);
    assert.ok(r.pos[1] >= 0.12 && r.fov >= 6 && r.fov <= 105, id);
    assert.ok(Object.values(photoRig(s, i / 40)).every(Number.isFinite), id);
  }
});

test('moves do what their names say', () => {
  assert.ok(flatDist(rig(shot('push-in'), 1).pos) < flatDist(rig(shot('push-in'), 0).pos) / 2);
  assert.ok(flatDist(rig(shot('pull-out'), 1).pos) > flatDist(rig(shot('pull-out'), 0).pos) * 2);
  assert.ok(rig(shot('crash-zoom'), 1).fov < rig(shot('crash-zoom'), 0).fov / 2);
  assert.ok(rig(shot('crane-up'), 1).pos[1] > 5);
  assert.ok(rig(shot('track-left'), 1).pos[0] < 0 && rig(shot('track-right'), 1).pos[0] > 0);
  // The camera arcs to its own left, which is -x when it faces the subject.
  assert.ok(rig(shot('arc-left'), 1).pos[0] < 0);
});

test('a full orbit ends where it began', () => {
  const a = rig(shot('orbit'), 0).pos, b = rig(shot('orbit'), 1).pos;
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9));
});

test('a dolly zoom keeps the subject the same size', () => {
  const size = (t) => {
    const r = rig(shot('dolly-zoom'), t);
    return 1 / (flatDist(r.pos) * Math.tan((r.fov * Math.PI) / 360));
  };
  for (const t of [0.25, 0.5, 0.75, 1]) assert.ok(Math.abs(size(t) / size(0) - 1) < 0.01);
});

test('strength scales and a second move adds', () => {
  assert.equal(offsets(shot('crane-up', { strength: 0.5 }), 1).h, offsets(shot('crane-up'), 1).h / 2);
  const both = rig(shot('crane-up', { second: 'orbit' }), 0.5);
  assert.ok(both.pos[1] > NEUTRAL.height && both.pos[2] < 0);
});

test('prompts carry the scene and the move', () => {
  const p = composePrompt('A diver on a roof. ', shot('orbit', { strength: 1.5, second: 'crane-up' }));
  assert.match(p, /^A diver on a roof\. Camera: .*360.*combined with.*cranes up.*bold/);
  assert.equal(composePrompt('A diver', shot('orbit'), { still: true }), 'A diver.');
  assert.match(composePrompt('', shot('orbit')), /^Camera:/);
});

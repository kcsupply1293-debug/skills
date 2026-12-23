// Camera moves. Pure maths: no DOM, no WebGL, so it can be tested in Node.
//
// A move returns offsets from a neutral camera, as a function of t (0 to 1):
//   d    log distance to the subject (-0.7 is half as far)
//   az   orbit angle in radians         h    height in metres
//   tx   sideways travel in metres      zoom log focal length
//   pan, tilt, roll  in radians
// Because they are offsets, strength is a multiply and mixing two moves is an add.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const within = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const expo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2);
const wobble = (t, seed) =>
  Math.sin(t * 9.1 + seed) * 0.5 + Math.sin(t * 17.3 + seed * 2.1) * 0.3 + Math.sin(t * 31.7 + seed * 3.7) * 0.2;

export const NEUTRAL = { dist: 5.2, height: 1.5, fov: 36, aim: 1.15 };

export const MOVES = [
  { id: 'push-in', name: 'Push in', group: 'Push and zoom', about: 'Slow travel toward the subject.',
    prompt: 'the camera slowly pushes in toward the subject on a dolly', at: (t) => ({ d: -0.85 * smooth(t) }) },
  { id: 'pull-out', name: 'Pull out', group: 'Push and zoom', about: 'Starts close and backs away to show the place.',
    prompt: 'the camera starts close on the subject and pulls straight back to reveal the surroundings',
    at: (t) => ({ d: -0.8 + 1.7 * smooth(t), h: 0.7 * smooth(t) }) },
  { id: 'crash-zoom', name: 'Crash zoom', group: 'Push and zoom', about: 'Holds, then snaps in on the lens.',
    prompt: 'the camera holds still, then crash zooms rapidly into the subject\'s face',
    at: (t) => { const k = expo(within(t, 0.3, 0.62)); return { zoom: 1.25 * k, tilt: 0.055 * k }; } },
  { id: 'dolly-zoom', name: 'Dolly zoom', group: 'Push and zoom', about: 'Subject stays the same size while the background stretches.',
    prompt: 'a dolly zoom: the camera moves in while the lens widens, the subject stays the same size and the background stretches away',
    at: (t) => { const d = 0.75 - 1.5 * smooth(t); return { d, zoom: d }; } },
  { id: 'orbit', name: 'Full orbit', group: 'Around', about: 'One complete circle around the subject.',
    prompt: 'the camera makes a full 360 degree orbit around the subject', at: (t) => ({ az: TAU * t }) },
  { id: 'arc-left', name: 'Arc left', group: 'Around', about: 'A quarter circle to camera left.',
    prompt: 'the camera arcs left around the subject in a smooth quarter circle',
    at: (t) => ({ az: 0.75 - 1.5 * smooth(t), d: -0.2 }) },
  { id: 'arc-right', name: 'Arc right', group: 'Around', about: 'A quarter circle to camera right.',
    prompt: 'the camera arcs right around the subject in a smooth quarter circle',
    at: (t) => ({ az: -0.75 + 1.5 * smooth(t), d: -0.2 }) },
  { id: 'frozen-time', name: 'Frozen time', group: 'Around', about: 'The world stops while the camera sweeps around.', freeze: true,
    prompt: 'time freezes completely while the camera sweeps around the motionless subject',
    at: (t) => ({ az: -1.1 + 3.4 * smooth(within(t, 0.12, 0.9)), d: -0.25, h: -0.25 }) },
  { id: 'spiral-up', name: 'Spiral up', group: 'Around', about: 'Circles the subject while climbing.',
    prompt: 'the camera spirals upward around the subject, climbing as it circles',
    at: (t) => ({ az: TAU * 0.8 * t, h: -1 + 5 * smooth(t), d: 0.25 * t }) },
  { id: 'crane-up', name: 'Crane up', group: 'Up and down', about: 'Rises from chest height to look down on the scene.',
    prompt: 'the camera cranes up high above the subject, looking down as it rises',
    at: (t) => ({ h: 5.2 * smooth(t), d: 0.2 * smooth(t) }) },
  { id: 'crane-down', name: 'Crane down', group: 'Up and down', about: 'Descends from a high angle to eye level.',
    prompt: 'the camera descends on a crane from a high angle down to eye level with the subject',
    at: (t) => ({ h: 5.2 * (1 - smooth(t)), d: 0.2 * (1 - smooth(t)) }) },
  { id: 'overhead', name: 'Overhead turn', group: 'Up and down', about: 'Straight down, slowly turning.',
    prompt: 'a top-down overhead shot that slowly rotates above the subject',
    at: (t) => ({ h: 6.5, d: -1.9, az: -0.6 + 1.7 * t }) },
  { id: 'ground-rise', name: 'Ground rise', group: 'Up and down', about: 'From the dirt up to the face.',
    prompt: 'the camera starts at ground level looking up at the subject and rises to eye level',
    at: (t) => ({ h: -1.3 * (1 - smooth(t)), d: -0.5 + 0.1 * t, tilt: 0.1 * (1 - smooth(t)) }) },
  { id: 'track-left', name: 'Track left', group: 'Sideways', about: 'Slides past the subject to camera left.',
    prompt: 'the camera tracks sideways to the left past the subject', at: (t) => ({ tx: 2.4 - 4.8 * smooth(t) }) },
  { id: 'track-right', name: 'Track right', group: 'Sideways', about: 'Slides past the subject to camera right.',
    prompt: 'the camera tracks sideways to the right past the subject', at: (t) => ({ tx: -2.4 + 4.8 * smooth(t) }) },
  { id: 'whip-pan', name: 'Whip pan', group: 'Sideways', about: 'Snaps from the horizon onto the subject.',
    prompt: 'the camera whip pans fast from empty space and lands on the subject',
    at: (t) => ({ pan: 1.25 * (1 - expo(within(t, 0.2, 0.6))), d: -0.3 }) },
  { id: 'drone-dive', name: 'Drone dive', group: 'Restless', about: 'Drops from the sky, banks and levels out at the subject.',
    prompt: 'an FPV drone shot that dives from high in the sky, banks hard and levels out in front of the subject',
    at: (t) => { const k = smooth(t); return { h: 13 * (1 - k) ** 1.6, d: 1.5 * (1 - k) - 0.35 * k, az: 1.5 * (1 - k), roll: 0.55 * Math.sin(Math.PI * k) }; } },
  { id: 'dutch-roll', name: 'Dutch roll', group: 'Restless', about: 'The horizon tips over as the camera creeps in.',
    prompt: 'the camera creeps in while rolling into a steep dutch angle',
    at: (t) => ({ roll: 0.5 * smooth(t), d: -0.45 * smooth(t) }) },
  { id: 'handheld', name: 'Handheld', group: 'Restless', about: 'An operator breathing behind the camera.',
    prompt: 'handheld camera with natural operator sway',
    at: (t) => ({ pan: 0.05 * wobble(t * 1.6, 1), tilt: 0.035 * wobble(t * 1.6, 4), roll: 0.03 * wobble(t, 7), tx: 0.12 * wobble(t, 2), h: 0.07 * wobble(t, 9), d: -0.25 }) },
  { id: 'static', name: 'Locked off', group: 'Restless', about: 'No move at all. The tripod earns its keep.',
    prompt: 'a locked-off static camera on a tripod', at: () => ({}) },
];

export const GROUPS = [...new Set(MOVES.map((m) => m.group))];
const byId = new Map(MOVES.map((m) => [m.id, m]));
export const getMove = (id) => byId.get(id) ?? MOVES[0];

const KEYS = ['d', 'az', 'h', 'tx', 'zoom', 'pan', 'tilt', 'roll'];

/** Total offsets at time t for { move, second, strength }. */
export function offsets({ move, second, strength = 1 }, t) {
  const a = getMove(move).at(clamp(t, 0, 1));
  const b = second ? getMove(second).at(clamp(t, 0, 1)) : {};
  return Object.fromEntries(KEYS.map((k) => [k, ((a[k] ?? 0) + (b[k] ?? 0)) * strength]));
}

/** World-space camera for a 3D set. The subject stands at the origin, facing +z. */
export function rig(shot, t) {
  const o = offsets(shot, t);
  const dist = clamp(NEUTRAL.dist * Math.exp(o.d), 0.8, 40);
  const sin = Math.sin(o.az), cos = Math.cos(o.az);
  const focal = Math.exp(o.zoom) / Math.tan((NEUTRAL.fov * Math.PI) / 360);
  return {
    pos: [sin * dist + cos * o.tx, Math.max(0.12, NEUTRAL.height + o.h), cos * dist - sin * o.tx],
    look: [cos * o.tx * 0.55, NEUTRAL.aim, -sin * o.tx * 0.55],
    fov: clamp((Math.atan(1 / focal) * 360) / Math.PI, 6, 105),
    pan: o.pan, tilt: o.tilt, roll: o.roll,
  };
}

/** The same move squeezed into what one flat photo can support. */
export function photoRig(shot, t) {
  const o = offsets(shot, t);
  const soft = (v, max) => max * Math.tanh(v / max);
  return {
    // Orbits become a side-to-side swing: a photo has no back.
    x: 0.3 * Math.sin(o.az) + soft(o.tx * 0.11, 0.26),
    y: soft(o.h * 0.09, 0.26),
    push: soft(-o.d, 0.8), zoom: soft(o.zoom, 1.3),
    pan: soft(o.pan * 0.2, 0.22), tilt: soft(o.tilt, 0.12), roll: o.roll,
  };
}

export const isFrozen = (shot) => Boolean(getMove(shot.move).freeze || (shot.second && getMove(shot.second).freeze));

/** Turns the scene description and the blocked move into one prompt. */
export function composePrompt(scene, shot, { still = false } = {}) {
  const base = scene.trim().replace(/[.\s]+$/, '');
  if (still) return base ? `${base}.` : '';
  const pace = shot.strength < 0.75 ? ', subtle and restrained' : shot.strength > 1.25 ? ', bold and exaggerated' : '';
  const extra = shot.second ? `, combined with this: ${getMove(shot.second).prompt}` : '';
  const camera = `Camera: ${getMove(shot.move).prompt}${extra}${pace}.`;
  return base ? `${base}. ${camera}` : camera;
}

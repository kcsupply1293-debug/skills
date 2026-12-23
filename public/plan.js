// Drawings of a camera path: the big floor plan, and the small oblique sketch on each move tile.
import { rig } from './moves.js';

const STEPS = 72;
const sample = (shot) => Array.from({ length: STEPS + 1 }, (_, i) => rig(shot, i / STEPS));
const line = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/** Heading on the floor, including pan. */
function heading(r) {
  const dx = r.look[0] - r.pos[0], dz = r.look[2] - r.pos[2];
  return Math.atan2(dx, dz) + r.pan;
}

let plan = null;

export function buildPlan(svg, shot) {
  const path = sample(shot);
  const xs = path.map((r) => r.pos[0]), zs = path.map((r) => r.pos[2]);
  const x0 = Math.min(-1.5, ...xs), x1 = Math.max(1.5, ...xs), z0 = Math.min(-1.5, ...zs), z1 = Math.max(1.5, ...zs);
  const scale = Math.min(230 / (x1 - x0), 232 / (z1 - z0), 38);
  const cx = 158 - ((x0 + x1) / 2) * scale, cy = 150 - ((z0 + z1) / 2) * scale;
  const to = ([x, , z]) => [cx + x * scale, cy + z * scale];
  const top = Math.max(3, ...path.map((r) => r.pos[1])) * 1.05;
  const up = (y) => 262 - (y / top) * 218;
  plan = { shot, to, up };

  // Floor grid: one square is a metre, or five when the move is large.
  const unit = scale < 14 ? 5 : 1;
  let grid = '';
  for (let k = -60; k <= 60; k += unit) {
    const gx = cx + k * scale, gy = cy + k * scale;
    if (gx > 6 && gx < 310) grid += `M${gx.toFixed(1)} 10V290`;
    if (gy > 10 && gy < 290) grid += `M6 ${gy.toFixed(1)}H310`;
  }
  const [sx, sy] = to([0, 0, 0]);
  const pts = path.map((r) => to(r.pos));
  svg.innerHTML = `
    <path d="${grid}" stroke="#fff" stroke-opacity=".16" fill="none"/>
    <path d="M${sx - 9} ${sy}h18M${sx} ${sy}v11" stroke="#fff" stroke-width="5" fill="none"/>
    <path d="${line(pts)}" stroke="#ffd84a" stroke-width="6" stroke-linejoin="round" fill="none"/>
    <path id="wedge" fill="#fff" fill-opacity=".24"/>
    <circle id="cam" r="8" fill="#fff"/>
    <path d="M334 44V262" stroke="#fff" stroke-opacity=".4" stroke-width="2"/>
    <path d="M334 ${up(Math.min(...path.map((r) => r.pos[1])))}V${up(Math.max(...path.map((r) => r.pos[1]))) - 0.1}" stroke="#ffd84a" stroke-width="6"/>
    <circle id="lift" cx="334" r="8" fill="#fff"/>
    <text id="metres" x="352" y="28" text-anchor="end" fill="#fff" font-size="14"></text>
    <text x="352" y="288" text-anchor="end" fill="#fff" font-size="14">Height</text>`;
  svg.setAttribute('aria-label', 'Floor plan seen from above: the subject, the camera path and the camera height');
}

export function movePlan(svg, t) {
  if (!plan) return;
  const r = rig(plan.shot, t), [x, y] = plan.to(r.pos), a = heading(r), half = Math.min(1.2, (r.fov * Math.PI) / 360) * 1.3;
  const ray = (k) => `${(x + Math.sin(k) * 62).toFixed(1)} ${(y + Math.cos(k) * 62).toFixed(1)}`;
  svg.querySelector('#wedge').setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}L${ray(a - half)}L${ray(a + half)}Z`);
  svg.querySelector('#cam').setAttribute('cx', x);
  svg.querySelector('#cam').setAttribute('cy', y);
  svg.querySelector('#lift').setAttribute('cy', plan.up(r.pos[1]));
  svg.querySelector('#metres').textContent = `${r.pos[1].toFixed(1)} m`;
}

/** Oblique sketch: the path in the air, its drop to the floor, and the subject. */
export function sketch(moveId) {
  const path = sample({ move: moveId, second: null, strength: 1 });
  const flat = ([x, y, z]) => [x + z * 0.42, z * 0.42 - y * 0.95];
  const pts = path.map((r) => flat(r.pos));
  const feet = flat([0, 0, 0]), crown = flat([0, 1.75, 0]);
  const last = path.at(-1), first = path[0];
  // Aim lines show lens and pan changes, which leave no trace on the path itself.
  const aim = (r) => [-1, 1].map((s) => {
    const a = heading(r) + (s * r.fov * Math.PI) / 360;
    return [flat(r.pos), flat([r.pos[0] + Math.sin(a) * 2.6, r.pos[1], r.pos[2] + Math.cos(a) * 2.6])];
  });
  const everything = [...pts, feet, crown, ...aim(last).flat(), ...aim(first).flat()];
  const xs = everything.map((p) => p[0]), ys = everything.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const k = Math.min(100 / w, 60 / h, 19), ox = 60 - (x0 + w / 2) * k, oy = 37 - (y0 + h / 2) * k;
  const fit = ([x, y]) => [ox + x * k, oy + y * k];
  const [ex, ey] = fit(pts.at(-1));
  return `<svg viewBox="0 0 120 74" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <path d="${aim(first).map((l) => line(l.map(fit))).join('')}" opacity=".3"/>
    <path d="${aim(last).map((l) => line(l.map(fit))).join('')}" opacity=".75"/>
    <path d="${line([fit(feet), fit(crown)])}" stroke-width="4"/>
    <path d="${line(pts.map(fit))}" stroke-width="2.5"/><circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4" fill="currentColor" stroke="none"/></svg>`;
}

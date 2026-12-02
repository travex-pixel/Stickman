import type { GraphicsContext } from "pixi.js";

/**
 * The Monarch update's shapes, each in its own local space (origin at the point it is placed on),
 * built once per size and colour (`sovereigns/shapes.ts`'s ShapeBank) and then only moved, scaled,
 * turned and faded. Every input is an argument; none captures anything.
 */

/** A small gilt crown (a held foe's mark, the Legion's sigil), `r` its half width (origin at its foot). */
export function crownGlyph(c: GraphicsContext, r: number, ink: number, gold: number): void {
  const pts = [-r, 0, -r, -r * 0.95, -r * 0.5, -r * 0.45, 0, -r * 1.25, r * 0.5, -r * 0.45, r, -r * 0.95, r, 0];
  c.poly(pts.map((v) => v * 1.18)).fill({ color: ink, alpha: 0.75 });
  c.poly(pts).fill({ color: gold, alpha: 1 });
  c.circle(0, -r * 1.25, r * 0.16).fill({ color: 0xfff3cf, alpha: 1 });
}

/**
 * The stagger's ring under a staggered boss: a gold ring broken in `gaps` places (its guard's
 * pieces), with ticks outward (origin at its centre, a ground ellipse).
 */
export function brokenRing(c: GraphicsContext, rx: number, ry: number, gaps: number, width: number, color: number): void {
  const seg = (Math.PI * 2) / gaps;
  for (let i = 0; i < gaps; i++) {
    const a0 = i * seg + seg * 0.1;
    const a1 = (i + 1) * seg - seg * 0.1;
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n;
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry;
      if (k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke({ width, color, alpha: 0.95 });
    const am = (a0 + a1) / 2;
    c.moveTo(Math.cos(am) * rx * 1.04, Math.sin(am) * ry * 1.04)
      .lineTo(Math.cos(am) * rx * 1.16, Math.sin(am) * ry * 1.16)
      .stroke({ width: width * 0.8, color, alpha: 0.85 });
  }
}

/** The time left on a ground ring: the arc of `steps` of `of` (origin at the centre), drawn from the top. */
export function timerArc(c: GraphicsContext, rx: number, ry: number, steps: number, of: number, width: number, color: number): void {
  if (steps <= 0) return;
  const a0 = -Math.PI / 2;
  const a1 = a0 + (Math.PI * 2 * steps) / of;
  const n = Math.max(2, Math.ceil(36 * (steps / of)));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.stroke({ width, color, alpha: 1 });
}

/** A soft glow disc in rings (origin at its centre): a body's light, a crown's halo. */
export function glow(c: GraphicsContext, r: number, color: number, alpha: number): void {
  c.circle(0, 0, r).fill({ color, alpha: alpha * 0.35 });
  c.circle(0, 0, r * 0.66).fill({ color, alpha: alpha * 0.5 });
  c.circle(0, 0, r * 0.36).fill({ color, alpha });
}

/** The storm's eye over the field (origin at its centre): a slate cloud disc and its gold-lit rim. */
export function stormEye(c: GraphicsContext, rx: number, ry: number, ink: number, rim: number, light: number): void {
  c.ellipse(0, 0, rx * 1.25, ry * 1.25).fill({ color: ink, alpha: 0.18 });
  c.ellipse(0, 0, rx, ry).fill({ color: ink, alpha: 0.45 });
  c.ellipse(0, 0, rx, ry).stroke({ width: 2.4, color: rim, alpha: 0.9 });
  c.ellipse(0, 0, rx * 0.34, ry * 0.34).fill({ color: light, alpha: 0.35 });
  c.ellipse(0, 0, rx * 0.18, ry * 0.18).fill({ color: light, alpha: 0.9 });
}

/** A lane of light across the field (origin at its left end, at the lane's middle line). */
export function lane(c: GraphicsContext, len: number, half: number, color: number, edge: number): void {
  c.rect(0, -half, len, half * 2).fill({ color, alpha: 0.18 });
  c.moveTo(0, -half).lineTo(len, -half).stroke({ width: 1.6, color: edge, alpha: 0.9 });
  c.moveTo(0, half).lineTo(len, half).stroke({ width: 1.6, color: edge, alpha: 0.9 });
}

/** The oath's shield round the warrior (origin at his feet): a dome of gold light, `h` tall. */
export function shieldDome(c: GraphicsContext, w: number, h: number, ink: number, gold: number, light: number): void {
  c.ellipse(0, -h * 0.5, w * 0.5 + 2, h * 0.5 + 2).stroke({ width: 4, color: ink, alpha: 0.5 });
  c.ellipse(0, -h * 0.5, w * 0.5, h * 0.5).fill({ color: gold, alpha: 0.16 });
  c.ellipse(0, -h * 0.5, w * 0.5, h * 0.5).stroke({ width: 2.4, color: gold, alpha: 0.95 });
  c.ellipse(-w * 0.12, -h * 0.72, w * 0.16, h * 0.12).fill({ color: light, alpha: 0.4 });
  // Its oath's sigil, a cross of light across the face.
  c.moveTo(0, -h * 0.86).lineTo(0, -h * 0.2).stroke({ width: 1.4, color: light, alpha: 0.6 });
  c.moveTo(-w * 0.22, -h * 0.62).lineTo(w * 0.22, -h * 0.62).stroke({ width: 1.4, color: light, alpha: 0.6 });
}

/** Cracks running over the shield's face (origin at his feet). */
export function shieldCracks(c: GraphicsContext, w: number, h: number, color: number): void {
  const cx = w * 0.08;
  const cy = -h * 0.55;
  const rays: [number, number][] = [[-0.42, -0.34], [0.38, -0.28], [-0.3, 0.32], [0.34, 0.3], [0.05, -0.46]];
  for (const [dx, dy] of rays) {
    c.moveTo(cx, cy).lineTo(cx + dx * w * 0.55, cy + dy * h * 0.5).lineTo(cx + dx * w, cy + dy * h).stroke({ width: 1.6, color, alpha: 0.95 });
  }
}

/** A singularity's core (origin at its centre): ink, a violet rim, a pale event horizon. */
export function singularity(c: GraphicsContext, rx: number, ry: number, ink: number, rim: number, light: number): void {
  c.ellipse(0, 0, rx * 1.5, ry * 1.5).fill({ color: rim, alpha: 0.12 });
  c.ellipse(0, 0, rx, ry).fill({ color: ink, alpha: 0.92 });
  c.ellipse(0, 0, rx, ry).stroke({ width: 2.2, color: rim, alpha: 0.95 });
  c.ellipse(0, 0, rx * 1.12, ry * 1.12).stroke({ width: 1, color: light, alpha: 0.6 });
}

/** A row of `n` pips along an arc (origin at its middle), `on` of them lit. */
export function pipArc(c: GraphicsContext, n: number, on: number, r: number, size: number, dim: number, lit: number): void {
  const span = Math.min(Math.PI * 0.9, n * 0.32);
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 + span / 2 - (span * i) / Math.max(1, n - 1);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * 0.36;
    const s = i < on ? size : size * 0.75;
    c.poly([x, y - s, x + s * 0.7, y, x, y + s, x - s * 0.7, y]).fill({ color: i < on ? lit : dim, alpha: i < on ? 1 : 0.55 });
  }
}

/** A mirror of the Hall (origin at its foot): clear glass in a thin gilt frame, an ink line under it. */
export function mirror(c: GraphicsContext, pw: number, ph: number, ink: number, glass: number, frame: number): void {
  c.roundRect(-pw / 2, -ph, pw, ph, pw * 0.45).stroke({ width: 3.2, color: ink, alpha: 0.45 });
  c.roundRect(-pw / 2, -ph, pw, ph, pw * 0.45).fill({ color: glass, alpha: 0.12 });
  c.roundRect(-pw / 2, -ph, pw, ph, pw * 0.45).stroke({ width: 1.4, color: frame, alpha: 0.95 });
  c.moveTo(-pw * 0.22, -ph * 0.72).lineTo(-pw * 0.02, -ph * 0.86).stroke({ width: 1.2, color: 0xffffff, alpha: 0.7 });
}

/** A line of light along +x, 100 long (origin at its start): scaled along x to any length, its width kept. */
export function slashLine(c: GraphicsContext, w: number, ink: number, light: number): void {
  c.moveTo(0, 0).lineTo(100, 0).stroke({ width: w * 2.2, color: ink, alpha: 0.4 });
  c.moveTo(0, 0).lineTo(100, 0).stroke({ width: w, color: light, alpha: 1 });
}

/** A cut's crescent of radius `r` (origin at its centre), opening up and to the right. */
export function cutArc(c: GraphicsContext, r: number, w: number, ink: number, light: number): void {
  c.arc(0, 0, r, -2.3, -0.5).stroke({ width: w * 2.2, color: ink, alpha: 0.4 });
  c.arc(0, 0, r, -2.3, -0.5).stroke({ width: w, color: light, alpha: 1 });
}

/** A small fork of lightning `r` long along +x (origin at its root), one of four shapes. */
export function forkGlyph(c: GraphicsContext, r: number, variant: number, ink: number, light: number): void {
  const j = [[0.22, -0.2, 0.12], [-0.18, 0.24, -0.1], [0.26, 0.1, -0.22], [-0.24, -0.16, 0.2]][variant % 4]!;
  const pts = [0, 0, r * 0.35, r * j[0]!, r * 0.62, r * j[1]!, r, r * j[2]!];
  for (const [w, col, a] of [[2.6, ink, 0.4], [1.2, light, 1]] as const) {
    c.moveTo(pts[0]!, pts[1]!);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!);
    c.stroke({ width: w, color: col, alpha: a, join: "bevel" });
  }
  // A short branch off the middle.
  c.moveTo(pts[2]!, pts[3]!).lineTo(r * 0.55, r * (j[0]! - 0.3)).stroke({ width: 1, color: light, alpha: 0.8 });
}

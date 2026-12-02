import type { Container, Graphics, GraphicsContext } from "pixi.js";
import type { RigSpec } from "./Rig";

/**
 * A crowned shadow's form (the Monarch Army): the same figure, a little taller, wearing a gold crown
 * and gilded regalia, richer at each crown.
 *
 *  - Crown 1: a gilt crown on the head (three points, a soft gold glow round them; over the Crownless
 *    King's own broken crown, a ring of light). Eyes and glow turn crown gold, the aura widens.
 *  - Crown 2: five points; gilt plates and a crescent of gold on each shoulder, a sigil on the chest
 *    in the shadow's colour, a gold belt.
 *  - Crown 3: seven points, five lights hanging over the crown, a mantle's gold collar.
 *
 * Every piece is a shared part (drawn once per kind, like the rig's own body) hung on the rig's
 * bones, so it moves with the pose and costs no geometry and no work per frame. Each part is one
 * more object to draw for every crowned figure on the field, so there are as few as can be: one at
 * crown 1 (the crown), two from crown 2 (the crown, the torso's gilt). All in the figure's own
 * blend: added light inside a figure would break its batch.
 */
export type CrownLevel = 1 | 2 | 3;

/** How much taller a crowned shadow stands, by crown (slightly: it must not hide the warrior). */
export const CROWN_SCALE: Record<CrownLevel, number> = { 1: 1.03, 2: 1.05, 3: 1.07 };

const GOLD = 0xffd77a;
const GOLD_DEEP = 0xb88a3a;
const LIGHT = 0xfff3cf;

export function crownLevel(crown: number | undefined): CrownLevel | 0 {
  const c = Math.floor(crown ?? 0);
  if (c < 1) return 0;
  return (c > 3 ? 3 : c) as CrownLevel;
}

/** A shadow's figure, crowned (unchanged when uncrowned). */
export function crownedSpec(spec: RigSpec, crown: number | undefined): RigSpec {
  const c = crownLevel(crown);
  if (c === 0) return spec;
  return {
    ...spec,
    crowned: c,
    height: Math.round(spec.height * CROWN_SCALE[c]),
    eye: LIGHT,
    glow: GOLD,
    aura: Math.max(spec.aura ?? 0, 22) + 2 * c,
  };
}

export interface CrownedAnchors {
  part(draw: (c: GraphicsContext) => void): Graphics;
  u: number;
  headR: number;
  torsoW: number;
  torsoH: number;
  lowerArm: number;
  torso: Container;
  head: Container;
  armL: { upper: Container; lower: Container };
  armR: { upper: Container; lower: Container };
  bulky: boolean;
  /** The figure already wears a crown (the Crownless King): its crown of light rings over it. */
  hasCrown: boolean;
  accent: number;
}

export class CrownedForm {

  constructor(
    readonly level: CrownLevel,
    private readonly a: CrownedAnchors,
  ) {
    const { u, headR, torsoW, torsoH } = a;
    const c = level;
    // The crown: gilt points on a band (3, 5, 7), or for a figure that wears its own, a ring of light over it.
    const crown = a.part((g) => {
      if (a.hasCrown) {
        const cy = -headR * 2.2;
        const n = 3 + 2 * (c - 1);
        g.ellipse(0, cy, headR * 0.95, headR * 0.28).stroke({ width: 1.3 * u, color: LIGHT, alpha: 0.95 });
        for (let i = 0; i < n; i++) {
          const t = (i / (n - 1)) * Math.PI;
          g.circle(Math.cos(t) * headR * 0.95, cy - Math.sin(t) * headR * 0.28, 0.9 * u).fill({ color: LIGHT, alpha: 1 });
        }
        return;
      }
      const cy = -headR * 0.78;
      const n = 3 + 2 * (c - 1);
      // Its light: a soft gold glow round the points, in the crown's own part (a part of its own
      // behind the head cost each crowned figure another object to draw).
      g.ellipse(0, cy - headR * 0.45, headR * (1.15 + 0.1 * c), headR * (0.75 + 0.08 * c)).fill({ color: GOLD, alpha: 0.12 });
      g.ellipse(0, cy - headR * 0.4, headR * (0.85 + 0.06 * c), headR * (0.5 + 0.05 * c)).fill({ color: LIGHT, alpha: 0.12 });
      const w = headR * (0.72 + 0.05 * c);
      const tall = headR * (0.62 + 0.12 * c);
      const pts: number[] = [-w, cy];
      for (let i = 0; i < n; i++) {
        const x0 = -w + ((2 * w) / n) * i;
        const x1 = x0 + (2 * w) / n;
        const mid = (x0 + x1) / 2;
        // The middle point is the tallest; the rest fall away toward the sides.
        const k = 1 - Math.abs(i - (n - 1) / 2) / Math.max(1, n / 2);
        pts.push(mid, cy - tall * (0.5 + 0.5 * k), x1, cy - tall * 0.2);
      }
      pts.push(w, cy);
      // A dark gilt edge so it reads on slate and on a pale floor alike, the lit gold inside it.
      g.poly(pts).stroke({ width: 1.6 * u, color: GOLD_DEEP, alpha: 1, join: "miter" });
      g.poly(pts).fill({ color: GOLD, alpha: 1 });
      g.rect(-w, cy - headR * 0.04, w * 2, headR * 0.2).fill({ color: GOLD_DEEP, alpha: 1 });
      g.circle(0, cy + headR * 0.06, 0.9 * u).fill({ color: LIGHT, alpha: 1 });
      if (c >= 2) {
        g.circle(-w * 0.55, cy + headR * 0.06, 0.7 * u).fill({ color: a.accent, alpha: 1 });
        g.circle(w * 0.55, cy + headR * 0.06, 0.7 * u).fill({ color: a.accent, alpha: 1 });
      }
      if (c >= 3) {
        // Five lights hanging over the crown.
        for (let i = 0; i < 5; i++) {
          const t = Math.PI * (0.1 + 0.2 * i);
          g.circle(Math.cos(t) * headR * 1.3, cy - tall - headR * 0.35 - Math.sin(t) * headR * 0.35, 0.9 * u).fill({ color: LIGHT, alpha: 1 });
        }
      }
    });
    a.head.addChild(crown);

    // From crown 2, gilt on the torso in one part: plates and a crescent of gold on each shoulder, a
    // sigil on the chest, a gold belt; at crown 3 a mantle's collar. (Crown 1 adds the crown alone:
    // each part is another object to draw for every crowned figure on the field.)
    if (c >= 2) {
      const sx = torsoW * (a.bulky ? 0.58 : 0.48);
      const sy = -torsoH * (a.bulky ? 0.92 : 0.96);
      const pr = torsoW * (a.bulky ? 0.26 : 0.27);
      const plates = a.part((g) => {
        for (const side of [-1, 1]) {
          g.ellipse(side * sx, sy, pr * 0.9, pr * 0.5).fill({ color: GOLD_DEEP, alpha: 0.95 });
          g.arc(side * sx, sy + pr * 0.2, pr * 0.72, Math.PI * 1.15, Math.PI * 1.85).stroke({ width: 1.5 * u, color: GOLD, alpha: 1 });
        }
        const cy2 = -torsoH * 0.62;
        const d = torsoW * 0.11;
        g.poly([0, cy2 - d * 1.4, d, cy2, 0, cy2 + d * 1.4, -d, cy2]).fill({ color: GOLD, alpha: 1 });
        g.circle(0, cy2, d * 0.4).fill({ color: a.accent, alpha: 1 });
        g.rect(-torsoW * 0.34, -torsoH * 0.18, torsoW * 0.68, 1.8 * u).fill({ color: GOLD, alpha: 1 });
        if (c >= 3) g.moveTo(-sx * 0.7, sy + pr * 0.25).lineTo(0, sy + pr * 0.95).lineTo(sx * 0.7, sy + pr * 0.25).stroke({ width: 1.5 * u, color: GOLD, alpha: 0.95 });
      });
      a.torso.addChild(plates);
    }
  }
}

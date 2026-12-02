import { Container, type Graphics, type GraphicsContext } from "pixi.js";
import type { RigSpec } from "./Rig";
import { NO_WHITE } from "./regalia";

/**
 * A crowned shadow's form (the Monarch Army): the same figure, a little taller, wearing a gold crown
 * of light and gilded regalia, richer at each crown.
 *
 *  - Crown 1: a gilt crown on the head (a ring of light over the Crownless King's own broken one),
 *    a soft gold halo behind it, a crescent of gold along each shoulder. Eyes and glow turn gold.
 *  - Crown 2: gilt plates on the shoulders, gold bands on the forearms, a sigil on the chest; the
 *    crown grows two points.
 *  - Crown 3: a mantle's gold collar and two motes of light circling the crown; seven points.
 *
 * Every piece is a shared part (drawn once per kind, like the rig's own body) hung on the rig's
 * bones, so it moves with the pose and costs no geometry per frame; only the halo's breath and the
 * motes' orbit change, on the transform and the alpha.
 */
export type CrownLevel = 1 | 2 | 3;

/** How much taller a crowned shadow stands, by crown (slightly: it must not hide the warrior). */
export const CROWN_SCALE: Record<CrownLevel, number> = { 1: 1.04, 2: 1.06, 3: 1.08 };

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
  private readonly halo: Graphics;
  private readonly motes: Graphics[] = [];
  private readonly moteHolder: Container | null = null;

  constructor(
    readonly level: CrownLevel,
    private readonly a: CrownedAnchors,
  ) {
    const { u, headR, torsoW, torsoH } = a;
    const c = level;
    // The halo behind the head (soft gold, breathing), never whitened by a blow. Drawn in normal
    // blend like the rest of the figure: added light inside a figure would break its batch.
    const haloHolder = new Container();
    haloHolder.label = NO_WHITE;
    this.halo = a.part((g) => {
      g.ellipse(0, 0, headR * (1.45 + 0.1 * c), headR * (1.2 + 0.08 * c)).fill({ color: GOLD, alpha: 0.16 });
      g.ellipse(0, 0, headR * (1.05 + 0.06 * c), headR * (0.9 + 0.05 * c)).fill({ color: LIGHT, alpha: 0.14 });
    });
    haloHolder.addChild(this.halo);
    haloHolder.position.set(0, -headR * 0.7);
    a.head.addChildAt(haloHolder, 0);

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
    });
    a.head.addChild(crown);

    // Gilt on the shoulders: a crescent of gold along each (plates from crown 2), the chest's sigil
    // from crown 2, a mantle's collar at crown 3.
    const sx = torsoW * (a.bulky ? 0.58 : 0.48);
    const sy = -torsoH * (a.bulky ? 0.92 : 0.96);
    const pr = torsoW * (a.bulky ? 0.26 : 0.27);
    const plates = a.part((g) => {
      for (const side of [-1, 1]) {
        if (c >= 2) g.ellipse(side * sx, sy, pr * 0.9, pr * 0.5).fill({ color: GOLD_DEEP, alpha: 0.95 });
        g.arc(side * sx, sy + pr * 0.2, pr * 0.72, Math.PI * 1.15, Math.PI * 1.85).stroke({ width: 1.5 * u, color: GOLD, alpha: 1 });
      }
      if (c >= 2) {
        const cy2 = -torsoH * 0.62;
        const d = torsoW * 0.11;
        g.poly([0, cy2 - d * 1.4, d, cy2, 0, cy2 + d * 1.4, -d, cy2]).fill({ color: GOLD, alpha: 1 });
        g.circle(0, cy2, d * 0.4).fill({ color: a.accent, alpha: 1 });
      }
      if (c >= 3) {
        g.moveTo(-sx * 0.7, sy + pr * 0.25).lineTo(0, sy + pr * 0.95).lineTo(sx * 0.7, sy + pr * 0.25).stroke({ width: 1.5 * u, color: GOLD, alpha: 0.95 });
      }
    });
    a.torso.addChild(plates);

    if (c >= 2) {
      // Gold bands on both forearms.
      const bw = (a.bulky ? 5 : 3.6) * u;
      const bracer = () =>
        a.part((g) => {
          g.rect(-bw, a.lowerArm * 0.42, bw * 2, a.lowerArm * 0.12).fill({ color: GOLD, alpha: 1 });
        });
      a.armL.lower.addChild(bracer());
      a.armR.lower.addChild(bracer());
    }

    if (c >= 3) {
      const holder = new Container();
      holder.label = NO_WHITE;
      for (let i = 0; i < 2; i++) {
        const m = a.part((g) => {
          g.circle(0, 0, 2 * u).fill({ color: GOLD, alpha: 0.35 });
          g.circle(0, 0, 0.9 * u).fill({ color: LIGHT, alpha: 1 });
        });
        holder.addChild(m);
        this.motes.push(m);
      }
      holder.position.set(0, -headR * 1.5);
      a.head.addChild(holder);
      this.moteHolder = holder;
    }
  }

  /** The halo breathes; the motes circle the crown. `dt` 0 holds them. */
  update(dt: number, clock: number): void {
    if (dt <= 0) return;
    this.halo.alpha = 0.75 + Math.sin(clock * 2.1) * 0.25;
    if (this.moteHolder) {
      const r = this.a.headR * 1.5;
      for (let i = 0; i < this.motes.length; i++) {
        const ang = clock * 1.7 + i * Math.PI;
        const m = this.motes[i]!;
        m.position.set(Math.cos(ang) * r, Math.sin(ang) * r * 0.3);
        m.alpha = Math.sin(ang) > 0 ? 1 : 0.5;
      }
    }
  }
}

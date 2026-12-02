import { Container, type Graphics, type GraphicsContext } from "pixi.js";
import type { RigSpec } from "./Rig";
import { NO_WHITE } from "./regalia";
import { darken } from "../colors";

/**
 * A crowned shadow's form (the Monarch Army): the same figure, a little taller, wearing a gold crown
 * of light and gilded regalia, richer at each crown.
 *
 *  - Crown 1: a gilt crown on the head (a ring of light over the Crownless King's own broken one),
 *    a soft gold halo behind it, gilded pauldrons. Eyes and glow turn crown gold.
 *  - Crown 2: gold bracers and a gold sigil on the chest; the crown grows two points.
 *  - Crown 3: a gold mantle at the collar and two motes of light circling the crown; seven points.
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
    // The halo behind the head (soft gold, breathing), never whitened by a blow.
    const haloHolder = new Container();
    haloHolder.label = NO_WHITE;
    this.halo = a.part((g) => {
      g.ellipse(0, 0, headR * (1.9 + 0.15 * c), headR * (1.5 + 0.1 * c)).fill({ color: GOLD, alpha: 0.13 });
      g.ellipse(0, 0, headR * (1.35 + 0.1 * c), headR * (1.1 + 0.08 * c)).fill({ color: LIGHT, alpha: 0.12 });
    });
    this.halo.blendMode = "add";
    haloHolder.addChild(this.halo);
    haloHolder.position.set(0, -headR * 0.6);
    a.head.addChildAt(haloHolder, 0);

    // The crown: gilt points on a band (3, 5, 7), or for a figure that wears its own, a ring of light over it.
    const crown = a.part((g) => {
      const cy = -headR * (a.hasCrown ? 2.25 : 0.82);
      if (a.hasCrown) {
        g.ellipse(0, cy, headR * 1.15, headR * 0.34).stroke({ width: 1.5 * u, color: LIGHT, alpha: 0.95 });
        for (let i = 0; i < 3 + 2 * (c - 1); i++) {
          const n = 3 + 2 * (c - 1);
          const t = (i / (n - 1)) * Math.PI;
          g.circle(Math.cos(t) * headR * 1.15, cy - Math.sin(t) * headR * 0.34, 1.1 * u).fill({ color: LIGHT, alpha: 1 });
        }
        return;
      }
      const n = 3 + 2 * (c - 1);
      const w = headR * (1.0 + 0.08 * c);
      const tall = headR * (0.95 + 0.18 * c);
      const pts: number[] = [-w, cy];
      for (let i = 0; i < n; i++) {
        const x0 = -w + ((2 * w) / n) * i;
        const x1 = x0 + (2 * w) / n;
        const mid = (x0 + x1) / 2;
        // The middle point is the tallest; the rest fall away toward the sides.
        const k = 1 - Math.abs(i - (n - 1) / 2) / Math.max(1, n / 2);
        pts.push(mid, cy - tall * (0.55 + 0.45 * k), x1, cy - tall * 0.22);
      }
      pts.push(w, cy);
      g.poly(pts).fill({ color: GOLD_DEEP, alpha: 1 });
      // Its lit face, a little inside the dark gilt (reads on slate and on a pale floor alike).
      g.poly(pts.map((v, j) => (j % 2 === 0 ? v * 0.9 : cy + (v - cy) * 0.88))).fill({ color: GOLD, alpha: 1 });
      g.rect(-w, cy - headR * 0.06, w * 2, headR * 0.3).fill({ color: GOLD_DEEP, alpha: 1 });
      // Gems of light at the points' feet.
      g.circle(0, cy + headR * 0.08, 1.1 * u).fill({ color: LIGHT, alpha: 1 });
      if (c >= 2) {
        g.circle(-w * 0.55, cy + headR * 0.08, 0.9 * u).fill({ color: a.accent, alpha: 1 });
        g.circle(w * 0.55, cy + headR * 0.08, 0.9 * u).fill({ color: a.accent, alpha: 1 });
      }
    });
    a.head.addChild(crown);

    // Gilded pauldrons on both shoulders.
    const sx = torsoW * (a.bulky ? 0.6 : 0.5);
    const sy = -torsoH * (a.bulky ? 0.92 : 0.95);
    const pr = torsoW * (a.bulky ? 0.3 : 0.32);
    const plates = a.part((g) => {
      for (const side of [-1, 1]) {
        g.ellipse(side * sx, sy, pr * 1.08, pr * 0.72).fill({ color: darken(GOLD_DEEP, 0.2), alpha: 1 });
        g.ellipse(side * sx, sy - pr * 0.08, pr * 0.92, pr * 0.56).fill({ color: GOLD, alpha: 1 });
        g.ellipse(side * sx, sy - pr * 0.22, pr * 0.5, pr * 0.22).fill({ color: LIGHT, alpha: 0.85 });
      }
      if (c >= 2) {
        // A sigil on the chest: a gold diamond with the shadow's accent at its heart.
        const cy2 = -torsoH * 0.6;
        const d = torsoW * 0.16;
        g.poly([0, cy2 - d * 1.4, d, cy2, 0, cy2 + d * 1.4, -d, cy2]).fill({ color: GOLD, alpha: 1 });
        g.circle(0, cy2, d * 0.42).fill({ color: a.accent, alpha: 1 });
      }
      if (c >= 3) {
        // The mantle: a gold collar across the shoulders.
        g.poly([-sx * 1.05, sy + pr * 0.2, sx * 1.05, sy + pr * 0.2, sx * 0.55, sy + pr * 1.15, 0, sy + pr * 1.6, -sx * 0.55, sy + pr * 1.15]).fill({ color: GOLD_DEEP, alpha: 0.95 });
        g.poly([-sx * 0.9, sy + pr * 0.3, sx * 0.9, sy + pr * 0.3, sx * 0.45, sy + pr * 1.0, 0, sy + pr * 1.35, -sx * 0.45, sy + pr * 1.0]).fill({ color: GOLD, alpha: 0.95 });
      }
    });
    a.torso.addChild(plates);

    if (c >= 2) {
      // Gold bracers on both forearms.
      const bw = (a.bulky ? 6 : 4.2) * u;
      const bracer = () =>
        a.part((g) => {
          g.roundRect(-bw, a.lowerArm * 0.35, bw * 2, a.lowerArm * 0.34, bw * 0.4).fill({ color: GOLD_DEEP, alpha: 1 });
          g.rect(-bw * 0.8, a.lowerArm * 0.42, bw * 1.6, a.lowerArm * 0.08).fill({ color: LIGHT, alpha: 0.9 });
        });
      a.armL.lower.addChild(bracer());
      a.armR.lower.addChild(bracer());
    }

    if (c >= 3) {
      const holder = new Container();
      holder.label = NO_WHITE;
      for (let i = 0; i < 2; i++) {
        const m = a.part((g) => {
          g.circle(0, 0, 2.6 * u).fill({ color: GOLD, alpha: 0.35 });
          g.circle(0, 0, 1.2 * u).fill({ color: LIGHT, alpha: 1 });
        });
        m.blendMode = "add";
        holder.addChild(m);
        this.motes.push(m);
      }
      holder.position.set(0, -headR * 1.6);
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

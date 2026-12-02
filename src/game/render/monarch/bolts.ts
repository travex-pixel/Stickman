import { Container, Graphics } from "pixi.js";
import { BOLT_SHAPES, SHAPE_COUNT, boltLevel, tracePath, type BoltOptions } from "../apex/lightning";

/**
 * The Monarch update's lightning (a sky bolt, a volley of the storm eye, a guard breaking): forked
 * bolts from the Apex lightning's shape bank, traced once when each strikes. Unlike the Apex pool,
 * a bolt's graphics never leave the display list or change visibility: a dead bolt is emptied and
 * transparent. Showing or hiding a child makes Pixi rebuild the camera group's whole instruction
 * set, which a pool of bolts striking several times a second did every few frames.
 */
interface MonBolt {
  live: boolean;
  shape: number;
  restrike: number;
  restruck: boolean;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  width: number;
  color: number;
  spread: number;
  mirror: boolean;
  branches: boolean;
  life: number;
  total: number;
  delay: number;
  g: Graphics;
}

export const MON_BOLTS = 16;

export class MonBolts {
  readonly container = new Container();
  private readonly bolts: MonBolt[] = [];
  live = 0;
  /** Bolts traced (each strike and re-strike), for tests and diagnostics. */
  traced = 0;

  constructor() {
    for (let i = 0; i < MON_BOLTS; i++) {
      const g = new Graphics();
      g.alpha = 0;
      this.container.addChild(g);
      this.bolts.push({ live: false, shape: 0, restrike: -1, restruck: false, ax: 0, ay: 0, bx: 0, by: 0, width: 1, color: 0xffffff, spread: 1, mirror: false, branches: true, life: 0, total: 1, delay: 0, g });
    }
  }

  spawn(ax: number, ay: number, bx: number, by: number, o: BoltOptions): void {
    let b = this.bolts.find((c) => !c.live);
    if (!b) {
      b = this.bolts[0]!;
      for (const c of this.bolts) if (c.life < b.life) b = c;
    }
    b.live = true;
    b.shape = Math.floor(Math.random() * SHAPE_COUNT);
    b.restrike = o.restrike ? (b.shape + 1 + Math.floor(Math.random() * (SHAPE_COUNT - 1))) % SHAPE_COUNT : -1;
    b.restruck = false;
    b.ax = ax;
    b.ay = ay;
    b.bx = bx;
    b.by = by;
    b.width = o.width;
    b.color = o.color;
    b.spread = o.spread ?? 1;
    b.mirror = Math.random() < 0.5;
    b.branches = o.branches ?? true;
    b.life = b.total = o.life;
    b.delay = o.delay ?? 0;
    this.build(b, b.shape);
    b.g.alpha = 0;
    this.live = Math.max(this.live, 1);
  }

  private build(b: MonBolt, shapeIndex: number): void {
    const g = b.g;
    g.clear();
    this.traced += 1;
    const shape = BOLT_SHAPES[shapeIndex]!;
    const passes = b.branches ? 1 + shape.branches.length : 1;
    const fine = b.width < 2.4;
    const join = fine ? "bevel" : "round";
    const cap = fine ? "butt" : "round";
    for (let p = 0; p < passes; p++) {
      const pts = p === 0 ? shape.main : shape.branches[p - 1]!;
      const w = p === 0 ? b.width : b.width * 0.55;
      const a = p === 0 ? 1 : 0.75;
      tracePath(g, pts, b.ax, b.ay, b.bx, b.by, b.spread, b.mirror);
      g.stroke({ width: w * 2.6, color: 0x0b0a12, alpha: 0.42 * a, cap, join });
      if (!fine) {
        tracePath(g, pts, b.ax, b.ay, b.bx, b.by, b.spread, b.mirror);
        g.stroke({ width: w * 4.2, color: b.color, alpha: 0.22 * a, cap, join });
      }
      tracePath(g, pts, b.ax, b.ay, b.bx, b.by, b.spread, b.mirror);
      g.stroke({ width: w * 1.7, color: b.color, alpha: 0.75 * a, cap, join });
      tracePath(g, pts, b.ax, b.ay, b.bx, b.by, b.spread, b.mirror);
      g.stroke({ width: Math.max(0.8, w * 0.55), color: 0xffffff, alpha: a, cap, join });
    }
  }

  private kill(b: MonBolt): void {
    b.live = false;
    b.g.alpha = 0;
    b.g.clear();
  }

  update(dt: number): number {
    let live = 0;
    for (const b of this.bolts) {
      if (!b.live) continue;
      if (b.delay > 0) {
        b.delay -= dt;
        live++;
        continue;
      }
      b.life -= dt;
      if (b.life <= 0) {
        this.kill(b);
        continue;
      }
      live++;
      const age = b.total - b.life;
      if (b.restrike >= 0 && !b.restruck && age / b.total >= 0.38) {
        b.restruck = true;
        this.build(b, b.restrike);
      }
      b.g.alpha = boltLevel(age, b.total, b.restrike >= 0);
    }
    this.live = live;
    return live;
  }

  clear(): void {
    for (const b of this.bolts) if (b.live) this.kill(b);
    this.live = 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.bolts.length = 0;
  }
}

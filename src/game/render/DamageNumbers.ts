import { BitmapText, Container } from "pixi.js";
import { easeOutCubic } from "./anim/ease";
import type { DamageNumbersMode } from "../data/monarch";
import { FIT_SMALL, MAX_FIGURES, MAX_FIGURES_SMALL, MAX_WORDS, ImportanceRef, admits, canMerge, clampInto, fmtDamage, importance, rank, type FigureKind, type ViewBox } from "./clarity";

/** The static numeral cut (Instrument Sans, width 78, weight 700), shipped under public/fonts. */
export const NUMERAL_FAMILY = "Ascend Numerals";
const NUMERAL_URL = "/fonts/ascend-numerals.woff2";

/**
 * normal / crit / taken / heal: damage figures in the numeral face. word: a short call-out in the
 * numeral face ("Perfect", "BREAK ×3"). label: words in the interface face (ability names, Blocked).
 */
export type NumberStyle = "normal" | "crit" | "taken" | "heal" | "label" | "word";

/** Screen sizes in px (before the camera's zoom, which the pool cancels out). */
const SIZE: Record<NumberStyle, number> = { normal: 30, crit: 44, taken: 26, heal: 26, label: 17, word: 30 };
/** Glyphs are rasterised once at this size and scaled per style. */
const BASE = 44;
const LABEL_BASE = 24;
/** Every glyph the pool can show, rasterised at mount so no atlas work lands mid-fight. */
const NUMERAL_CHARS = "0123456789.,+-×xKMBTQ ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const LABEL_CHARS = NUMERAL_CHARS + "'’:!?()";
/** Pop on spawn: 1.25 to 1 over 80ms. */
const POP_FROM = 1.25;
const POP_TIME = 0.08;
/** The running total: serif numerals rasterised at this size, shown at TALLY_SIZE screen px. */
const TALLY_BASE = 56;
const TALLY_SIZE = 40;
const TALLY_CHARS = "0123456789.KMBTQaiSxpOcNoDe";
/** Seconds the closed total holds before it fades. */
const TALLY_HOLD = 0.9;
/** Numbers that land together within this long stack upward instead of overlapping. */
const STACK_WINDOW = 0.22;

interface Num {
  holder: Container;
  text: BitmapText;
  label: BitmapText;
  suffix: BitmapText;
  /** The echo mark ("×2", "×3") after the figure, in its own colour. */
  mark: BitmapText;
  /** Bumped on every reuse, so a handle to a recycled slot is refused. */
  gen: number;
  /** Seconds left of the small re-pop when an echo adds to the figure. */
  bump: number;
  life: number;
  total: number;
  age: number;
  vx: number;
  vy: number;
  gravity: number;
  active: boolean;
  size: number;
  style: NumberStyle;
  /** Unscaled width and height, from the cached glyph advances. */
  w: number;
  h: number;
  /** Side it drifts toward (away from the attacker), and whether it must keep clear of the avoid box. */
  dir: number;
  avoid: boolean;
  /** A figure of the signature skill in focus: never quieted by it. */
  own: boolean;
  /** What it is, for the Settings choice (a mode change hides those it no longer admits). */
  kind: FigureKind;
  /** The body it is about (-1: none), its merge class, and whether small blows may fold into it. */
  target: number;
  group: string;
  mergeable: boolean;
  /** Its running value, and seconds since a blow was last added. */
  sum: number;
  since: number;
  /** Scale by importance (against the recent figures), and its standing for the cap. */
  weight: number;
  imp: number;
}

/** What the renderer knows of a damage figure beyond its text (for merging, sizing and the mode). */
export interface FigureInfo {
  /** The body struck (merging folds small blows on one body). */
  target?: number;
  /** The value (sizing by importance, and the merged total). */
  amount?: number;
  /** Its class for the Settings choice; by default a crit or a signature's figure is major. */
  kind?: FigureKind;
}

interface Recent {
  t: number;
  x: number;
  y: number;
  n: number;
}

let numeralFamily = "";

/**
 * Pooled floating numbers. Damage is set beside the target on the side away from the attacker:
 * it pops (1.25 to 1 in 80ms), then drifts up and out. Numbers that land together stack, and none
 * may sit over the warrior (the renderer hands in the warrior's box each frame). Words use the
 * numeral face for call-outs and the interface face for labels. They live in the camera layer, so
 * they stick to the fight, but cancel the zoom to keep their designed screen size.
 *
 * Widths come from glyph advances measured once at mount, so spawning never asks Pixi to lay out
 * text; the glyph atlases are filled at mount for the same reason.
 */
export class DamageNumbers {
  readonly container = new Container();
  private pool: Num[] = [];
  private zoom = 1;
  private now = 0;
  private readonly recent: Recent[] = [];
  private readonly numAdv = new Map<string, number>();
  private readonly labelAdv = new Map<string, number>();
  /** Share of opacity taken from other figures while a signature skill holds the focus (0 to 1). */
  private quiet = 0;
  /** Which figures show (Settings): all, the big ones, or none. */
  private shown: DamageNumbersMode = "all";
  /** The recent run of figures, per group, that sizes a new one by importance. */
  private readonly refDealt = new ImportanceRef();
  private readonly refTaken = new ImportanceRef();
  private readonly refHeal = new ImportanceRef();
  /** The view (base px), the bottom inset (screen px): every figure is kept inside it. */
  private readonly view: ViewBox = { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
  private insetBottom = 0;
  /** The foot of the interface's top cluster (screen px; 0: only the status bar's margin). */
  private insetTop = 0;
  private readonly clampPt = { x: 0, y: 0 };
  /** Figures shown outside this pool (the prismatic ones), counted against the cap. */
  extraLive = 0;
  /** Diagnostics: blows folded into a live figure, figures not shown (mode or cap), figures cut short by the cap. */
  readonly counters = { merged: 0, refused: 0, evicted: 0 };
  private numH = BASE;
  private labelH = LABEL_BASE;
  /** The warrior's box in base px; numbers are kept out of it. */
  private readonly avoidBox = { minX: 0, minY: 0, maxX: 0, maxY: 0, on: false };
  /**
   * One running total in the serif numeral face (the Ascendant Fury's damage): it counts up toward
   * its value, pops on each addition, pops large when closed, then fades.
   */
  private readonly tallyHolder = new Container();
  private tallyText!: BitmapText;
  private readonly tallyState = { on: false, value: 0, shown: -1, age: 1, closed: false, fade: 0, color: 0xe9c97a };

  /**
   * Load the numeral face before any BitmapText is built (glyphs rasterise on first use). Falls
   * back to the interface family at weight 700 if the file cannot load.
   */
  static async loadFont(): Promise<void> {
    if (typeof document === "undefined") return;
    try {
      if (!numeralFamily && typeof FontFace !== "undefined") {
        const face = new FontFace(NUMERAL_FAMILY, `url(${NUMERAL_URL}) format("woff2")`, { weight: "700", style: "normal", display: "block" });
        const loaded = await Promise.race([face.load(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
        if (loaded) {
          document.fonts.add(loaded);
          numeralFamily = NUMERAL_FAMILY;
        }
      }
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
    } catch {
      /* fonts API unavailable or the file failed: fall back below */
    }
  }

  constructor(size = 32) {
    const ui = uiFamily();
    const num = numeralFamily ? `"${numeralFamily}", ${ui}` : ui;
    const shadow = { color: 0x000000, alpha: 0.55, blur: 0, distance: 2, angle: Math.PI / 2 };
    const numStyle = { fontFamily: num, fontSize: BASE, fontWeight: "700" as const, fill: 0xffffff, dropShadow: shadow };
    const labelStyle = { fontFamily: ui, fontSize: LABEL_BASE, fontWeight: "600" as const, fill: 0xffffff, dropShadow: shadow };
    for (let i = 0; i < size; i++) {
      const holder = new Container();
      const text = new BitmapText({ text: "0", style: numStyle });
      text.anchor.set(0.5);
      const suffix = new BitmapText({ text: "CRIT", style: numStyle });
      suffix.anchor.set(0, 0.5);
      suffix.visible = false;
      const label = new BitmapText({ text: "", style: labelStyle });
      label.anchor.set(0.5);
      label.visible = false;
      const mark = new BitmapText({ text: "×2", style: numStyle });
      mark.anchor.set(0, 0.5);
      mark.visible = false;
      holder.addChild(text, suffix, mark, label);
      holder.visible = false;
      this.container.addChild(holder);
      this.pool.push({ holder, text, label, suffix, mark, gen: 0, bump: 0, life: 0, total: 1, age: 0, vx: 0, vy: 0, gravity: 0, active: false, size: 1, style: "normal", w: 0, h: 0, dir: 1, avoid: false, own: false, kind: "minor", target: -1, group: "", mergeable: false, sum: 0, since: 0, weight: 1, imp: 0 });
    }
    this.prewarm(numStyle, labelStyle);
    const serif = serifFamily();
    const tallyStyle = { fontFamily: serif, fontSize: TALLY_BASE, fontWeight: "400" as const, fill: 0xffffff, dropShadow: { ...shadow, alpha: 0.7, distance: 3 } };
    this.tallyText = new BitmapText({ text: TALLY_CHARS, style: tallyStyle });
    // Reading the size lays it out, which rasterises the glyphs now rather than mid-fight.
    void this.tallyText.width;
    this.tallyText.anchor.set(0.5);
    this.tallyText.text = "0";
    this.tallyHolder.addChild(this.tallyText);
    this.tallyHolder.visible = false;
    this.container.addChild(this.tallyHolder);
  }

  /** Which figures show (Settings). Figures on screen that the new choice leaves out go at once. */
  setMode(mode: DamageNumbersMode): void {
    if (mode === this.shown) return;
    this.shown = mode;
    for (const n of this.pool) {
      if (n.active && !admits(mode, n.kind)) {
        n.active = false;
        n.holder.visible = false;
      }
    }
    if (!admits(mode, "tally")) this.tallyReset();
  }

  get mode(): DamageNumbersMode {
    return this.shown;
  }

  /** Add to the running total (opening it when closed), popping it. */
  tallyAdd(amount: number, color: number): void {
    if (!admits(this.shown, "tally")) return;
    const t = this.tallyState;
    if (!t.on || t.closed) {
      t.on = true;
      t.closed = false;
      t.value = 0;
      t.shown = 0;
      t.fade = 0;
    }
    t.value += amount;
    t.color = color;
    t.age = 0;
    this.tallyHolder.visible = true;
  }

  /** Close the total: it lands on its value with a large pop, holds, then fades. */
  tallyClose(): void {
    const t = this.tallyState;
    if (!t.on || t.closed) return;
    t.closed = true;
    t.shown = t.value;
    t.age = 0;
    t.fade = 0;
  }

  /** Base-px position of the total (the renderer keeps it at the top middle of the view). */
  placeTally(x: number, y: number): void {
    this.tallyHolder.position.set(x, y);
  }

  /** Drop the total at once (the flurry was cut short: a new world, a detach). */
  tallyReset(): void {
    this.tallyState.on = false;
    this.tallyState.closed = false;
    this.tallyHolder.visible = false;
  }

  get tallyOn(): boolean {
    return this.tallyState.on;
  }

  private updateTally(dt: number): void {
    const t = this.tallyState;
    if (!t.on) return;
    t.age += dt;
    // Count up toward the value rather than jump to it.
    if (t.shown < t.value) t.shown = Math.min(t.value, t.shown + Math.max(1, (t.value - t.shown) * Math.min(1, dt * 18)));
    const text = fmtDamage(t.shown);
    if (this.tallyText.text !== text) this.tallyText.text = text;
    const popFrom = t.closed ? 1.6 : 1.18;
    const popTime = t.closed ? 0.22 : POP_TIME;
    const pop = t.age < popTime ? popFrom - (popFrom - 1) * easeOutCubic(t.age / popTime) : 1;
    const size = (t.closed ? TALLY_SIZE * 1.2 : TALLY_SIZE) / TALLY_BASE;
    this.tallyHolder.scale.set((size * pop * this.fit) / this.zoom);
    this.tallyText.tint = t.closed && t.age < 0.06 ? 0xffffff : t.color;
    if (t.closed) {
      // Hold, then fade over 0.4s.
      if (t.age > TALLY_HOLD) t.fade = Math.min(1, (t.age - TALLY_HOLD) / 0.4);
      this.tallyHolder.alpha = 1 - easeOutCubic(t.fade);
      if (t.fade >= 1) {
        t.on = false;
        this.tallyHolder.visible = false;
      }
    } else this.tallyHolder.alpha = 1;
  }

  /** Fill both glyph atlases and measure every glyph once (mount time, never mid-fight). */
  private prewarm(numStyle: object, labelStyle: object): void {
    const probe = new BitmapText({ text: NUMERAL_CHARS, style: numStyle });
    const lprobe = new BitmapText({ text: LABEL_CHARS, style: labelStyle });
    try {
      // Reading the size lays the text out, which rasterises the glyphs into the atlas.
      void probe.width;
      void lprobe.width;
      for (const ch of NUMERAL_CHARS) {
        probe.text = ch;
        this.numAdv.set(ch, probe.width);
      }
      probe.text = "0";
      this.numH = probe.height || BASE;
      for (const ch of LABEL_CHARS) {
        lprobe.text = ch;
        this.labelAdv.set(ch, lprobe.width);
      }
      lprobe.text = "A";
      this.labelH = lprobe.height || LABEL_BASE;
    } finally {
      probe.destroy();
      lprobe.destroy();
    }
  }

  private measure(s: string, label: boolean): number {
    const adv = label ? this.labelAdv : this.numAdv;
    const fallback = label ? LABEL_BASE * 0.55 : BASE * 0.6;
    let w = 0;
    for (let i = 0; i < s.length; i++) w += adv.get(s[i]!) ?? fallback;
    return w;
  }

  /**
   * The visible view (base px) and the screen px a sheet covers at its foot: every figure is kept
   * inside it with a margin (clarity.ts, `clampInto`), whatever pushed it (its drift, the stack, the
   * warrior's box). Without a vertical span only the sides are kept.
   */
  setBounds(minX: number, maxX: number, minY = -Infinity, maxY = Infinity, insetBottom = 0, insetTop = 0): void {
    this.insetTop = insetTop;
    const v = this.view;
    v.minX = minX;
    v.maxX = maxX;
    v.minY = minY;
    v.maxY = maxY;
    this.insetBottom = insetBottom;
  }

  /** The camera zoom, cancelled so numbers keep their screen size. */
  setZoom(z: number): void {
    this.zoom = z > 0 ? z : 1;
  }

  /** Share of their designed size the figures show at (a narrow phone shows them smaller, and fewer). */
  private fit = 1;
  setFit(k: number): void {
    this.fit = k > 0 ? k : 1;
  }

  private get cap(): number {
    return this.fit < FIT_SMALL ? MAX_FIGURES_SMALL : MAX_FIGURES;
  }

  /** The warrior's drawn box (base px). Numbers never sit over it. */
  setAvoid(minX: number, minY: number, maxX: number, maxY: number): void {
    const a = this.avoidBox;
    a.minX = minX;
    a.minY = minY;
    a.maxX = maxX;
    a.maxY = maxY;
    a.on = maxX > minX;
  }

  /**
   * A damage figure beside a target. (x, y) is the target's chest, `halfW` half its drawn width,
   * `dir` the side away from the attacker (+1 right, -1 left). `avoid` keeps it off the warrior.
   * `life` (real seconds) shortens it, for a quick run of blows like the Ascendant Fury's. `own`
   * marks a signature skill's figure, which the skill's focus never quiets.
   */
  hit(x: number, y: number, halfW: number, dir: number, value: string, color: number, style: NumberStyle, avoid = true, life?: number, own = false, info?: FigureInfo): number {
    const amount = info?.amount ?? 0;
    const kind: FigureKind = info?.kind ?? (own || style === "crit" ? "major" : "minor");
    if (!admits(this.shown, kind)) {
      this.counters.refused += 1;
      return -1;
    }
    const target = info?.target ?? -1;
    const group = style === "taken" ? "taken" : style === "crit" ? "crit" : own ? "own" : "plain";
    const ref = style === "taken" ? this.refTaken : this.refDealt;
    const weight = ref.scale(amount);
    if (amount > 0) ref.note(amount, this.now);
    // A small blow on a body whose figure is still fresh folds into it: one running total.
    const mergeable = amount > 0 && target >= 0 && !own && life === undefined && (style === "normal" || style === "taken");
    if (mergeable) {
      const m = this.mergeInto(target, group, amount);
      if (m >= 0) return m;
    }
    const imp = importance(weight, style === "crit", own, style === "taken");
    const n = this.admit(imp, false);
    if (!n) return -1;
    this.fill(n, value, color, style);
    n.kind = kind;
    n.target = target;
    n.group = group;
    n.mergeable = mergeable;
    n.sum = amount;
    n.since = 0;
    n.weight = weight;
    n.imp = imp;
    n.size *= weight;
    n.own = own;
    if (life !== undefined) {
      n.total = life;
      n.life = life;
    }
    const d = dir >= 0 ? 1 : -1;
    const scale = (n.size * this.fit) / this.zoom;
    const half = (n.w * scale) / 2;
    const px = x + d * (halfW + half + 4 / this.zoom);
    const py = this.stack(px, y - n.h * scale * 0.2, half, n.h * scale * 0.82);
    n.dir = d;
    n.avoid = avoid;
    n.vx = d * (style === "crit" ? 34 : 26);
    n.vy = style === "crit" ? -58 : style === "taken" ? -40 : -50;
    n.gravity = 30;
    this.place(n, px, py);
    return n.gen * 64 + this.pool.indexOf(n);
  }

  /**
   * Add to a figure still on screen (a swing's echo blows fold into its one number): the value
   * changes, a small "×2" or "×3" rides after it in `markColor`, and it re-pops slightly. Returns
   * false when the figure has gone or its slot was reused, so the caller shows a new one.
   */
  amend(handle: number, value: string, mark: string, markColor: number): boolean {
    if (handle < 0) return false;
    const n = this.pool[handle % 64];
    if (!n || !n.active || n.gen !== Math.floor(handle / 64) || n.style === "label") return false;
    n.text.text = value;
    n.mergeable = false;
    n.mark.text = mark;
    n.mark.tint = markColor;
    n.mark.visible = mark.length > 0;
    this.layout(n);
    n.life = Math.max(n.life, n.total * 0.7);
    n.bump = 0.07;
    this.applyScale(n);
    return true;
  }

  /**
   * Stack: a figure landing beside another one just placed there sits a line above it. Returns the
   * figure's y and remembers it (the prismatic figures stack with these through it too).
   */
  stack(px: number, py: number, half: number, line: number): number {
    let k = 0;
    for (const r of this.recent) {
      if (this.now - r.t > STACK_WINDOW) continue;
      if (Math.abs(r.x - px) < half * 2 + 6 && Math.abs(r.y - py) < line * (r.n + 1)) k = Math.max(k, r.n + 1);
    }
    const y = py - k * line;
    this.remember(px, y, k);
    return y;
  }

  /** Take a figure off screen at once (it is being replaced by a prismatic one). */
  drop(handle: number): void {
    if (handle < 0) return;
    const n = this.pool[handle % 64];
    if (!n || !n.active || n.gen !== Math.floor(handle / 64)) return;
    n.active = false;
    n.holder.visible = false;
  }

  /**
   * A signature skill's key beat holds the focus: damage figures from other sources lose `k` of
   * their opacity (0 to 1) until it is set back to 0. The skill's own figures, blows the warrior
   * takes (a threat), heals and words are never quieted.
   */
  setQuiet(k: number): void {
    this.quiet = k < 0 ? 0 : k > 1 ? 1 : k;
  }

  /** Figures started since the counter was last read (for the readability measurement). */
  spawned = 0;

  /**
   * A free-floating figure or word at (x, y), rising (heals, labels, call-outs). `kind` places it
   * for the Settings choice: by default words are kept everywhere and figures are minor.
   */
  spawn(x: number, y: number, value: string, color: number, style: NumberStyle = "normal", kind?: FigureKind): void {
    const word = style === "label" || style === "word";
    const k: FigureKind = kind ?? (word ? "word" : style === "heal" ? "heal" : "minor");
    if (!admits(this.shown, k)) {
      this.counters.refused += 1;
      return;
    }
    const n = this.admit(word ? 2 : 1, word);
    if (!n) return;
    this.fill(n, value, color, style);
    n.kind = k;
    n.target = -1;
    n.group = "";
    n.mergeable = false;
    n.sum = 0;
    n.weight = 1;
    n.imp = word ? 2 : 1;
    n.own = false;
    n.dir = 0;
    n.avoid = style !== "taken";
    n.vx = 0;
    n.vy = style === "word" ? -36 : style === "label" ? -40 : -60;
    n.gravity = style === "word" ? 0 : 40;
    this.place(n, x, y);
    if (word) this.unstack(n);
  }

  /**
   * A heal on a body: a rising "+figure" that folds the body's heals within the merge window into
   * one total. `major` (a real share of its health) keeps it in the "big" choice.
   */
  heal(target: number, amount: number, x: number, y: number, major: boolean): void {
    const kind: FigureKind = major ? "heal_major" : "heal";
    if (!admits(this.shown, kind)) {
      this.counters.refused += 1;
      return;
    }
    const weight = this.refHeal.scale(amount);
    this.refHeal.note(amount, this.now);
    for (const n of this.pool) {
      if (!n.active || n.style !== "heal" || !canMerge(n, target, "heal")) continue;
      n.sum += amount;
      this.retext(n, `+${fmtDamage(n.sum)}`, this.refHeal.scale(n.sum));
      this.counters.merged += 1;
      return;
    }
    const n = this.admit(importance(weight, false, false, false), false);
    if (!n) return;
    this.fill(n, `+${fmtDamage(amount)}`, 0x5ecaa8, "heal");
    n.kind = kind;
    n.target = target;
    n.group = "heal";
    n.mergeable = target >= 0;
    n.sum = amount;
    n.since = 0;
    n.weight = weight;
    n.imp = importance(weight, false, false, false);
    n.size *= weight;
    n.own = false;
    n.dir = 0;
    n.avoid = true;
    n.vx = 0;
    n.vy = -60;
    n.gravity = 40;
    this.place(n, x, y);
  }

  /** Fold a small blow into a fresh figure on the same body; its handle, or -1 when there is none. */
  private mergeInto(target: number, group: string, amount: number): number {
    for (let i = 0; i < this.pool.length; i++) {
      const n = this.pool[i]!;
      if (!n.active || !canMerge(n, target, group)) continue;
      n.sum += amount;
      const ref = group === "taken" ? this.refTaken : this.refDealt;
      this.retext(n, fmtDamage(n.sum), ref.scale(n.sum));
      this.counters.merged += 1;
      return n.gen * 64 + i;
    }
    return -1;
  }

  /** A merged figure's new total: its text, its size by importance, a small re-pop, a longer life. */
  private retext(n: Num, value: string, weight: number): void {
    if (n.style === "label") return;
    n.text.text = value;
    this.layout(n);
    if (weight > n.weight) {
      n.size *= weight / n.weight;
      n.weight = weight;
    }
    n.since = 0;
    n.life = Math.max(n.life, n.total * 0.75);
    n.bump = 0.07;
    this.applyScale(n);
  }

  /**
   * Room for a figure shown outside the pool (a prismatic one, always shown): past the cap, the
   * pool's figure of lowest standing gives way.
   */
  makeRoom(): void {
    let live = this.extraLive;
    let low: Num | null = null;
    let lowRank = Infinity;
    for (const n of this.pool) {
      if (!n.active || n.style === "label" || n.style === "word") continue;
      live += 1;
      const r = rank(n.imp, n.age, n.total);
      if (r < lowRank) {
        lowRank = r;
        low = n;
      }
    }
    if (live >= this.cap && low) {
      low.active = false;
      low.holder.visible = false;
      this.counters.evicted += 1;
    }
    this.extraLive += 1;
  }

  /**
   * A slot for a new figure (or word) of importance `imp`, within the on-screen cap: past it, the
   * live one of lowest standing gives way, unless the new one stands lower still (then none).
   */
  private admit(imp: number, word: boolean): Num | null {
    let live = word ? 0 : this.extraLive;
    let low: Num | null = null;
    let lowRank = Infinity;
    for (const n of this.pool) {
      if (!n.active) continue;
      const isWord = n.style === "label" || n.style === "word";
      if (isWord !== word) continue;
      live += 1;
      const r = rank(n.imp, n.age, n.total);
      if (r < lowRank) {
        lowRank = r;
        low = n;
      }
    }
    if (live >= (word ? MAX_WORDS : this.cap) && low) {
      if (imp < lowRank) {
        this.counters.refused += 1;
        return null;
      }
      low.active = false;
      low.holder.visible = false;
      this.counters.evicted += 1;
    }
    return this.take();
  }

  /**
   * Names said in the same breath (the abilities of shadows standing together, ultimates cast with
   * the Fury) stack one above another instead of printing over each other.
   */
  private unstack(n: Num): void {
    const s = n.holder.scale.x;
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (const o of this.pool) {
        if (o === n || !o.active || (o.style !== "label" && o.style !== "word") || o.age > 0.8) continue;
        const os = o.holder.scale.x;
        const gapY = (o.h * os + n.h * s) / 2;
        if (Math.abs(o.holder.x - n.holder.x) < (o.w * os + n.w * s) / 2 && Math.abs(o.holder.y - n.holder.y) < gapY) {
          n.holder.y = o.holder.y - gapY - 2;
          moved = true;
        }
      }
      if (!moved) return;
    }
  }

  private take(): Num | null {
    let slot: Num | null = null;
    for (const n of this.pool) {
      if (!n.active) {
        slot = n;
        break;
      }
    }
    if (!slot) {
      // Recycle the one nearest its end.
      for (const n of this.pool) if (!slot || n.life < slot.life) slot = n;
    }
    return slot;
  }

  private fill(slot: Num, value: string, color: number, style: NumberStyle): void {
    const isLabel = style === "label";
    slot.gen = (slot.gen + 1) & 0xffff;
    slot.bump = 0;
    slot.style = style;
    slot.text.visible = !isLabel;
    slot.label.visible = isLabel;
    slot.suffix.visible = style === "crit" && isFigure(value);
    slot.mark.visible = false;
    slot.mark.text = "";
    if (style !== "label" && style !== "word") this.spawned += 1;
    slot.since = 0;
    if (isLabel) {
      slot.label.text = value;
      slot.label.tint = color;
      slot.size = SIZE.label / LABEL_BASE;
      slot.w = this.measure(value, true);
      slot.h = this.labelH;
    } else {
      slot.text.text = value;
      slot.text.tint = color;
      slot.size = SIZE[style] / BASE;
      slot.h = this.numH;
      slot.suffix.tint = color;
      this.layout(slot);
    }
    slot.total = style === "crit" ? 0.95 : style === "word" ? 1.0 : isLabel ? 1.0 : 0.72;
    slot.life = slot.total;
    slot.age = 0;
  }

  /** Lay out a figure, its small "CRIT" and its echo mark, centred on the holder. */
  private layout(slot: Num): void {
    const w = this.measure(slot.text.text, false);
    let total = w;
    const sw = slot.suffix.visible ? this.measure("CRIT", false) * 0.5 : 0;
    const mw = slot.mark.visible ? this.measure(slot.mark.text, false) * 0.55 : 0;
    if (sw > 0) total += sw + 3;
    if (mw > 0) total += mw + 4;
    const left = -total / 2;
    slot.text.x = left + w / 2;
    let x = left + w + 3;
    if (sw > 0) {
      // A small "CRIT" at half size after the number.
      slot.suffix.scale.set(0.5);
      slot.suffix.x = x;
      slot.suffix.y = 4;
      x += sw + 4;
    }
    if (mw > 0) {
      slot.mark.scale.set(0.55);
      slot.mark.x = sw > 0 ? x : left + w + 4;
      slot.mark.y = sw > 0 ? 4 : 3;
    }
    slot.w = total;
  }

  private place(n: Num, x: number, y: number): void {
    n.holder.position.set(x, y);
    n.holder.alpha = 1;
    n.active = true;
    n.holder.visible = true;
    this.applyScale(n);
    this.keepClear(n);
    this.keepInView(n);
  }

  /** Inside the view with a margin, at its current scale (the last word: never off screen). */
  private keepInView(n: Num): void {
    if (!(this.view.maxX > this.view.minX)) return;
    const s = n.holder.scale.x;
    const p = clampInto(n.holder.x, n.holder.y, (n.w * s) / 2, (n.h * s) / 2, this.view, this.zoom, this.insetBottom, this.clampPt, this.insetTop);
    n.holder.position.set(p.x, p.y);
  }

  private remember(x: number, y: number, k: number): void {
    if (this.recent.length < 12) {
      this.recent.push({ t: this.now, x, y, n: k });
      return;
    }
    let oldest = this.recent[0]!;
    for (const r of this.recent) if (r.t < oldest.t) oldest = r;
    oldest.t = this.now;
    oldest.x = x;
    oldest.y = y;
    oldest.n = k;
  }

  private applyScale(n: Num): void {
    const pop = n.age < POP_TIME ? POP_FROM - (POP_FROM - 1) * easeOutCubic(n.age / POP_TIME) : 1;
    const bump = n.bump > 0 ? 1 + 0.16 * (n.bump / 0.07) : 1;
    n.holder.scale.set((n.size * pop * bump * this.fit) / this.zoom);
  }

  /** Push a number out of the warrior's box along its drift side (or upward when it has none). */
  private keepClear(n: Num): void {
    const a = this.avoidBox;
    if (!n.avoid || !a.on) return;
    const s = n.holder.scale.x;
    const hw = (n.w * s) / 2 + 3;
    const hh = (n.h * s) / 2;
    const x = n.holder.x;
    const y = n.holder.y;
    if (x + hw < a.minX || x - hw > a.maxX || y + hh < a.minY || y - hh > a.maxY) return;
    if (n.dir > 0) n.holder.x = a.maxX + hw;
    else if (n.dir < 0) n.holder.x = a.minX - hw;
    else n.holder.y = a.minY - hh;
  }

  update(dt: number): void {
    this.now += dt;
    this.updateTally(dt);
    for (const n of this.pool) {
      if (!n.active) continue;
      n.life -= dt;
      n.age += dt;
      n.since += dt;
      if (n.bump > 0) n.bump = Math.max(0, n.bump - dt);
      if (n.life <= 0) {
        n.active = false;
        n.holder.visible = false;
        continue;
      }
      const k = 1 - n.life / n.total;
      // The pop holds the number in place; then it drifts up and out.
      if (n.age > POP_TIME) {
        n.vy += n.gravity * dt;
        n.holder.x += (n.vx * dt) / this.zoom;
        n.holder.y += (n.vy * dt) / this.zoom;
      }
      this.applyScale(n);
      // Off the warrior first, then inside the view: the view wins.
      this.keepClear(n);
      this.keepInView(n);
      const fade = k > 0.6 ? 1 - easeOutCubic((k - 0.6) / 0.4) : 1;
      n.holder.alpha = this.quiet > 0 && !n.own && (n.style === "normal" || n.style === "crit") ? fade * (1 - this.quiet) : fade;
    }
    this.separate();
  }

  /** Live figures this frame (reused), and the figures shown elsewhere they keep clear of. */
  private readonly sepList: Num[] = [];
  private readonly obstacles: { x: number; y: number; hw: number; hh: number }[] = [];
  private obstacleCount = 0;

  /**
   * Figures shown outside the pool this frame (the prismatic ones, base px: centre and half size).
   * The pool's figures keep clear of them.
   */
  setObstacles(boxes: readonly { x: number; y: number; hw: number; hh: number }[], count: number): void {
    for (let i = 0; i < count; i++) {
      const b = boxes[i]!;
      const o = (this.obstacles[i] ??= { x: 0, y: 0, hw: 0, hh: 0 });
      o.x = b.x;
      o.y = b.y;
      o.hw = b.hw;
      o.hh = b.hh;
    }
    this.obstacleCount = count;
  }

  /** Banners shown over the field this frame (a title card, a moment's name; base px: centre and half size). */
  private readonly banners: { x: number; y: number; hw: number; hh: number }[] = [];
  private bannerCount = 0;

  /**
   * The rects of the banners on screen this frame (base px). Figures and words keep out of them,
   * to the nearer side, so a banner always reads.
   */
  setBanners(boxes: readonly { x: number; y: number; hw: number; hh: number }[], count: number): void {
    for (let i = 0; i < count; i++) {
      const b = boxes[i]!;
      const o = (this.banners[i] ??= { x: 0, y: 0, hw: 0, hh: 0 });
      o.x = b.x;
      o.y = b.y;
      o.hw = b.hw;
      o.hh = b.hh;
    }
    this.bannerCount = count;
  }

  /**
   * No figure or word over another, nor over a banner: kept inside the view, several pressed toward
   * one edge would pile up. Words (they say what happened: STAGGERED, an ultimate's name) keep their
   * place before figures, and the older before the newer; one that overlaps a banner moves to its
   * nearer side, one that overlaps a figure, a word or a prismatic one moves just below it (above
   * when the view's foot stops it), and is kept in view again.
   */
  private separate(): void {
    const list = this.sepList;
    list.length = 0;
    for (const n of this.pool) if (n.active) list.push(n);
    const fixed = this.bannerCount + this.obstacleCount;
    if (list.length === 0 || list.length + fixed < 2) return;
    list.sort(bySeparationOrder);
    const gap = 2 / this.zoom;
    for (let i = 0; i < list.length; i++) {
      const n = list[i]!;
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        for (let j = 0; j < fixed + i; j++) {
          let ox: number, oy: number, ohw: number, ohh: number;
          const banner = j < this.bannerCount;
          if (banner) {
            const o = this.banners[j]!;
            ox = o.x;
            oy = o.y;
            ohw = o.hw;
            ohh = o.hh;
          } else if (j < fixed) {
            const o = this.obstacles[j - this.bannerCount]!;
            ox = o.x;
            oy = o.y;
            ohw = o.hw;
            ohh = o.hh;
          } else {
            const o = list[j - fixed]!;
            const os = o.holder.scale.x;
            ox = o.holder.x;
            oy = o.holder.y;
            ohw = (o.w * os) / 2;
            ohh = (o.h * os) / 2;
          }
          const s = n.holder.scale.x;
          const hw = (n.w * s) / 2;
          const hh = (n.h * s) / 2;
          if (Math.abs(n.holder.x - ox) >= hw + ohw || Math.abs(n.holder.y - oy) >= hh + ohh) continue;
          const below = oy + ohh + hh + gap;
          const above = oy - ohh - hh - gap;
          // A banner: out to its nearer side (the other when the view stops it there).
          const first = banner && n.holder.y < oy ? above : below;
          const second = first === below ? above : below;
          n.holder.y = first;
          this.keepInView(n);
          if (Math.abs(n.holder.y - first) > 0.5) {
            n.holder.y = second;
            this.keepInView(n);
          }
          moved = true;
        }
        if (!moved) break;
      }
    }
  }

  clear(): void {
    this.tallyState.on = false;
    this.tallyHolder.visible = false;
    for (const n of this.pool) {
      n.active = false;
      n.holder.visible = false;
    }
    this.recent.length = 0;
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.pool = [];
  }
}

/** The CSS font family the damage figures use (the numeral face once loaded, else the interface sans). */
/** Words before figures, then the older before the newer: who keeps their place when two meet. */
function bySeparationOrder(a: Num, b: Num): number {
  const wa = a.style === "word" || a.style === "label" ? 1 : 0;
  const wb = b.style === "word" || b.style === "label" ? 1 : 0;
  return wa !== wb ? wb - wa : b.age - a.age;
}

export function numeralFont(): string {
  const ui = uiFamily();
  return numeralFamily ? `"${numeralFamily}", ${ui}` : ui;
}

function isFigure(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || c === 46 || c === 44 || c === 75 || c === 77 || c === 66)) return false;
  }
  return s.length > 0;
}

/** The display serif (the big numbers of the interface), resolved like the sans below. */
function serifFamily(): string {
  if (typeof document === "undefined") return "Georgia, serif";
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-instrument-serif").trim();
  return v ? `${v}, Georgia, serif` : "Georgia, serif";
}

/** The interface sans, resolved from the CSS variables next/font sets, with safe fallbacks. */
function uiFamily(): string {
  if (typeof document === "undefined") return "system-ui, sans-serif";
  const css = getComputedStyle(document.documentElement);
  const names = ["--font-instrument-sans", "--font-manrope", "--font-marcellus"];
  for (const n of names) {
    const v = css.getPropertyValue(n).trim();
    if (v) return `${v}, system-ui, sans-serif`;
  }
  return "system-ui, sans-serif";
}

/** A damage figure's text: at most four significant characters (clarity.ts, `fmtDamage`). */
export const fmtNum = fmtDamage;

import { Container, Text, type TextStyleOptions } from "pixi.js";
import type { GameEvent } from "../../engine/events";
import type { Combatant } from "../../entities/types";
import type { Vec2 } from "../../engine/math";
import { CROWN, CROWN_RULE, HORIZON, SUNFIRE, THUNDER, type AwakenablePath, type CrownAbilityId, type ReckoningTier } from "../../data/monarch";
import { isSovereign, type SovereignId } from "../../data/sovereigns";
import type { BodyMod, SigBody, SigHost } from "../signatures/host";
import type { SigKit } from "../signatures/kit";
import type { RigSpec } from "../rigs/Rig";
import { crownedSpec, crownLevel } from "../rigs/crowned";
import { Piece, PiecePool, ShapeBank, q, type ShapeDraw } from "../sovereigns/shapes";
import { arms, ellipseLine } from "../sovereigns/marks";
import { brokenRing, crownGlyph, cutArc, forkGlyph, glow, lane, mirror, pipArc, slashLine, shieldCracks, shieldDome, singularity, stormEye, timerArc } from "./marks";
import { MonBolts } from "./bolts";
import { shard, softCircle, spark } from "../textures";
import { easeInCubic, easeOutBack, easeOutCubic } from "../anim/ease";
import { lighten, mix } from "../colors";
import { ABILITY_ACCENT, ARMY_INK, ARMY_SLATE, CROWN_GOLD, CROWN_LIGHT, LEGION_NAMED, MONARCH_TIERS, PATH_LOOK, ROMAN, STAGGER_LOOK, type MonarchTier } from "./look";

/**
 * The Monarch update on the field, staged from the simulation's events and the state it exposes:
 * the Reckonings (their title, the stagger a player learns to chase), the crowned shadows' forms
 * and abilities, the Legion Strike, and the awakened paths' colour and rules. Visual only: it reads
 * the world through a read-only view and never writes to it.
 *
 * Readability rules (DESIGN.md, "How the Monarch update looks and sounds"):
 *  - What the army does for the warrior is slate and gold with the shadow's accent, never a threat's
 *    crimson. The awakened paths' colours (cyan-white, gold-orange, violet) are none of them red.
 *  - Full-screen light goes through the flash budget (the Legion Strike, a stagger, the oath's save,
 *    the field kneeling); frequent moments (a mirror blow, a volley, a path's proc) never flash.
 *  - The quality tiers cut counts (`MONARCH_TIERS`) and particles; reduced effects keeps every shape
 *    and drops the flashes, shakes, stops, camera moves and leaning bodies.
 *  - Shapes are built once and moved (`sovereigns/shapes.ts`): a piece's geometry changes only when
 *    its quantized parameters do.
 */

type CrownCastEvent = Extract<GameEvent, { type: "crown_cast" }>;
type ProcEvent = Extract<GameEvent, { type: "path_proc" }>;
type LegionEvent = Extract<GameEvent, { type: "legion_strike" }>;
type StaggerEvent = Extract<GameEvent, { type: "boss_stagger" }>;

/** What the director may read of the world (World satisfies it). Every field is read-only. */
export interface MonarchView {
  readonly time: number;
  readonly staggerUntil: number;
  readonly crowns: { readonly hallUntil: number; readonly hallOwner: number; readonly coronationUntil: number } | null;
  readonly awaken: {
    readonly charge: number;
    readonly stacks: ReadonlyMap<number, number>;
    readonly holes: readonly { readonly pos: Readonly<Vec2>; readonly until: number }[];
    readonly a: { readonly path: AwakenablePath; readonly rank: number; readonly paired: boolean };
  } | null;
  readonly reckoning: { readonly sovereign: SovereignId; readonly tier: ReckoningTier } | null;
}

export interface MonarchLayers {
  /** On the ground, under the figures. */
  readonly ground: Container;
  /** Above the figures. */
  readonly fx: Container;
  /** Screen space, over the field (the title cards). */
  readonly screen: Container;
}

export interface MonarchHost {
  readonly sig: SigHost;
  kit(): SigKit;
  mod(id: number): BodyMod;
  entity(id: number): Readonly<Combatant> | undefined;
  /** The world as the director may see it (null between fights). */
  view(): MonarchView | null;
  readonly layers: MonarchLayers;
  /** The screen's size (base px). */
  screen(): { w: number; h: number };
  /** A word over the field. */
  label(text: string, x: number, y: number, color: number): void;
}

interface Cast {
  ability: CrownAbilityId;
  id: number;
  step: "warn" | "strike" | "end";
  /** World seconds since the cast began, and since this step began. */
  age: number;
  t: number;
  warn: number;
  pos: Vec2;
  radius: number;
  targets: number[];
  /** Seconds its outro runs after the end. */
  outro: number;
  seed: number;
  /** Its one-off beat has played (the oath's shield shattering). */
  fired: boolean;
}

/** A short-lived mark of a frequent moment (a mirror's slash, a blow's fork or crescent). */
interface Flick {
  p: Piece | null;
  life: number;
  total: number;
  alpha: number;
  grow: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rot: number;
}

/** Frequent marks live at once (the oldest is reused). */
export const FLICKS = 14;

interface Hold {
  id: number;
  left: number;
}

interface Legion {
  ids: number[];
  crowned: Set<number>;
  target: number;
  pos: Vec2;
  t: number;
  /** Where each shadow's image stands round the target (base px), and the side it cuts from. */
  spots: { id: number; x: number; y: number; facing: 1 | -1; gold: boolean; image: boolean }[];
  cut: boolean;
}

interface Stagger {
  id: number;
  sov: SovereignId;
  t: number;
  dur: number;
  /** Which way it reels (away from the warrior). */
  dir: 1 | -1;
  closed: number;
}

interface Hole {
  key: number;
  pos: Vec2;
  until: number;
  age: number;
  seen: number;
}

interface Proc {
  rule: ProcEvent["rule"];
  path: AwakenablePath;
  pos: Vec2;
  t: number;
  life: number;
  radius: number;
  paired: boolean;
}

/** The Legion Strike's beats (world seconds): the blink, the cut, the outro. */
export const LEGION_BLINK = 0.1;
export const LEGION_LIFE = 0.7;
/** How long the title cards stay (real seconds). */
export const TITLE_LIFE = 2.8;
const LEGION_TITLE_LIFE = 1.5;

const SLOT = {
  stagger: 0,
  hall: 20,
  eye: 50,
  coronation: 60,
  king: 120,
  vigil: 130,
  pips: 140,
  stacks: 150,
  holes: 200,
  army: 260,
} as const;

export class MonarchDirector {
  private readonly bank = new ShapeBank();
  private readonly pool = new PiecePool();
  private readonly pieces = new Map<number, Piece>();
  private readonly bolts = new MonBolts();
  /** Its layers: normal shapes, then added light, on the ground and over the figures (one batch each). */
  private readonly groundN = new Container();
  private readonly groundA = new Container();
  private readonly fxN = new Container();
  private readonly fxA = new Container();
  private stamp = 0;
  private now = 0;
  private readonly b: SigBody = { x: 0, y: 0, chestY: 0, height: 0, scale: 1, wx: 0, wy: 0, facing: 1, boss: false, ally: false, player: false, rig: null };
  private readonly b2: SigBody = { x: 0, y: 0, chestY: 0, height: 0, scale: 1, wx: 0, wy: 0, facing: 1, boss: false, ally: false, player: false, rig: null };
  private readonly casts: Cast[] = [];
  private readonly holds: Hold[] = [];
  private readonly legions: Legion[] = [];
  private readonly procs: Proc[] = [];
  private stagger: Stagger | null = null;
  private readonly holes: Hole[] = [];
  /** Specs the bodies are drawn with (the Legion's images wear the same). */
  private readonly specs = new Map<number, RigSpec>();
  /** My share of each body's offset, alpha and stretch last frame (taken back each frame). */
  private readonly myMods = new Map<number, { dx: number; dy: number; alpha: number; stretch: number }>();
  private readonly modPool: { dx: number; dy: number; alpha: number; stretch: number }[] = [];
  /** A Reckoning was announced and its title waits for the boss to rise. */
  private pendingTitle: { sov: SovereignId; tier: ReckoningTier; wait: number } | null = null;
  private title: Container | null = null;
  private titleTexts: Text[] = [];
  private titleT = -1;
  private legionTitle: Text | null = null;
  private legionBand: Piece | null = null;
  private legionTitleT = -1;
  private shakeAt = -10;
  private blowAt = -10;
  private blowSeq = 0;
  private imageAt = -10;
  private readonly named = new Set<string>();
  private static legionNamed = 0;
  /** The awakened path's blade colour for this fight (-1: none). */
  private bladeTint = -1;
  /** Diagnostics: what was staged. */
  readonly counters = { staggers: 0, titles: 0, crowns: 0, mirrorBlows: 0, volleys: 0, kneels: 0, decrees: 0, vigils: 0, legions: 0, legionImages: 0, procs: 0, paired: 0, blows: 0, flashes: 0 };

  constructor(private readonly host: MonarchHost) {
    host.layers.ground.addChild(this.groundN, this.groundA);
    host.layers.fx.addChild(this.fxN, this.bolts.container, this.fxA);
  }

  private get kit(): SigKit {
    return this.host.kit();
  }

  private get reduced(): boolean {
    return this.kit.profile.reduced;
  }

  private get tier(): MonarchTier {
    return MONARCH_TIERS[this.kit.profile.quality];
  }

  /** Anything of it on screen (the frame governor counts it with the signature effects). */
  get busy(): boolean {
    return this.casts.length > 0 || this.legions.length > 0 || this.procs.length > 0 || this.stagger !== null || this.holes.length > 0 || this.bolts.live > 0;
  }

  /** Diagnostics: shapes built for the fight, and pieces showing them. */
  get shapes(): { built: number; kept: number; pieces: number } {
    return { built: this.bankBuilt, kept: this.bank.size, pieces: this.pool.lent };
  }

  private get bankBuilt(): number {
    return this.bank.built;
  }

  // ------------------------------------------------------------------ the renderer asks

  /**
   * The figure a body is drawn as: a crowned shadow wears its crowned form; the warrior with an
   * awakened path takes its colour on his blade and eyes.
   */
  dress(e: Readonly<Combatant>, spec: RigSpec): RigSpec {
    let out = spec;
    if (e.kind === "summon" && e.summon && !e.summon.temporary) out = crownedSpec(spec, e.summon.crown);
    else if (e.kind === "player") {
      const a = this.host.view()?.awaken?.a;
      if (a && a.rank >= 1) {
        const L = PATH_LOOK[a.path];
        out = { ...spec, accent: L.main, eye: L.hot, glow: L.main };
      }
    }
    this.specs.set(e.id, out);
    return out;
  }

  /**
   * Whether a body is one of the Legion Strike's, while its figure stands by the target (its blink
   * in to its blink back). Like a signature skill's show, those bodies are left whole: the
   * battlefield clarity rules neither fade them nor draw them behind the warrior.
   */
  involved(id: number): boolean {
    const back = LEGION_LIFE * 0.62;
    for (const L of this.legions) if (L.t < back && L.ids.includes(id)) return true;
    return false;
  }

  /**
   * The screen rects (screen px: centre and half size) of its banners showing this frame: the
   * Reckoning's title card and the Legion Strike's name on its ribbon. Damage figures keep out of
   * them (the renderer hands them to the figures), so a banner always reads. Returns the count.
   */
  banners(out: { x: number; y: number; hw: number; hh: number }[]): number {
    let n = 0;
    const t = this.title;
    if (t && t.visible && t.alpha > 0.15) {
      const b = (out[n++] ??= { x: 0, y: 0, hw: 0, hh: 0 });
      const s = t.scale.y;
      // The eyebrow over the numeral, the rules either side, the tier's diamonds under it.
      b.x = t.x;
      b.y = t.y + 6 * s;
      b.hw = 128 * s;
      b.hh = 42 * s;
    }
    const l = this.legionTitle;
    if (l && l.visible && l.alpha > 0.15) {
      const b = (out[n++] ??= { x: 0, y: 0, hw: 0, hh: 0 });
      const { w } = this.host.screen();
      b.x = w / 2;
      b.y = l.y;
      b.hw = w / 2;
      b.hh = 22;
    }
    return n;
  }

  /** The warrior's blade colour this fight (his trail, his cut's crescent): the path's when awakened. */
  blade(fallback: number): number {
    return this.bladeTint >= 0 ? this.bladeTint : fallback;
  }

  /** The awakened colour of his hits' sparks (-1: the element's own). */
  get bladeSparks(): number {
    return this.bladeTint;
  }

  // ------------------------------------------------------------------ events

  handle(events: readonly GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case "reckoning_start":
          if (isSovereign(e.defId)) this.pendingTitle = { sov: e.defId, tier: e.tier, wait: 0 };
          break;
        case "boss_intro":
          if (this.pendingTitle) this.showTitle(this.pendingTitle.sov, this.pendingTitle.tier);
          break;
        case "boss_stagger":
          this.onStagger(e);
          break;
        case "crown_cast":
          this.onCrown(e);
          break;
        case "legion_strike":
          this.onLegion(e);
          break;
        case "path_proc":
          this.onProc(e);
          break;
        case "hit":
          if (this.bladeTint >= 0 && e.faction === "enemy" && !e.sig && e.amount > 0 && e.sourceId === this.host.sig.playerId()) this.onBlow(e.targetId, e.crit || e.heavy);
          break;
        default:
          break;
      }
    }
  }

  // ---- Reckonings

  private showTitle(sov: SovereignId, tier: ReckoningTier): void {
    this.pendingTitle = null;
    this.counters.titles += 1;
    if (!this.title) {
      const c = new Container();
      const serif = serifFamily();
      const eyebrow: TextStyleOptions = { fontFamily: serif, fontSize: 15, fill: CROWN_GOLD, letterSpacing: 5, stroke: { color: 0x1c1408, width: 3 }, dropShadow: { color: 0x000000, alpha: 0.6, blur: 2, distance: 1, angle: Math.PI / 2 } };
      const big: TextStyleOptions = { fontFamily: serif, fontSize: 34, fill: CROWN_LIGHT, letterSpacing: 6, stroke: { color: 0x1c1408, width: 4 }, dropShadow: { color: 0x000000, alpha: 0.7, blur: 3, distance: 2, angle: Math.PI / 2 } };
      const t0 = new Text({ text: "RECKONING", style: eyebrow });
      const t1 = new Text({ text: "I", style: big });
      for (const t of [t0, t1]) {
        t.anchor.set(0.5, 0.5);
        c.addChild(t);
      }
      this.titleTexts = [t0, t1];
      const rules = new Piece();
      c.addChild(rules.g);
      this.titleRules = rules;
      this.title = c;
      this.host.layers.screen.addChild(c);
    }
    const [, t1] = this.titleTexts as [Text, Text];
    t1.text = ROMAN[tier];
    const L = STAGGER_LOOK[sov];
    this.titleRules?.own("titleRules", titleRules, tier, L.main, 0, 0, 0, 0, 0);
    this.titleT = 0;
    this.layoutTitle();
  }

  private titleRules: Piece | null = null;

  private layoutTitle(): void {
    if (!this.title) return;
    const { w, h } = this.host.screen();
    const [t0, t1] = this.titleTexts as [Text, Text];
    // Under the Sovereign's name, which the HUD writes over the field at the boss's entrance.
    this.title.position.set(w / 2, h * 0.24 + 78);
    t0.position.set(0, -24);
    t1.position.set(0, 8);
    this.titleRules?.at(0, 8);
  }

  private onStagger(e: StaggerEvent): void {
    const sig = this.host.sig;
    const sov: SovereignId = isSovereign(e.defId) ? e.defId : "mirror_knight";
    this.counters.staggers += 1;
    const p = this.host.entity(sig.playerId());
    const dir: 1 | -1 = p && p.pos.x > e.pos.x ? -1 : 1;
    this.stagger = { id: e.id, sov, t: 0, dur: Math.max(0.5, e.duration), dir, closed: -1 };
    if (!sig.body(e.id, this.b)) return;
    const b = this.b;
    const kit = this.kit;
    const u = sig.proj.unit();
    const L = STAGGER_LOOK[sov];
    const cx = b.x;
    const cy = b.y - b.chestY;
    // Its guard shatters, in its own language.
    if (sov === "mirror_knight") {
      this.burst(cx, cy, shard(), [L.main, L.hot, CROWN_GOLD], 30, 120, 340, false, 420);
      kit.ring(cx, cy, 8, 70 * u, 0.4, -1, L.hot, 3, { ground: false, squash: 1 });
    } else if (sov === "storm_titan") {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const r = b.height * (0.55 + (i % 2) * 0.2);
        this.bolts.spawn(cx, cy, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7, { width: 2.2, color: L.main, life: 0.32, delay: i * 0.02, branches: i % 2 === 0 });
      }
      this.burst(cx, cy, spark(), [L.main, L.hot], 26, 160, 420, true, 0);
    } else {
      kit.ring(cx, cy, b.height * 0.5, 4, 0.28, L.ink, L.main, 3, { ground: false, squash: 1, inward: true });
      kit.ring(cx, cy, 6, 70 * u, 0.4, -1, L.hot, 2, { ground: false, squash: 1, delay: 0.18 });
      this.burst(cx, cy, shard(), [0x1a1226, L.main, 0x07040c], 24, 100, 300, false, 300);
    }
    // The reward: a gold ring breaks out across the ground, one flash, one shake, the blow held.
    kit.ring(b.x, b.y, 10, 130 * u, 0.55, ARMY_SLATE, CROWN_GOLD, 4);
    if (sig.flash(mix(CROWN_LIGHT, L.main, 0.3), 0.3, 0.22)) this.counters.flashes += 1;
    this.shakeOnce(0.45);
    kit.stop(0.08, "mon-stagger", 0.5);
    sig.hold(e.id, 0.18);
    // At its chest, not over its head: a tall Sovereign's head is often under the HUD's top.
    this.host.label("STAGGERED", b.x, b.y - b.height * 0.55, CROWN_GOLD);
  }

  // ---- the crowned abilities

  private onCrown(e: CrownCastEvent): void {
    const kit = this.kit;
    const sig = this.host.sig;
    const pr = sig.proj;
    const u = pr.unit();
    this.counters.crowns += 1;
    const accent = ABILITY_ACCENT[e.ability];
    let c = this.casts.find((x) => x.id === e.id && x.ability === e.ability && x.step !== "end");
    const standing = e.ability === "kings_return" || e.ability === "wardens_vigil";
    if (standing || e.step === "warn" || !c) {
      if (c && !standing) this.dropCast(c);
      c = { ability: e.ability, id: e.id, step: e.step, age: 0, t: 0, warn: Math.max(0.05, e.duration || 0.4), pos: { x: e.pos.x, y: e.pos.y }, radius: e.radius, targets: e.targetIds.slice(), outro: e.ability === "wardens_vigil" ? 1.1 : e.ability === "kings_return" ? 0.8 : 0.5, seed: (e.id * 7919 + this.casts.length * 31) % 1000, fired: false };
      this.casts.push(c);
    }
    const prev = c.step;
    if (e.step !== c.step || e.step === "strike") {
      c.step = e.step;
      c.t = 0;
    }
    if (e.targetIds.length > 0) c.targets = e.targetIds.slice();
    if (e.step !== "end") {
      c.pos.x = e.pos.x;
      c.pos.y = e.pos.y;
    }
    switch (e.ability) {
      case "hall_of_blades":
        if (e.step === "warn") {
          if (sig.body(sig.playerId(), this.b)) kit.ring(this.b.x, this.b.y, 6, CROWN.hall.radius * 2.2 * u, 0.4, ARMY_SLATE, CROWN_GOLD, 3);
        } else if (e.step === "strike") {
          c.step = prev === "end" ? "end" : "strike";
          this.mirrorBlow(c, e.index, accent);
        } else this.hallEnd(accent);
        break;
      case "eye_of_the_storm":
        if (e.step === "warn") {
          const x = pr.sx(e.pos.x);
          kit.ring(x, this.eyeY(), 70 * u, 8, 0.5, ARMY_SLATE, accent, 3, { ground: false, squash: 0.45, inward: true });
        } else if (e.step === "strike") this.volley(c, accent);
        break;
      case "black_coronation":
        if (e.step === "warn") {
          if (sig.body(e.id, this.b)) {
            kit.ring(this.b.x, this.b.y, 320 * u, 12, Math.max(0.3, c.warn), ARMY_SLATE, accent, 4, { inward: true });
            kit.ring(this.b.x, this.b.y - this.b.height - 10 * u, 4, 30 * u, 0.5, -1, CROWN_GOLD, 2, { ground: false, squash: 0.4 });
          }
        } else if (e.step === "strike") this.kneel(c, accent);
        break;
      case "kings_return":
        this.decree(c);
        break;
      case "wardens_vigil":
        this.vigil(c);
        break;
    }
    // A standing rule acts once: its moment plays out as its outro.
    if (standing) {
      c.step = "end";
      c.t = 0;
    }
  }

  private dropCast(c: Cast): void {
    const i = this.casts.indexOf(c);
    if (i >= 0) this.casts.splice(i, 1);
  }

  /** Where the storm's eye hangs: high over the field, under the top of the frame. */
  private eyeY(): number {
    return this.host.sig.proj.top() + 120 * this.host.sig.proj.unit();
  }

  /** A mirror around the warrior, slot `i` of `n` (base px), turning slowly. */
  private mirrorAt(i: number, n: number, age: number, out: { x: number; y: number; behind: boolean }): boolean {
    const sig = this.host.sig;
    if (!sig.body(sig.playerId(), this.b2)) return false;
    const u = sig.proj.unit();
    const a = (i / n) * Math.PI * 2 + age * 0.6;
    const r = CROWN.hall.radius * 1.5 * u;
    out.x = this.b2.x + Math.cos(a) * r;
    out.y = this.b2.y + Math.sin(a) * r * 0.36;
    out.behind = Math.sin(a) < 0;
    return true;
  }

  private readonly mp = { x: 0, y: 0, behind: false };

  private mirrorBlow(c: Cast, index: number, accent: number): void {
    const sig = this.host.sig;
    const kit = this.kit;
    this.counters.mirrorBlows += 1;
    const target = c.targets[0];
    if (target === undefined || !sig.body(target, this.b)) return;
    const n = this.tier.mirrors;
    const slot = (Math.max(1, index) - 1) % n;
    if (!this.mirrorAt(slot, n, c.age, this.mp)) return;
    this.flashMirror[slot] = 1;
    const tb = this.b;
    const tx = tb.x;
    const ty = tb.y - tb.chestY;
    const mx = this.mp.x;
    const my = this.mp.y - this.b2.height * 0.48;
    // The pale image's slash: a line of light from the glass to the foe, and its cut across it.
    const len = Math.hypot(tx - mx, ty - my);
    this.flick("slashLine", slashLine, 2.2, ARMY_INK, lighten(accent, 0.4), 0, mx, my, len / 100, 1, Math.atan2(ty - my, tx - mx), 1, 0.2);
    const r = q(tb.height * 0.42, 2);
    this.flick("cutArc", cutArc, r, 3, ARMY_INK, CROWN_LIGHT, tx, ty, index % 2 === 0 ? 1 : -1, 0.8, 0, 1, 0.24, 0.15);
    // The image itself leaps out of a mirror now and then (never one per blow: a body struck ten
    // times a second must not fill with ghosts).
    if (this.now - this.imageAt >= this.tier.imageEvery) {
      this.imageAt = this.now;
      const spec = this.specs.get(sig.playerId());
      if (spec) {
        const facing: 1 | -1 = tx >= mx ? 1 : -1;
        const x = mx + (tx - mx) * 0.55;
        const y = this.mp.y + (tb.y - this.mp.y) * 0.55;
        kit.afterimage("hall-image", spec, x, y, this.b2.scale, facing, "attack", index % 3, 0xe8eefc, this.reduced ? 0.4 : 0.55, 0.2);
      }
    }
  }

  private readonly flashMirror: number[] = [0, 0, 0, 0, 0, 0];

  private hallEnd(accent: number): void {
    const n = this.tier.mirrors;
    const c = this.casts.find((x) => x.ability === "hall_of_blades");
    for (let i = 0; i < n; i++) {
      if (!this.mirrorAt(i, n, c?.age ?? 0, this.mp)) return;
      const o = this.kit.o(this.mp.x, this.mp.y - this.b2.height * 0.45, shard(), accent);
      o.speed[0] = 40;
      o.speed[1] = 160;
      o.gravity = 360;
      o.spin = 8;
      o.additive = false;
      o.colors = [accent, CROWN_GOLD, CROWN_LIGHT];
      this.kit.emit(5);
      o.colors = undefined;
    }
  }

  private volley(c: Cast, accent: number): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const pr = sig.proj;
    const u = pr.unit();
    this.counters.volleys += 1;
    const ex = pr.sx(this.castEyeX(c));
    const ey = this.eyeY();
    let n = 0;
    for (const id of c.targets) {
      if (!sig.body(id, this.b)) continue;
      const b = this.b;
      const ty = b.y - b.chestY * 0.6;
      // A gold-cored bolt from the eye, in the Titan's blue.
      this.bolts.spawn(ex + (n === 0 ? -6 : 6) * u, ey + 8 * u, b.x, ty, { width: n === 0 ? 3 : 2.4, color: accent, life: 0.24, delay: n * 0.03, branches: true });
      kit.ring(b.x, b.y, 4, 46 * u, 0.32, ARMY_SLATE, CROWN_GOLD, 3, { delay: n * 0.03 });
      const o = kit.o(b.x, ty, spark(), accent);
      o.speed[0] = 80;
      o.speed[1] = 240;
      o.life[0] = 0.12;
      o.life[1] = 0.28;
      o.alignToVelocity = true;
      kit.emit(6);
      n += 1;
    }
  }

  /** The eye's x (world): the field's middle as the cast named it. */
  private castEyeX(c: Cast): number {
    return c.ability === "eye_of_the_storm" ? this.eyeX ?? c.pos.x : c.pos.x;
  }

  private eyeX: number | null = null;

  private kneel(c: Cast, accent: number): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const u = sig.proj.unit();
    this.counters.kneels += 1;
    this.holds.length = 0;
    for (const id of c.targets) {
      const e = this.host.entity(id);
      if (!e || e.dead || e.kind === "boss") continue;
      this.holds.push({ id, left: CROWN.coronation.hold });
    }
    if (sig.body(c.id, this.b)) {
      const b = this.b;
      kit.ring(b.x, b.y, 10, 360 * u, 0.9, ARMY_SLATE, accent, 5);
      kit.ring(b.x, b.y, 6, 240 * u, 0.7, -1, CROWN_GOLD, 3, { delay: 0.08 });
      const queen = this.host.entity(c.id);
      const bonus = Math.round(CROWN.coronation.bonus * (CROWN_RULE[crownLevel(queen?.summon?.crown)] ?? 1) * 100);
      this.host.label(`ARMY +${bonus}%`, b.x, b.y - b.height - 26 * u, CROWN_GOLD);
    }
    if (sig.flash(mix(CROWN_LIGHT, accent, 0.4), 0.2, 0.25)) this.counters.flashes += 1;
  }

  private decree(c: Cast): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const pr = sig.proj;
    this.counters.decrees += 1;
    let n = 0;
    for (const id of c.targets) {
      if (n >= 10 || !sig.body(id, this.b)) continue;
      const b = this.b;
      kit.cut(b.x, b.y - b.chestY, b.height * 0.5, -1.9, 1.5, ARMY_INK, CROWN_GOLD, 4, 0.3, { delay: 0.12 + n * 0.02, squash: 0.85 });
      n += 1;
    }
    const y = pr.sy(c.pos.y);
    const l = pr.left();
    const r = pr.right();
    kit.slash(l, y - 2, r, y - 2, ARMY_INK, CROWN_LIGHT, 4, 0.35, 0.1);
    this.shakeOnce(0.18);
  }

  private vigil(c: Cast): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const u = sig.proj.unit();
    this.counters.vigils += 1;
    const pid = sig.playerId();
    if (!sig.body(pid, this.b)) return;
    const b = this.b;
    // The Warden's oath reaches him: a tether of gold from the Warden to the warrior.
    if (sig.body(c.id, this.b2)) kit.slash(this.b2.x, this.b2.y - this.b2.chestY, b.x, b.y - b.chestY, ARMY_INK, CROWN_GOLD, 3, 0.5);
    kit.ring(b.x, b.y, 8, 150 * u, 0.7, ARMY_SLATE, CROWN_GOLD, 5, { delay: 0.3 });
    kit.ring(b.x, b.y - b.chestY, 6, 90 * u, 0.5, -1, CROWN_LIGHT, 3, { ground: false, squash: 1, delay: 0.3 });
    if (sig.flash(CROWN_LIGHT, 0.32, 0.3)) this.counters.flashes += 1;
    kit.stop(0.1, "mon-vigil", 1);
    kit.punch(0.06);
    this.shakeOnce(0.3);
    if (!this.named.has("vigil")) {
      this.named.add("vigil");
      this.host.label("WARDEN'S VIGIL", b.x, b.y - b.height - 30 * u, CROWN_GOLD);
    }
  }

  // ---- the Legion Strike

  private onLegion(e: LegionEvent): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const u = sig.proj.unit();
    this.counters.legions += 1;
    const L: Legion = { ids: e.ids.slice(), crowned: new Set(e.crowned), target: e.targetId, pos: { x: e.pos.x, y: e.pos.y }, t: 0, spots: [], cut: false };
    // Where the target stands: its body, or the place the event names.
    let tx: number;
    let ty: number;
    let th: number;
    if (sig.body(e.targetId, this.b)) {
      tx = this.b.x;
      ty = this.b.y;
      th = this.b.height;
    } else {
      tx = sig.proj.sx(e.pos.x);
      ty = sig.proj.sy(e.pos.y);
      th = 100 * sig.proj.fs(e.pos.y);
    }
    const n = L.ids.length;
    const images = Math.min(n, this.tier.legionImages);
    // Crowned first: they stand closest and are drawn as images whatever the tier.
    const order = L.ids.slice().sort((a, b) => (L.crowned.has(b) ? 1 : 0) - (L.crowned.has(a) ? 1 : 0));
    for (let i = 0; i < n; i++) {
      const id = order[i]!;
      // A ring of places round the target, alternating sides, the crowned nearest.
      const side = i % 2 === 0 ? -1 : 1;
      const rank = Math.floor(i / 2);
      const r = (34 + rank * 18) * u;
      const lift = (rank % 2 === 0 ? 1 : -1) * (6 + rank * 6) * u;
      const x = tx + side * r;
      const y = ty + lift * 0.5;
      const gold = L.crowned.has(id);
      L.spots.push({ id, x, y, facing: side === -1 ? 1 : -1, gold, image: i < images || gold });
      // The blink: a streak of light from where the shadow stood to its place by the target, and the
      // shadow's own body vanishes there (it is back as the cut ends).
      if (sig.body(id, this.b2)) {
        const ox = this.b2.x;
        const oy = this.b2.y - this.b2.chestY;
        if (!this.reduced) kit.streak(ox, oy, x, y - th * 0.5, Math.hypot(x - ox, y - oy) * 0.8, gold ? 2.4 : 1.6, gold ? CROWN_GOLD : 0xc8d0de, 0.22, { delay: i * 0.012 });
        kit.ring(ox, this.b2.y, 4, 30 * u, 0.25, -1, gold ? CROWN_GOLD : 0xc8d0de, 2);
      }
    }
    this.legions.push(L);
    if (L.target >= 0) sig.hold(L.target, 0.2);
  }

  /** The cut: every image strikes the target at once. */
  private legionCut(L: Legion): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const u = sig.proj.unit();
    L.cut = true;
    let tx: number;
    let ty: number;
    let th: number;
    if (sig.body(L.target, this.b)) {
      tx = this.b.x;
      ty = this.b.y;
      th = this.b.height;
    } else {
      tx = sig.proj.sx(L.pos.x);
      ty = sig.proj.sy(L.pos.y);
      th = 100 * sig.proj.fs(L.pos.y);
    }
    const cy = ty - th * 0.55;
    const n = L.spots.length;
    const anyGold = L.crowned.size > 0;
    for (let i = 0; i < n; i++) {
      const s = L.spots[i]!;
      // Each cut crosses the target from its own side: the cuts make a star of light.
      const a0 = -Math.PI * 0.5 + (i / Math.max(1, n)) * Math.PI + (s.facing === 1 ? -0.9 : 0.3);
      const r = q(th * (0.5 + 0.05 * (i % 3)), 2);
      this.flick("cutArc", cutArc, r, s.gold ? 5 : 3.5, ARMY_INK, s.gold ? CROWN_GOLD : 0xdfe6f5, tx, cy, 1, 0.9, a0 + 1.4, 1, this.reduced ? 0.5 : 0.34, 0.12);
    }
    // One shape that says "all at once": a crossed pair of long gold cuts and the ground breaking.
    const cross = Math.hypot(th * 1.4, th * 0.9);
    const ang = Math.atan2(th * 0.9, th * 1.4);
    this.flick("slashLine", slashLine, 5, ARMY_INK, anyGold ? CROWN_LIGHT : 0xeef2fa, 0, tx - th * 0.7, cy - th * 0.45, cross / 100, 1, ang, 1, 0.4);
    this.flick("slashLine", slashLine, 5, ARMY_INK, anyGold ? CROWN_LIGHT : 0xeef2fa, 0, tx + th * 0.7, cy - th * 0.45, cross / 100, 1, Math.PI - ang, 1, 0.4);
    kit.ring(tx, ty, 12, (110 + 14 * n) * u, 0.7, ARMY_SLATE, CROWN_GOLD, 5);
    kit.ring(tx, cy, 6, 60 * u, 0.35, -1, CROWN_LIGHT, 3, { ground: false, squash: 1 });
    this.burst(tx, cy, spark(), [CROWN_GOLD, CROWN_LIGHT, 0xdfe6f5], 12 + 2 * n, 160, 460, true, 0);
    // The one flash of the moment, a punch of the camera and the blow held.
    if (this.host.sig.flash(CROWN_LIGHT, 0.4, 0.28)) this.counters.flashes += 1;
    kit.punch(0.08);
    this.shakeOnce(0.5);
    kit.stop(0.09, "mon-legion", 0.6);
    if (MonarchDirector.legionNamed < LEGION_NAMED) {
      MonarchDirector.legionNamed += 1;
      this.showLegionTitle();
    }
  }

  private showLegionTitle(): void {
    if (!this.legionTitle) {
      // A slate ribbon across the screen under the name: it reads through whatever the fight shows.
      const band = new Piece();
      this.host.layers.screen.addChild(band.g);
      this.legionBand = band;
      const t = new Text({ text: "LEGION STRIKE", style: { fontFamily: serifFamily(), fontSize: 30, fill: CROWN_GOLD, letterSpacing: 6, stroke: { color: 0x1c1408, width: 4 }, dropShadow: { color: 0x000000, alpha: 0.7, blur: 3, distance: 2, angle: Math.PI / 2 } } });
      t.anchor.set(0.5);
      this.host.layers.screen.addChild(t);
      this.legionTitle = t;
    }
    this.legionTitleT = 0;
  }

  // ---- the awakened paths

  private onBlow(target: number, big: boolean): void {
    if (this.now - this.blowAt < this.tier.blowEvery && !big) return;
    const sig = this.host.sig;
    const a = this.host.view()?.awaken?.a;
    if (!a || !sig.body(target, this.b)) return;
    this.blowAt = this.now;
    this.counters.blows += 1;
    const kit = this.kit;
    const L = PATH_LOOK[a.path];
    const b = this.b;
    const x = b.x;
    const y = b.y - b.chestY;
    const u = sig.proj.unit();
    const rank = Math.max(1, Math.min(5, a.rank));
    const more = 1 + (rank - 1) * 0.25;
    if (a.path === "stormblade") {
      // A small fork of lightning off the blow.
      // A small fork of lightning off the blow: three jagged strokes (painted with the kit's own).
      const ang = -0.6 + Math.random() * 1.2 + (Math.random() < 0.5 ? Math.PI : 0);
      const r = (18 + rank * 3) * u;
      const rq = q(r, 2);
      this.flick("forkGlyph", forkGlyph, rq, this.blowSeq % 4, L.ink, L.main, x, y, 1, 1, ang, 1, 0.12);
      if (big && rank >= 4) this.flick("forkGlyph", forkGlyph, rq, (this.blowSeq + 2) % 4, L.ink, L.deep, x, y, 0.7, 0.7, ang + Math.PI, 1, 0.12);
      this.blowSeq += 1;
    } else if (a.path === "infernal") {
      const o = kit.o(x, y, spark(), L.main);
      o.speed[0] = 40;
      o.speed[1] = 150;
      o.angle[0] = -Math.PI * 0.9;
      o.angle[1] = -Math.PI * 0.1;
      o.gravity = -120;
      o.life[0] = 0.2;
      o.life[1] = 0.45;
      o.scale[0] = 0.2;
      o.scale[1] = 0.5;
      o.colors = [L.main, L.hot, L.deep];
      kit.emit(Math.round(4 * more));
      o.colors = undefined;
    } else {
      this.flick("cutArc", cutArc, q(b.height * 0.32, 2), 2.4, L.ink, L.main, x, y, Math.random() < 0.5 ? 1 : -1, 0.85, -0.3 + Math.random() * 0.6, 1, 0.18, 0.12);
    }
    if (big && rank >= 2) kit.ring(x, y, 4, (24 + rank * 4) * u, 0.22, -1, L.main, 2, { ground: false, squash: 1 });
  }

  private onProc(e: ProcEvent): void {
    const sig = this.host.sig;
    const kit = this.kit;
    const pr = sig.proj;
    const u = pr.unit();
    const L = PATH_LOOK[e.path];
    this.counters.procs += 1;
    if (e.paired) this.counters.paired += 1;
    const x = pr.sx(e.pos.x);
    const y = pr.sy(e.pos.y);
    const sq = pr.dy() / u;
    this.procs.push({ rule: e.rule, path: e.path, pos: { x: e.pos.x, y: e.pos.y }, t: 0, life: e.rule === "sunfire" ? 0.6 : 0.5, radius: e.radius, paired: e.paired });
    if (e.rule === "thunderhead") {
      // The sky bolt on the first target, then a leap to each of the others in turn.
      const first = e.targetIds[0];
      let ax = x;
      let ay = y - 40 * pr.fs(e.pos.y);
      if (first !== undefined && sig.body(first, this.b)) {
        ax = this.b.x;
        ay = this.b.y - this.b.chestY;
      }
      this.bolts.spawn(ax + (Math.random() - 0.5) * 30 * u, pr.top() - 10, ax, ay, { width: 4.2, color: L.main, life: 0.36, restrike: !this.reduced, branches: true, spread: 1.2 });
      kit.ring(ax, ay + (first !== undefined ? this.b.chestY : 0), 6, THUNDER.radius * 1.6 * u, 0.4, L.ink, L.main, 4, { squash: sq });
      const o = kit.o(ax, ay, spark(), L.hot);
      o.speed[0] = 120;
      o.speed[1] = 360;
      o.life[0] = 0.15;
      o.life[1] = 0.35;
      o.alignToVelocity = true;
      kit.emit(14);
      let px = ax;
      let py = ay;
      for (let i = 1; i < e.targetIds.length && i <= THUNDER.leaps; i++) {
        if (!sig.body(e.targetIds[i]!, this.b2)) continue;
        const bx = this.b2.x;
        const by = this.b2.y - this.b2.chestY;
        this.bolts.spawn(px, py, bx, by, { width: 2.6 - i * 0.3, color: L.main, life: 0.24, delay: i * 0.06, branches: false });
        kit.ring(this.b2.x, this.b2.y, 4, 34 * u, 0.3, -1, L.main, 2, { squash: sq, delay: i * 0.06 });
        px = bx;
        py = by;
      }
      this.shakeOnce(0.12);
    } else if (e.rule === "sunfire") {
      const r = SUNFIRE.radius * u;
      kit.ring(x, y, 6, r * 1.15, 0.5, L.ink, L.main, 5, { squash: sq });
      kit.ring(x, y, 4, r * 0.7, 0.35, -1, L.hot, 3, { squash: sq, delay: 0.04 });
      const o = kit.o(x, y - 6, softCircle(), L.main);
      o.speed[0] = 60;
      o.speed[1] = 220;
      o.angle[0] = -Math.PI * 0.62;
      o.angle[1] = -Math.PI * 0.38;
      o.gravity = -60;
      o.life[0] = 0.35;
      o.life[1] = 0.7;
      o.scale[0] = 0.35;
      o.scale[1] = 0.9;
      o.endScale = 0.1;
      o.colors = [L.main, L.hot, L.deep];
      kit.emit(18);
      const o2 = kit.o(x, y - 10, spark(), L.hot);
      o2.speed[0] = 100;
      o2.speed[1] = 280;
      o2.gravity = 260;
      o2.alignToVelocity = true;
      kit.emit(12);
      // Each foe it sets alight flickers in its colour.
      let n = 0;
      for (const id of e.targetIds) {
        if (n >= 8 || !sig.body(id, this.b)) continue;
        kit.ring(this.b.x, this.b.y - this.b.chestY, 4, 22 * u, 0.3, -1, L.main, 2, { ground: false, squash: 1, delay: 0.05 + n * 0.02 });
        n += 1;
      }
      this.shakeOnce(0.14);
    } else {
      // A singularity opens (its body is drawn each frame from the world's own list).
      kit.ring(x, y, HORIZON.radius * u, 6, 0.4, L.ink, L.main, 3, { squash: sq, inward: true });
      kit.spiral(x, y - 4, HORIZON.radius * 0.8 * u, 10, shard(), 0x2a2238, false, 0.6, 9);
    }
    if (e.paired) {
      // The pairing's small accent: a gold ring inside the path's own.
      kit.ring(x, y, 4, 54 * u, 0.4, -1, CROWN_GOLD, 2, { squash: sq, delay: 0.06 });
    }
  }

  // ------------------------------------------------------------------ frame

  /** `dt` world seconds (zero in a stop), `real` real seconds. Call after the signature director. */
  update(dt: number, real: number): void {
    dt = Math.max(0, dt);
    real = Math.max(0, real);
    this.now += real;
    this.stamp += 1;
    this.restoreMods();
    const view = this.host.view();
    this.bolts.update(dt > 0 ? dt : real * 0.5);
    this.updateTitles(real);
    this.updateStagger(dt, view);
    this.updateCasts(dt, view);
    this.updateHolds(dt);
    // The Legion Strike plays in real time (the Fury's last beat slows the fight; the blink must not).
    this.updateLegions(dt > 0 ? real : 0);
    this.updateProcs(dt);
    this.updateFlicks(dt > 0 ? real : 0);
    this.drawPath(dt, view);
    for (const [k, p] of this.pieces) {
      if (p.stamp === this.stamp) continue;
      // Not drawn this frame: hidden (a transparent child is still batched and drawn; the camera
      // group rebuilds its list every frame anyway), given back after a while unused.
      if (p.g.visible) p.hide();
      if (this.stamp - p.stamp > 90) {
        this.pool.give(p);
        this.pieces.delete(k);
      }
    }
  }

  /** The piece in slot `k`, on the ground (`ground`) or over the figures, in added light or not. */
  private piece(k: number, ground: boolean, add: boolean): Piece {
    let p = this.pieces.get(k);
    if (!p) {
      p = this.pool.take(ground ? (add ? this.groundA : this.groundN) : add ? this.fxA : this.fxN, add);
      this.pieces.set(k, p);
    }
    p.stamp = this.stamp;
    return p;
  }

  private updateTitles(real: number): void {
    if (this.pendingTitle) {
      // The boss's own entrance did not come (a fight joined late): the title shows anyway.
      this.pendingTitle.wait += real;
      if (this.pendingTitle.wait > 1.6) this.showTitle(this.pendingTitle.sov, this.pendingTitle.tier);
    }
    if (this.title) {
      if (this.titleT >= 0) {
        this.titleT += real;
        const t = this.titleT;
        const k = t < 0.4 ? easeOutCubic(t / 0.4) : t > TITLE_LIFE - 0.5 ? Math.max(0, (TITLE_LIFE - t) / 0.5) : 1;
        this.layoutTitle();
        this.title.alpha = k;
        this.title.visible = k > 0.01;
        const s = this.reduced ? 1 : 0.94 + 0.06 * easeOutCubic(Math.min(1, t / 0.6));
        this.title.scale.set(s);
        if (t >= TITLE_LIFE) this.titleT = -1;
      } else this.title.visible = false;
    }
    if (this.legionTitle) {
      if (this.legionTitleT >= 0) {
        this.legionTitleT += real;
        const t = this.legionTitleT;
        const { w, h } = this.host.screen();
        const y = h * 0.3;
        this.legionTitle.position.set(w / 2, y);
        const k = t < 0.12 ? t / 0.12 : t > LEGION_TITLE_LIFE - 0.4 ? Math.max(0, (LEGION_TITLE_LIFE - t) / 0.4) : 1;
        this.legionTitle.alpha = k;
        this.legionTitle.visible = k > 0.01;
        const open = this.reduced ? 1 : easeOutCubic(Math.min(1, t / 0.18));
        this.legionBand?.own("legionBand", legionBand, q(w, 4), 0, 0, 0, 0, 0, 0).at(w / 2, y, open, 1, 0, k);
        const s = this.reduced ? 0.9 : 1 + 0.35 * (1 - easeOutBack(Math.min(1, t / 0.25)));
        this.legionTitle.scale.set(s);
        if (t >= LEGION_TITLE_LIFE) this.legionTitleT = -1;
      } else {
        this.legionTitle.visible = false;
        this.legionBand?.hide();
      }
    }
  }

  private updateStagger(dt: number, view: MonarchView | null): void {
    const s = this.stagger;
    if (!s) return;
    s.t += dt;
    const sig = this.host.sig;
    const e = this.host.entity(s.id);
    // Open while the world says so (its own clock), else for the event's length.
    const left = view && view.staggerUntil >= 0 ? view.staggerUntil - view.time : s.dur - s.t;
    const open = left > 0 && !!e && !e.dead;
    if (!open && s.closed < 0) {
      s.closed = 0;
      if (sig.body(s.id, this.b)) this.kit.ring(this.b.x, this.b.y, 90 * sig.proj.unit(), 8, 0.3, -1, STAGGER_LOOK[s.sov].main, 2, { inward: true });
    }
    if (s.closed >= 0) s.closed += dt;
    if (s.closed > 0.35 || !e) {
      this.stagger = null;
      return;
    }
    if (!sig.body(s.id, this.b)) return;
    const b = this.b;
    const L = STAGGER_LOOK[s.sov];
    const fade = s.closed >= 0 ? 1 - s.closed / 0.35 : Math.min(1, s.t / 0.15);
    const rx = q(Math.max(40, b.height * 0.55), 2);
    const ry = q(rx * 0.34, 1);
    const bank = this.bank;
    // The open state: a gold ring broken into the guard's pieces, turning, and the time it has left
    // draining round it. A glow under it says "hit here".
    this.piece(SLOT.stagger, true, true).shared(bank, "glow", glow, rx, CROWN_GOLD, 0.22).at(b.x, b.y, 1, 0.34, 0, fade * (0.75 + 0.25 * Math.sin(this.now * 7)));
    this.piece(SLOT.stagger + 1, true, false).shared(bank, "brokenRing", brokenRing, rx, ry, 6, 3, CROWN_GOLD).at(b.x, b.y, 1, 1, 0, fade);
    const of = 24;
    const steps = Math.max(0, Math.min(of, Math.ceil((Math.max(0, left) / s.dur) * of)));
    if (steps > 0 && s.closed < 0) this.piece(SLOT.stagger + 2, true, true).shared(bank, "timerArc", timerArc, q(rx * 1.22, 2), q(ry * 1.22, 1), steps, of, 3, CROWN_LIGHT).at(b.x, b.y, 1, 1, 0, fade);
    this.piece(SLOT.stagger + 3, true, false).shared(bank, "ellipseLine", ellipseLine, q(rx * 1.22, 2), q(ry * 1.22, 1), 1.2, L.main, 0.4).at(b.x, b.y, 1, 1, 0, fade);
    // The boss reels back from the blow, then stands open: a pale rim, a gold wash (it takes more).
    const md = this.host.mod(s.id);
    const pulse = 0.5 + 0.5 * Math.sin(this.now * 8);
    md.white = Math.max(md.white, (s.t < 0.25 ? 0.6 * (1 - s.t / 0.25) : 0) + (0.12 + 0.1 * pulse) * fade);
    md.tint = CROWN_GOLD;
    md.tintK = Math.max(md.tintK, 0.22 * fade);
    if (!this.reduced && s.t < 0.6) {
      const k = s.t < 0.12 ? easeOutCubic(s.t / 0.12) : 1 - easeInCubic((s.t - 0.12) / 0.48);
      this.addMod(s.id, s.dir * 14 * b.scale * k, 0, 1, 0.25 * k);
      md.lean = s.dir;
    }
  }

  private updateCasts(dt: number, view: MonarchView | null): void {
    const sig = this.host.sig;
    const pr = sig.proj;
    const u = pr.unit();
    const bank = this.bank;
    for (let i = 0; i < 6; i++) this.flashMirror[i] = Math.max(0, this.flashMirror[i]! - dt * 6);
    for (let ci = this.casts.length - 1; ci >= 0; ci--) {
      const c = this.casts[ci]!;
      c.t += dt;
      c.age += dt;
      if (c.step === "end" && c.t >= c.outro) {
        this.casts.splice(ci, 1);
        continue;
      }
      // A cast whose events stopped (the fight ended) lets go on its own.
      if (c.step !== "end" && c.age > 14) {
        this.casts.splice(ci, 1);
        continue;
      }
      const presence = c.step === "warn" ? Math.min(1, c.t / Math.max(0.05, c.warn)) : c.step === "end" ? Math.max(0, 1 - c.t / c.outro) : 1;
      const accent = ABILITY_ACCENT[c.ability];
      switch (c.ability) {
        case "hall_of_blades": {
          const n = this.tier.mirrors;
          const hallOn = view?.crowns ? view.crowns.hallUntil > view.time || c.step === "warn" : c.step !== "end";
          const k = hallOn ? (c.step === "warn" ? easeOutBack(presence) : 1) : presence;
          if (k <= 0.01) break;
          if (!sig.body(sig.playerId(), this.b)) break;
          // Small mirrors floating at his chest (never mistaken for the Knight's own standing guard).
          const ph = q(this.b.height * 0.36, 2);
          const pw = q(ph * 0.42, 1);
          const lift = this.b.height * 0.3;
          const bob = Math.sin(c.age * 2.4) * 2;
          for (let i = 0; i < n; i++) {
            if (!this.mirrorAt(i, n, c.age, this.mp)) break;
            const x = this.mp.x;
            const y = this.mp.y - lift + bob * (i % 2 === 0 ? 1 : -1);
            const lit = this.flashMirror[i] ?? 0;
            const a = (this.mp.behind ? 0.5 : 0.55) * Math.min(1, k) * (0.8 + 0.2 * lit);
            // Mirrors behind him sit on the ground layer (drawn under the figures), the rest over.
            const side = this.mp.behind ? 6 : 0;
            const p = this.piece(SLOT.hall + side + i, this.mp.behind, false);
            p.shared(bank, "mirror", mirror, pw, ph, ARMY_INK, accent, CROWN_GOLD).at(x, y, 1, Math.min(1.05, k), 0, a);
            // A mirror that has just struck is lit.
            if (lit > 0.02) this.piece(SLOT.hall + 12 + side + i, this.mp.behind, true).shared(bank, "glow", glow, q(pw * 0.8, 1), CROWN_LIGHT, 0.5).at(x, y - ph * 0.5, 1, 1.6, 0, lit);
          }
          break;
        }
        case "eye_of_the_storm": {
          if (this.eyeX === null || c.step === "warn") this.eyeX = c.pos.x;
          const open = c.step === "warn" ? easeOutCubic(presence) : c.step === "end" ? presence : 1;
          if (open <= 0.01) break;
          const x = pr.sx(this.eyeX);
          const y = this.eyeY();
          const rx = q(58 * u, 2);
          const ry = q(24 * u, 1);
          this.piece(SLOT.eye, false, false).shared(bank, "stormEye", stormEye, rx, ry, ARMY_SLATE, CROWN_GOLD, accent).at(x, y, open, open, 0, open);
          const armsN = this.tier.eyeArms;
          const steps = 48;
          for (let i = 0; i < armsN; i++) {
            const spin = c.age * (1.4 + i * 0.5) + i * 0.7;
            const step = Math.floor((spin / (Math.PI / 2)) * steps) % steps;
            this.piece(SLOT.eye + 1 + i, false, false).shared(bank, "arms", arms, q(rx * (0.6 + i * 0.25), 2), q(ry * (0.6 + i * 0.25), 1), 2, step, steps, i === 0 ? CROWN_GOLD : accent).at(x, y, open, open, 0, open * 0.9);
          }
          if (c.step === "end" && c.t >= c.outro - 0.02) this.eyeX = null;
          break;
        }
        case "black_coronation": {
          // The army's boost while the field kneels: a gold ring at each shadow's feet.
          const on = view?.crowns ? view.crowns.coronationUntil > view.time : c.step === "strike";
          if (!on || c.step === "warn") break;
          this.armyRing = 0;
          sig.each("ally", this.ringAlly);
          break;
        }
        case "kings_return": {
          if (c.step !== "strike" && c.step !== "end") break;
          const t = c.age;
          const k = t < 0.1 ? t / 0.1 : Math.max(0, 1 - (t - 0.1) / 0.6);
          if (k <= 0.01) break;
          const l = pr.left();
          const len = q(pr.right() - l, 4);
          const half = q(Math.max(10, c.radius) * pr.dy(), 1);
          this.piece(SLOT.king, true, false).shared(bank, "lane", lane, len, half, CROWN_GOLD, CROWN_LIGHT).at(l, pr.sy(c.pos.y), 1, 1, 0, k);
          break;
        }
        case "wardens_vigil": {
          if (!sig.body(sig.playerId(), this.b)) break;
          const b = this.b;
          const t = c.age;
          if (t > 0.36) break;
          const w = q(b.height * 0.9, 2);
          const h = q(b.height * 1.25, 2);
          const grow = this.reduced ? 1 : easeOutBack(Math.min(1, t / 0.12));
          const a = t < 0.3 ? 1 : 1 - (t - 0.3) / 0.06;
          this.piece(SLOT.vigil, false, false).shared(bank, "shieldDome", shieldDome, w, h, ARMY_INK, CROWN_GOLD, CROWN_LIGHT).at(b.x, b.y + 2, grow, grow, 0, a);
          if (t > 0.14) this.piece(SLOT.vigil + 1, false, true).shared(bank, "shieldCracks", shieldCracks, w, h, CROWN_LIGHT).at(b.x, b.y + 2, grow, grow, 0, a);
          // The warrior stands in the light of it.
          const md = this.host.mod(sig.playerId());
          md.white = Math.max(md.white, 0.45 * a);
          if (t >= 0.28 && !c.fired) {
            c.fired = true;
            this.burst(b.x, b.y - b.chestY, shard(), [CROWN_GOLD, CROWN_LIGHT, 0xd8b86a], 26, 140, 380, false, 380);
          }
          break;
        }
      }
    }
  }

  private armyRing = 0;

  /** A shadow of the army shines while the field kneels (bound once: no closure per frame). */
  private readonly ringAlly = (id: number): void => {
    if (this.armyRing >= 6 || !this.host.sig.body(id, this.b2)) return;
    const b = this.b2;
    const rx = q(Math.max(16, b.height * 0.3), 2);
    this.piece(SLOT.army + this.armyRing, true, false).shared(this.bank, "ellipseLine", ellipseLine, rx, q(rx * 0.34, 1), 2, CROWN_GOLD, 0.85).at(b.x, b.y, 1, 1, 0, 0.6 + 0.3 * Math.sin(this.now * 5 + id));
    this.armyRing += 1;
  };

  private updateHolds(dt: number): void {
    const sig = this.host.sig;
    let n = 0;
    for (let i = this.holds.length - 1; i >= 0; i--) {
      const h = this.holds[i]!;
      h.left -= dt;
      const e = this.host.entity(h.id);
      if (h.left <= 0 || !e || e.dead) {
        this.holds.splice(i, 1);
        continue;
      }
      // The field kneels: a held foe bows, and a crown sigil marks it.
      this.host.mod(h.id).kneel = true;
      if (n < this.tier.sigils && sig.body(h.id, this.b)) {
        const b = this.b;
        const k = Math.min(1, (CROWN.coronation.hold - h.left) / 0.2) * Math.min(1, h.left / 0.3);
        const r = q(7 * sig.proj.unit(), 0.5);
        this.piece(SLOT.coronation + n, false, false).shared(this.bank, "crownGlyph", crownGlyph, r, ARMY_INK, CROWN_GOLD).at(b.x, b.y - b.height * 0.62 - 10, 1, 1, 0, k);
        n += 1;
      }
    }
  }

  private updateLegions(dt: number): void {
    const sig = this.host.sig;
    for (let i = this.legions.length - 1; i >= 0; i--) {
      const L = this.legions[i]!;
      const was = L.t;
      L.t += dt;
      // They arrive at once, a breath after the blink.
      const arrive = LEGION_BLINK * 0.4;
      if (was < arrive && L.t >= arrive) {
        for (const s of L.spots) {
          if (!s.image || !sig.body(s.id, this.b2)) continue;
          this.counters.legionImages += 1;
          this.kit.ring(s.x, s.y, 4, 26 * sig.proj.unit(), 0.25, -1, s.gold ? CROWN_GOLD : 0xc8d0de, 2);
        }
      }
      if (!L.cut && L.t >= LEGION_BLINK) this.legionCut(L);
      // The shadows themselves stand by the target while they cut: each body is drawn at its place
      // there (a blink in, a blink back), lit, a crowned one washed gold. Their own figures, moved:
      // no second figure is made or drawn. One the tier leaves out only blinks where it stands.
      const back = LEGION_LIFE * 0.62;
      if (L.t < back) {
        const k = L.t < arrive ? 0 : L.t > back - 0.08 ? Math.max(0, (back - L.t) / 0.08) : 1;
        for (const s of L.spots) {
          if (!sig.body(s.id, this.b2)) continue;
          const md = this.host.mod(s.id);
          if (s.image && k > 0) this.addMod(s.id, (s.x - this.b2.x) * k, (s.y - this.b2.y) * k, 1, 0);
          else if (L.t < arrive || !s.image) this.addMod(s.id, 0, 0, L.t < arrive ? 0.2 : 1, 0);
          md.white = Math.max(md.white, L.t < arrive + 0.12 ? 0.55 : 0.2);
          if (s.gold) {
            md.tint = CROWN_GOLD;
            md.tintK = Math.max(md.tintK, 0.35);
          }
        }
      }
      if (L.t >= LEGION_LIFE) this.legions.splice(i, 1);
    }
  }

  private updateProcs(dt: number): void {
    for (let i = this.procs.length - 1; i >= 0; i--) {
      const p = this.procs[i]!;
      p.t += dt;
      if (p.t >= p.life) this.procs.splice(i, 1);
    }
  }

  /** The awakened path's standing marks: the storm's charge, the foes' burns, the singularities. */
  private drawPath(dt: number, view: MonarchView | null): void {
    const aw = view?.awaken;
    this.bladeTint = aw && aw.a.rank >= 1 ? PATH_LOOK[aw.a.path].main : -1;
    if (!aw || aw.a.rank < 1 || !view) {
      this.holes.length = 0;
      return;
    }
    const sig = this.host.sig;
    const pr = sig.proj;
    const u = pr.unit();
    const bank = this.bank;
    const L = PATH_LOOK[aw.a.path];
    const rank = Math.max(1, Math.min(5, aw.a.rank));
    if (aw.a.path === "stormblade") {
      // The storm's charge: pips in an arc before his feet, lit as it builds.
      const of = THUNDER.charge[rank] ?? 5;
      const on = Math.max(0, Math.min(of, Math.round(aw.charge)));
      if (sig.body(sig.playerId(), this.b)) {
        const b = this.b;
        const r = q(Math.max(18, b.height * 0.32), 2);
        const full = on >= of - 1 ? 0.75 + 0.25 * Math.sin(this.now * 10) : 1;
        this.piece(SLOT.pips, true, false).shared(bank, "pipArc", pipArc, of, on, r, q(3.2 * u, 0.25), 0x56606e, L.main).at(b.x, b.y + 2, 1, 1, 0, full);
      }
    } else if (aw.a.path === "infernal") {
      // Burn stacks under the foes that carry them (the most stacked first).
      const of = SUNFIRE.stacks[rank] ?? 6;
      this.stackList.length = 0;
      for (const [id, n] of aw.stacks) if (n > 0) this.stackList.push(id);
      if (this.stackList.length > this.tier.stackFoes) this.stackList.sort((a, b) => (aw.stacks.get(b) ?? 0) - (aw.stacks.get(a) ?? 0));
      let k = 0;
      for (const id of this.stackList) {
        if (k >= this.tier.stackFoes) break;
        if (!sig.body(id, this.b)) continue;
        const b = this.b;
        const on = Math.min(of, aw.stacks.get(id) ?? 0);
        const r = q(Math.max(14, b.height * 0.28), 2);
        this.piece(SLOT.stacks + k, true, false).shared(bank, "pipArc", pipArc, of, on, r, q(2.6 * u, 0.25), 0x5a4030, L.main).at(b.x, b.y + 2, 1, 1, 0, 0.85);
        k += 1;
      }
    } else {
      this.drawHoles(dt, view, L);
    }
  }

  private readonly stackList: number[] = [];

  // ---- frequent marks: shared shapes on a ring of pieces, only moved and faded (the kit's cuts are
  // painted again every frame while any lives; a blow every tenth of a second kept it painting always).
  // What stands or comes often (these marks, the pips, the eye's arms, the army's rings) is drawn in
  // normal blend: added light between normal shapes costs the frame a break in its batch.

  private readonly flicks: Flick[] = [];
  private flickNext = 0;

  private flick(kind: string, draw: ShapeDraw, a: number, b: number, c: number, d: number, x: number, y: number, sx: number, sy: number, rot: number, alpha: number, life: number, grow = 0): void {
    if (this.flicks.length === 0) for (let i = 0; i < FLICKS; i++) this.flicks.push({ p: null, life: 0, total: 1, alpha: 0, grow: 0, x: 0, y: 0, sx: 1, sy: 1, rot: 0 });
    const f = this.flicks[this.flickNext]!;
    this.flickNext = (this.flickNext + 1) % FLICKS;
    if (!f.p) f.p = this.pool.take(this.fxN, false);
    f.p.shared(this.bank, kind, draw, a, b, c, d);
    f.life = f.total = life;
    f.alpha = alpha;
    f.grow = grow;
    f.x = x;
    f.y = y;
    f.sx = sx;
    f.sy = sy;
    f.rot = rot;
    f.p.at(x, y, sx, sy, rot, alpha);
  }

  private updateFlicks(real: number): void {
    for (const f of this.flicks) {
      if (!f.p || f.life <= 0) continue;
      f.life -= real;
      if (f.life <= 0) {
        f.p.hide();
        continue;
      }
      const k = Math.max(0, f.life / f.total);
      const g = 1 + f.grow * (1 - k);
      f.p.at(f.x, f.y, f.sx * g, f.sy * g, f.rot, f.alpha * k);
    }
  }

  private drawHoles(dt: number, view: MonarchView, L: { main: number; hot: number; ink: number }): void {
    const aw = view.awaken!;
    const sig = this.host.sig;
    const pr = sig.proj;
    const u = pr.unit();
    const bank = this.bank;
    for (const h of this.holes) h.seen = 0;
    for (const w of aw.holes) {
      if (w.until <= view.time) continue;
      const key = Math.round(w.until * 1000) + Math.round(w.pos.x) * 7 + Math.round(w.pos.y) * 13;
      let h = this.holes.find((x) => x.key === key);
      if (!h) {
        h = { key, pos: { x: w.pos.x, y: w.pos.y }, until: w.until, age: 0, seen: 0 };
        this.holes.push(h);
      }
      h.seen = 1;
    }
    for (let i = this.holes.length - 1; i >= 0; i--) if (!this.holes[i]!.seen) this.holes.splice(i, 1);
    let n = 0;
    for (const h of this.holes) {
      if (n >= HORIZON.max) break;
      h.age += dt;
      const left = h.until - view.time;
      const k = Math.min(1, h.age / 0.2) * Math.min(1, left / 0.25);
      if (k <= 0.01) continue;
      const x = pr.sx(h.pos.x);
      const y = pr.sy(h.pos.y);
      const rx = q(HORIZON.core * 0.5 * u, 1);
      const ry = q(HORIZON.core * 0.5 * pr.dy(), 1);
      const base = SLOT.holes + n * 6;
      // The core, the spiral arms turning in, the reach of its pull.
      this.piece(base, true, false).shared(bank, "singularity", singularity, rx, ry, L.ink, L.main, L.hot).at(x, y, k, k, 0, 1);
      const steps = 48;
      const step = Math.floor(((h.age * 3) / (Math.PI / 2)) * steps) % steps;
      this.piece(base + 1, true, false).shared(bank, "arms", arms, rx, ry, 2.6, step, steps, L.main).at(x, y, k, k, 0, 0.9);
      this.piece(base + 2, true, false).shared(bank, "ellipseLine", ellipseLine, q(HORIZON.radius * u, 2), q(HORIZON.radius * pr.dy(), 1), 1, L.main, 0.3).at(x, y, k, k, 0, 1);
      this.piece(base + 3, false, true).shared(bank, "glow", glow, q(rx * 0.9, 1), L.main, 0.3).at(x, y - ry * 1.2, 1, 0.6, 0, k * (0.7 + 0.3 * Math.sin(this.now * 9 + n)));
      // Foes in its reach lean toward it (the simulation draws them in; this is the bend of it).
      if (!this.reduced) {
        this.leanHole = h;
        sig.each("enemy", this.lean);
        this.leanHole = null;
      }
      n += 1;
    }
  }

  private leanHole: Hole | null = null;

  /** A foe in the current singularity's pull leans toward it (bound once: no closure per frame). */
  private readonly lean = (id: number): void => {
    const h = this.leanHole;
    const sig = this.host.sig;
    if (!h || !sig.body(id, this.b2) || this.b2.boss) return;
    const dx = h.pos.x - this.b2.wx;
    const dy = h.pos.y - this.b2.wy;
    const d = Math.hypot(dx, dy);
    if (d > HORIZON.radius || d < 1) return;
    const f = 1 - d / HORIZON.radius;
    this.addMod(id, (dx / d) * 4 * this.b2.scale * f, 0, 1, 0.3 * f);
    this.host.mod(id).lean = dx >= 0 ? 1 : -1;
  };

  // ------------------------------------------------------------------ helpers

  private burst(x: number, y: number, tex: ReturnType<typeof spark>, colors: number[], n: number, s0: number, s1: number, additive: boolean, gravity: number): void {
    const kit = this.kit;
    const o = kit.o(x, y, tex, colors[0]!);
    o.speed[0] = s0;
    o.speed[1] = s1;
    o.life[0] = 0.3;
    o.life[1] = 0.7;
    o.scale[0] = 0.25;
    o.scale[1] = 0.65;
    o.gravity = gravity;
    o.spin = additive ? 0 : 10;
    o.additive = additive;
    o.alignToVelocity = additive;
    o.colors = colors;
    kit.emit(n);
    o.colors = undefined;
  }

  private shakeOnce(amount: number): void {
    if (this.now - this.shakeAt < 0.45) return;
    this.shakeAt = this.now;
    this.kit.shake(amount);
  }

  private addMod(id: number, dx: number, dy: number, alpha: number, stretch: number): void {
    const md = this.host.mod(id);
    let mine = this.myMods.get(id);
    if (!mine) {
      mine = this.modPool.pop() ?? { dx: 0, dy: 0, alpha: 1, stretch: 0 };
      mine.dx = 0;
      mine.dy = 0;
      mine.alpha = 1;
      mine.stretch = 0;
      this.myMods.set(id, mine);
    }
    md.dx += dx;
    md.dy += dy;
    md.stretch += stretch;
    md.alpha *= alpha;
    mine.dx += dx;
    mine.dy += dy;
    mine.stretch += stretch;
    mine.alpha *= alpha;
  }

  private restoreMods(): void {
    for (const [id, mine] of this.myMods) {
      const md = this.host.mod(id);
      md.dx -= mine.dx;
      md.dy -= mine.dy;
      md.stretch -= mine.stretch;
      md.alpha = mine.alpha > 0.001 ? md.alpha / mine.alpha : 1;
      if (Math.abs(md.dx) < 1e-6) md.dx = 0;
      if (Math.abs(md.dy) < 1e-6) md.dy = 0;
      if (Math.abs(md.stretch) < 1e-6) {
        md.stretch = 0;
        md.lean = 0;
      }
      if (Math.abs(md.alpha - 1) < 1e-6) md.alpha = 1;
      this.modPool.push(mine);
    }
    this.myMods.clear();
  }

  /** A new fight: everything is dropped. */
  reset(): void {
    this.restoreMods();
    this.casts.length = 0;
    this.holds.length = 0;
    this.legions.length = 0;
    this.procs.length = 0;
    this.holes.length = 0;
    this.stagger = null;
    this.eyeX = null;
    this.specs.clear();
    this.named.clear();
    this.pendingTitle = null;
    this.titleT = -1;
    this.legionTitleT = -1;
    if (this.title) this.title.visible = false;
    if (this.legionTitle) this.legionTitle.visible = false;
    this.legionBand?.hide();
    this.bolts.clear();
    for (const p of this.pieces.values()) this.pool.give(p);
    this.pieces.clear();
    for (const f of this.flicks) {
      if (f.p) this.pool.give(f.p);
      f.p = null;
      f.life = 0;
    }
    this.bank.clear();
    this.bladeTint = -1;
  }

  destroy(): void {
    this.reset();
    this.pool.destroy();
    this.bolts.destroy();
    this.titleRules?.destroy();
    this.title?.destroy({ children: true });
    this.legionTitle?.destroy();
    this.legionBand?.destroy();
    this.legionBand = null;
    this.title = null;
    this.legionTitle = null;
  }

  /** Tests: forget how many times the Legion Strike has been named this session. */
  static resetSession(): void {
    MonarchDirector.legionNamed = 0;
  }
}

/** The title card's rules and the tier's diamonds (origin at the numeral's centre). */
function titleRules(c: import("pixi.js").GraphicsContext, tier: number, accent: number): void {
  c.moveTo(-120, 0).lineTo(-34, 0).stroke({ width: 1.2, color: CROWN_GOLD, alpha: 0.85 });
  c.moveTo(34, 0).lineTo(120, 0).stroke({ width: 1.2, color: CROWN_GOLD, alpha: 0.85 });
  for (let i = 0; i < 3; i++) {
    const x = -14 + i * 14;
    const y = 34;
    const lit = i < tier;
    c.poly([x, y - 5, x + 4, y, x, y + 5, x - 4, y]).fill({ color: lit ? CROWN_GOLD : 0x3a3a40, alpha: lit ? 1 : 0.8 });
  }
  c.circle(-124, 0, 2).fill({ color: accent, alpha: 1 });
  c.circle(124, 0, 2).fill({ color: accent, alpha: 1 });
}

/** The Legion Strike's ribbon (origin at its centre): slate, fading to nothing at both ends, gold rules. */
function legionBand(c: import("pixi.js").GraphicsContext, w: number): void {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = 0.62 * Math.sin(((i + 0.5) / n) * Math.PI);
    c.rect(-w / 2 + (w / n) * i, -21, w / n + 0.5, 42).fill({ color: 0x14161c, alpha: a });
  }
  c.moveTo(-w * 0.36, -21).lineTo(w * 0.36, -21).stroke({ width: 1, color: CROWN_GOLD, alpha: 0.7 });
  c.moveTo(-w * 0.36, 21).lineTo(w * 0.36, 21).stroke({ width: 1, color: CROWN_GOLD, alpha: 0.7 });
}

function serifFamily(): string {
  if (typeof document === "undefined") return "Georgia, serif";
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--font-instrument-serif").trim();
    return v ? `${v}, Georgia, serif` : "Georgia, serif";
  } catch {
    return "Georgia, serif";
  }
}


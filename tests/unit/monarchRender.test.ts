import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Container, GraphicsContext } from "pixi.js";
import type { GameEvent } from "../../src/game/engine/events";
import type { Combatant } from "../../src/game/entities/types";
import { CROWN_ABILITIES, CROWNABLE_IDS, type AwakenablePath, type CrownAbilityId } from "../../src/game/data/monarch";
import { SOVEREIGN_IDS } from "../../src/game/data/sovereigns";
import type { VisualQuality } from "../../src/game/data/signatures";
import { MonarchDirector, LEGION_BLINK, LEGION_LIFE, TITLE_LIFE, type MonarchHost, type MonarchView } from "../../src/game/render/monarch/MonarchDirector";
import { ABILITY_ACCENT, ARMY_SLATE, CROWN_ACCENT, CROWN_GOLD, CROWN_LIGHT, LEGION_NAMED, MONARCH_TIERS, PATH_LOOK, STAGGER_LOOK } from "../../src/game/render/monarch/look";
import { SignatureDirector } from "../../src/game/render/signatures/SignatureDirector";
import type { SigBody, SigHost } from "../../src/game/render/signatures/host";
import { ParticleSystem } from "../../src/game/render/Particles";
import { Camera } from "../../src/game/render/Camera";
import { playerSpec, summonSpec } from "../../src/game/render/rigs/specs";
import { Rig } from "../../src/game/render/rigs/Rig";
import { CROWN_SCALE, crownedSpec } from "../../src/game/render/rigs/crowned";
import { FLASH_ALPHA_MAX, FlashBudget, hueSat } from "../../src/game/render/flashBudget";
import { QUALITY_ORDER } from "../../src/game/render/signatures/quality";
import { BUDGETS, REDUCED_BUDGETS } from "../../src/game/audio/mix";
import { SoundCues, crownCue, legionCue, pathCue, staggerCue } from "../../src/game/audio/cues";
import { FREQUENT_SFX, MONARCH_SFX, renderSfx, type SfxName } from "../../src/game/audio/synth";
import { glides, loudnessDb } from "./audio.analysis";

beforeAll(() => {
  const g = globalThis as unknown as { document?: unknown };
  g.document ??= { createElement: () => ({ getContext: () => null }) };
});

beforeEach(() => MonarchDirector.resetSession());

interface Body extends SigBody {
  faction: "ally" | "enemy";
  kind: Combatant["kind"];
}

interface View {
  time: number;
  staggerUntil: number;
  crowns: { hallUntil: number; hallOwner: number; coronationUntil: number } | null;
  awaken: { charge: number; stacks: Map<number, number>; holes: { pos: { x: number; y: number }; until: number }[]; a: { path: AwakenablePath; rank: number; paired: boolean } } | null;
  reckoning: { sovereign: "mirror_knight" | "storm_titan" | "void_queen"; tier: 1 | 2 | 3 } | null;
}

/**
 * A field without a renderer: a boss (1), the warrior (2), six of his army (10-15: the Knight, the
 * Titan, the Queen, the King, the Warden, a shade), five foes (20-24).
 */
function field(o: { reduced?: boolean; quality?: VisualQuality } = {}) {
  const reduced = o.reduced ?? false;
  const bodies = new Map<number, Body>();
  const add = (id: number, x: number, y: number, faction: "ally" | "enemy", kind: Combatant["kind"]): void => {
    bodies.set(id, { x, y: 200 + y, chestY: 50, height: 100, scale: 1, wx: x, wy: y, facing: 1, boss: kind === "boss", ally: faction === "ally", player: id === 2, rig: null, faction, kind });
  };
  add(1, 500, 100, "enemy", "boss");
  add(2, 300, 100, "ally", "player");
  const army = ["mirror_knight", "storm_titan", "void_queen", "crownless_king", "hollow_warden", "husk_blade"];
  army.forEach((_, i) => add(10 + i, 260 - i * 12, 60 + i * 14, "ally", "summon"));
  for (let i = 0; i < 5; i++) add(20 + i, 420 + i * 30, 50 + i * 25, "enemy", "enemy");
  const camera = new Camera();
  camera.setViewport(412, 600);
  let shakes = 0;
  const shake = camera.shake.bind(camera);
  camera.shake = (a: number) => {
    shakes += 1;
    shake(a);
  };
  const budget = new FlashBudget();
  budget.reduced = reduced;
  const asked: { alpha: number; color: number }[] = [];
  let stops = 0;
  let now = 0;
  const layers = { ground: new Container(), figures: new Container(), fx: new Container() };
  const sig: SigHost = {
    particles: new ParticleSystem(300),
    camera,
    layers,
    proj: { sx: (x) => x, sy: (y) => 200 + y, fs: () => 1, unit: () => 1, dy: () => 0.5, top: () => 0, left: () => 0, right: () => 640 },
    isReduced: () => reduced,
    body: (id, out) => {
      const b = bodies.get(id);
      if (!b) return false;
      Object.assign(out, b);
      return true;
    },
    playerId: () => 2,
    playerSpec: () => playerSpec("none"),
    flash: (color, alpha) => {
      asked.push({ alpha, color });
      return budget.request(now, alpha, color) !== null;
    },
    darken: () => undefined,
    stop: (s) => {
      stops += 1;
      return s;
    },
    hold: () => undefined,
    numbers: () => null,
    each: (faction, fn) => {
      for (const [id, b] of bodies) if (b.faction === faction && id !== 2) fn(id);
    },
  };
  const director = new SignatureDirector(sig);
  director.setReduced(reduced);
  if (o.quality) director.setQuality(o.quality);
  const entities = new Map<number, Partial<Combatant>>();
  for (const [id, b] of bodies) {
    const i = id - 10;
    const defId = b.kind === "summon" ? army[i]! : b.kind === "boss" ? "mirror_knight" : b.kind === "player" ? "player" : "husk";
    entities.set(id, { id, defId, faction: b.faction, kind: b.kind, dead: false, hp: 100, pos: { x: b.wx, y: b.wy }, stats: { maxHp: 100 } as Combatant["stats"], state: "idle", ...(b.kind === "summon" ? { summon: { crown: i < 5 ? 1 : 0 } as Combatant["summon"] } : {}) });
  }
  const view: View = { time: 0, staggerUntil: -1, crowns: { hallUntil: -1, hallOwner: 10, coronationUntil: -1 }, awaken: null, reckoning: null };
  const labels: string[] = [];
  const screen = new Container();
  const host: MonarchHost = {
    sig,
    kit: () => director.kit,
    mod: (id) => director.mod(id),
    entity: (id) => entities.get(id) as Combatant | undefined,
    view: () => view as unknown as MonarchView,
    layers: { ground: new Container(), fx: new Container(), screen },
    screen: () => ({ w: 412, h: 600 }),
    label: (text) => {
      labels.push(text);
    },
  };
  const mon = new MonarchDirector(host);
  // The bodies are dressed as the renderer dresses them (the Legion's images wear their figures).
  for (const e of entities.values()) {
    const spec = e.kind === "player" ? playerSpec("none") : e.kind === "summon" ? summonSpec(e.defId!) : summonSpec("husk_blade");
    mon.dress(e as Combatant, spec);
  }
  const step = (dt: number): void => {
    now += dt;
    view.time += dt;
    director.update(dt, dt);
    mon.update(dt, dt);
  };
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 1 / 30) step(1 / 30);
  };
  return { mon, host, bodies, entities, view, budget, asked, step, run, labels, screen, director, shakes: () => shakes, stops: () => stops };
}

type F = ReturnType<typeof field>;

const crownEv = (ability: CrownAbilityId, step: "warn" | "strike" | "end", index = 0, targets: number[] = [20], id = 10): GameEvent => ({ type: "crown_cast", id, defId: CROWN_ABILITIES[ability].shadow, ability, step, index, pos: { x: 320, y: 100 }, radius: 46, duration: step === "warn" ? 0.4 : 0, targetIds: targets });
const legionEv = (ids: number[], crowned: number[]): GameEvent => ({ type: "legion_strike", ids, crowned, targetId: 1, pos: { x: 500, y: 100 } });
const procEv = (path: AwakenablePath, paired = false): GameEvent => ({ type: "path_proc", path, rule: path === "stormblade" ? "thunderhead" : path === "infernal" ? "sunfire" : "event_horizon", sourceId: 2, pos: { x: 440, y: 100 }, radius: 80, targetIds: [20, 21, 22], stacks: 5, paired });
const staggerEv = (defId = "mirror_knight"): GameEvent => ({ type: "boss_stagger", id: 1, defId, mech: "mirror_split", duration: 3, pos: { x: 500, y: 100 } });

/** Every moment of the update, in one sequence (a cast of each ability, a strike, a proc of each path). */
function everything(f: F): void {
  f.view.reckoning = { sovereign: "void_queen", tier: 3 };
  f.mon.handle([{ type: "reckoning_start", defId: "void_queen", tier: 3 }]);
  f.run(0.9);
  f.mon.handle([{ type: "boss_intro", id: 1, defId: "void_queen" }]);
  f.view.staggerUntil = f.view.time + 3;
  f.mon.handle([staggerEv("void_queen")]);
  f.run(0.5);
  f.mon.handle([crownEv("hall_of_blades", "warn")]);
  f.run(0.35);
  f.view.crowns!.hallUntil = f.view.time + 5;
  for (let i = 1; i <= 8; i++) {
    f.mon.handle([crownEv("hall_of_blades", "strike", i, [20 + (i % 5)])]);
    f.run(0.1);
  }
  f.mon.handle([crownEv("eye_of_the_storm", "warn", 0, [], 11)]);
  f.run(0.5);
  for (let i = 1; i <= 4; i++) {
    f.mon.handle([crownEv("eye_of_the_storm", "strike", i, [1, 20], 11)]);
    f.run(0.5);
  }
  f.mon.handle([crownEv("eye_of_the_storm", "end", 0, [], 11)]);
  f.mon.handle([crownEv("black_coronation", "warn", 0, [], 12)]);
  f.run(0.6);
  f.view.crowns!.coronationUntil = f.view.time + 6;
  f.mon.handle([crownEv("black_coronation", "strike", 0, [1, 20, 21, 22, 23, 24], 12)]);
  f.run(0.5);
  f.mon.handle([crownEv("kings_return", "strike", 0, [20, 21], 13)]);
  f.mon.handle([crownEv("wardens_vigil", "strike", 0, [2], 14)]);
  f.run(0.4);
  f.mon.handle([legionEv([10, 11, 12, 13, 14, 15], [10, 11, 12, 13, 14])]);
  f.run(0.8);
  for (const p of ["stormblade", "infernal", "voidfang"] as AwakenablePath[]) {
    f.view.awaken = { charge: 3, stacks: new Map([[20, 4], [21, 2]]), holes: p === "voidfang" ? [{ pos: { x: 440, y: 100 }, until: f.view.time + 1.6 }] : [], a: { path: p, rank: 3, paired: true } };
    f.mon.handle([procEv(p, true)]);
    f.run(0.6);
  }
  f.mon.handle([crownEv("hall_of_blades", "end")]);
  f.mon.handle([crownEv("black_coronation", "end", 0, [], 12)]);
  f.run(3);
}

describe("the Monarch director: what each event stages", () => {
  it("a Reckoning is titled as its boss rises (the Sovereign and its tier), and the title leaves", () => {
    const f = field();
    f.mon.handle([{ type: "reckoning_start", defId: "storm_titan", tier: 2 }]);
    f.run(0.5);
    expect(f.mon.counters.titles).toBe(0);
    f.mon.handle([{ type: "boss_intro", id: 1, defId: "storm_titan" }]);
    expect(f.mon.counters.titles).toBe(1);
    const texts = f.screen.children[0]!.children.filter((c) => "text" in c).map((c) => (c as unknown as { text: string }).text);
    expect(texts).toEqual(["RECKONING", "II"]);
    f.run(0.6);
    expect(f.screen.children[0]!.visible).toBe(true);
    f.run(TITLE_LIFE);
    expect(f.screen.children[0]!.visible).toBe(false);
    // Joined late, without the boss's entrance: the title still shows.
    const g = field();
    g.mon.handle([{ type: "reckoning_start", defId: "mirror_knight", tier: 1 }]);
    g.run(2);
    expect(g.mon.counters.titles).toBe(1);
    // A boss's entrance outside a Reckoning is not titled.
    const h = field();
    h.mon.handle([{ type: "boss_intro", id: 1, defId: "mirror_knight" }]);
    h.run(1);
    expect(h.mon.counters.titles).toBe(0);
  });

  it("a stagger: the boss reels and its guard breaks, it stands open (ring, timer, glow) while the world says so, then closes", () => {
    const f = field();
    f.view.staggerUntil = 3;
    f.mon.handle([staggerEv()]);
    expect(f.labels).toContain("STAGGERED");
    f.run(0.1);
    // It reels away from the warrior (who stands to its left) and is lit.
    const md = f.director.mod(1);
    expect(md.dx).toBeGreaterThan(0);
    expect(md.white).toBeGreaterThan(0.1);
    f.run(1);
    expect(f.mon.shapes.pieces).toBeGreaterThanOrEqual(3);
    expect(f.director.mod(1).tintK).toBeGreaterThan(0);
    f.run(2.5);
    expect(f.mon.busy).toBe(false);
    f.step(1 / 30);
    expect(f.director.mods.get(1)?.tintK ?? 0).toBe(0);
    expect(f.shakes()).toBe(1);
    expect(f.budget.granted).toBe(1);
  });

  it("each Sovereign's guard breaks in its own language, in its own colour", () => {
    for (const id of SOVEREIGN_IDS) {
      const f = field();
      f.view.staggerUntil = 3;
      f.mon.handle([staggerEv(id)]);
      f.run(0.2);
      expect(f.mon.counters.staggers).toBe(1);
    }
    expect(new Set(SOVEREIGN_IDS.map((id) => STAGGER_LOOK[id].main)).size).toBe(3);
  });

  it("Hall of Blades: mirrors ring the warrior while it lasts; each mirror blow is a pale image's slash", () => {
    const f = field();
    f.mon.handle([crownEv("hall_of_blades", "warn")]);
    f.run(0.4);
    f.view.crowns!.hallUntil = f.view.time + 5;
    f.run(0.2);
    const mirrors = f.mon.shapes.pieces;
    expect(mirrors).toBeGreaterThanOrEqual(MONARCH_TIERS.full.mirrors);
    for (let i = 1; i <= 10; i++) {
      f.mon.handle([crownEv("hall_of_blades", "strike", i)]);
      f.step(1 / 30);
    }
    expect(f.mon.counters.mirrorBlows).toBe(10);
    // Never a ghost per blow: at most one image in each `imageEvery`.
    expect(f.director.kit.rigsLive).toBeLessThanOrEqual(Math.ceil((10 / 30) / MONARCH_TIERS.full.imageEvery) + 1);
    f.run(5);
    f.mon.handle([crownEv("hall_of_blades", "end")]);
    f.run(1);
    expect(f.mon.busy).toBe(false);
  });

  it("Black Coronation: the held foes kneel under a crown sigil; a boss never kneels; the army shines while it lasts", () => {
    const f = field();
    f.mon.handle([crownEv("black_coronation", "warn", 0, [], 12)]);
    f.run(0.6);
    f.view.crowns!.coronationUntil = f.view.time + 6;
    f.mon.handle([crownEv("black_coronation", "strike", 0, [1, 20, 21, 22], 12)]);
    f.run(0.3);
    expect(f.director.mod(20).kneel).toBe(true);
    expect(f.director.mod(22).kneel).toBe(true);
    expect(f.director.mod(1).kneel).toBe(false);
    expect(f.labels.some((l) => /ARMY \+25%/.test(l))).toBe(true);
    f.run(2);
    expect(f.director.mod(20).kneel).toBe(false);
    expect(f.mon.counters.kneels).toBe(1);
  });

  it("the Eye of the Storm, The King Returns and Warden's Vigil each stage their own moment", () => {
    const f = field();
    f.mon.handle([crownEv("eye_of_the_storm", "warn", 0, [], 11)]);
    f.run(0.5);
    for (let i = 1; i <= 3; i++) {
      f.mon.handle([crownEv("eye_of_the_storm", "strike", i, [1, 20], 11)]);
      f.run(0.5);
    }
    expect(f.mon.counters.volleys).toBe(3);
    f.mon.handle([crownEv("kings_return", "strike", 0, [20, 21], 13)]);
    expect(f.mon.counters.decrees).toBe(1);
    f.mon.handle([crownEv("wardens_vigil", "strike", 0, [2], 14)]);
    f.run(0.1);
    expect(f.director.mod(2).white).toBeGreaterThan(0.3);
    expect(f.labels).toContain("WARDEN'S VIGIL");
    expect(f.mon.counters.vigils).toBe(1);
  });

  it("the Legion Strike: every shadow blinks to the target and cuts with the warrior; named the first few times only", () => {
    for (const n of [1, 6]) {
      MonarchDirector.resetSession();
      const f = field();
      const ids = [10, 11, 12, 13, 14, 15].slice(0, n);
      f.mon.handle([legionEv(ids, ids.slice(0, Math.min(5, n)))]);
      f.step(1 / 30);
      // The blink: they leave where they stand...
      for (const id of ids) expect(f.director.mod(id).alpha).toBeLessThan(0.5);
      f.run(LEGION_BLINK);
      // ...and stand by the target, drawn there (their own figures, moved: no second figure made).
      for (const id of ids) {
        const md = f.director.mod(id);
        expect(md.alpha).toBe(1);
        expect(Math.abs(500 - (f.bodies.get(id)!.x + md.dx)), `shadow ${id} by the target`).toBeLessThan(120);
      }
      expect(f.director.kit.rigsLive).toBe(0);
      expect(f.mon.counters.legionImages).toBe(n);
      expect(f.budget.granted).toBe(1);
      f.run(LEGION_LIFE);
      expect(f.mon.busy).toBe(false);
      for (const id of ids) expect(f.director.mods.get(id)?.alpha ?? 1).toBe(1);
    }
    MonarchDirector.resetSession();
    const f = field();
    for (let k = 0; k < LEGION_NAMED + 2; k++) {
      f.mon.handle([legionEv([10, 15], [10])]);
      f.run(1.6);
    }
    const title = f.screen.children.find((c) => (c as unknown as { text?: string }).text === "LEGION STRIKE");
    expect(title).toBeDefined();
    expect(f.mon.counters.legions).toBe(LEGION_NAMED + 2);
  });

  it("the Legion's bodies are part of its show while they stand by the target (the clarity fade leaves them whole)", () => {
    const f = field();
    f.mon.handle([legionEv([10, 11, 12], [10])]);
    for (const id of [10, 11, 12]) expect(f.mon.involved(id)).toBe(true);
    expect(f.mon.involved(13)).toBe(false);
    f.run(LEGION_BLINK + 0.1);
    expect(f.mon.involved(11)).toBe(true);
    f.run(LEGION_LIFE);
    for (const id of [10, 11, 12]) expect(f.mon.involved(id)).toBe(false);
  });

  it("its banners (the Reckoning's card, the Legion Strike's name) say where they stand while they show, for the figures to keep out", () => {
    const f = field();
    const out: { x: number; y: number; hw: number; hh: number }[] = [];
    expect(f.mon.banners(out)).toBe(0);
    f.mon.handle([{ type: "reckoning_start", defId: "storm_titan", tier: 2 }]);
    f.mon.handle([{ type: "boss_intro", id: 1, defId: "storm_titan" }]);
    f.run(0.5);
    expect(f.mon.banners(out)).toBe(1);
    expect(out[0]!.x).toBeCloseTo(206, 0);
    expect(out[0]!.hw).toBeGreaterThan(100);
    f.mon.handle([legionEv([10, 11], [10])]);
    f.run(0.3);
    expect(f.mon.banners(out)).toBe(2);
    expect(out[1]!.hw).toBeCloseTo(206, 0);
    f.run(TITLE_LIFE + 0.5);
    expect(f.mon.banners(out)).toBe(0);
  });

  it("the awakened paths: their procs, the pairing's accent, the warrior's blows in the path's colour", () => {
    for (const p of ["stormblade", "infernal", "voidfang"] as AwakenablePath[]) {
      const f = field();
      f.view.awaken = { charge: 2, stacks: new Map([[20, 3]]), holes: [{ pos: { x: 440, y: 100 }, until: 1.6 }], a: { path: p, rank: 1, paired: false } };
      f.step(1 / 30);
      expect(f.mon.bladeSparks).toBe(PATH_LOOK[p].main);
      expect(f.mon.blade(0x123456)).toBe(PATH_LOOK[p].main);
      // His figure takes the colour too.
      expect(f.mon.dress(f.entities.get(2) as Combatant, playerSpec(p)).accent).toBe(PATH_LOOK[p].main);
      f.mon.handle([procEv(p), procEv(p, true)]);
      expect(f.mon.counters.procs).toBe(2);
      expect(f.mon.counters.paired).toBe(1);
      // Its standing marks: the storm's charge, the foes' burns, the singularity.
      f.run(0.3);
      expect(f.mon.shapes.pieces, p).toBeGreaterThan(0);
      const blow: GameEvent = { type: "hit", sourceId: 2, targetId: 20, amount: 10, crit: false, heavy: false, element: "physical", pos: { x: 420, y: 50 }, faction: "enemy", targetKind: "enemy" } as unknown as GameEvent;
      for (let i = 0; i < 10; i++) f.mon.handle([blow]);
      // Rate-limited: one blow's accent in its window, however many land.
      expect(f.mon.counters.blows).toBe(1);
    }
    const dormant = field();
    dormant.step(1 / 30);
    expect(dormant.mon.bladeSparks).toBe(-1);
    expect(dormant.mon.blade(0x123456)).toBe(0x123456);
  });

  it("a singularity's pull bends the foes in its reach (never a boss), and lets go when it closes", () => {
    const f = field();
    f.view.awaken = { charge: 0, stacks: new Map(), holes: [{ pos: { x: 440, y: 100 }, until: 1 }], a: { path: "voidfang", rank: 5, paired: false } };
    f.run(0.3);
    expect(Math.abs(f.director.mod(21).dx)).toBeGreaterThan(0);
    expect(f.director.mods.get(1)?.dx ?? 0).toBe(0);
    f.view.awaken.holes.length = 0;
    f.run(0.1);
    expect(f.director.mods.get(21)?.dx ?? 0).toBe(0);
  });
});

describe("the Monarch director's rules", () => {
  it("never writes to the world: the view and every body it reads are read-only and unchanged", () => {
    const frozen = <T extends object>(o: T): T =>
      new Proxy(o, {
        get: (t, k) => {
          const v = Reflect.get(t, k) as unknown;
          if (t instanceof Map && typeof v === "function") {
            if (k === "set" || k === "delete" || k === "clear") throw new Error(`the renderer called ${String(k)} on the world`);
            return (v as (...a: unknown[]) => unknown).bind(t);
          }
          return v !== null && typeof v === "object" ? frozen(v as object) : v;
        },
        set: (_t, k) => {
          throw new Error(`the renderer wrote ${String(k)} into the world`);
        },
        deleteProperty: (_t, k) => {
          throw new Error(`the renderer deleted ${String(k)} from the world`);
        },
        defineProperty: (_t, k) => {
          throw new Error(`the renderer defined ${String(k)} in the world`);
        },
      });
    const f = field();
    const read = f.host.entity;
    (f.host as { entity: MonarchHost["entity"] }).entity = (id) => {
      const e = read(id);
      return e ? frozen(e) : e;
    };
    (f.host as { view: MonarchHost["view"] }).view = () => frozen(f.view as unknown as MonarchView);
    const before = JSON.stringify([...f.entities]);
    expect(() => everything(f)).not.toThrow();
    expect(JSON.stringify([...f.entities])).toBe(before);
  });

  it("every flash goes through the budget (three a second at most, alpha capped, never red); none with reduced effects", () => {
    for (const reduced of [false, true]) {
      const f = field({ reduced });
      everything(f);
      // Everything big at once, over and over.
      for (let k = 0; k < 6; k++) {
        f.view.staggerUntil = f.view.time + 3;
        f.mon.handle([staggerEv(), legionEv([10, 11, 12], [10]), crownEv("wardens_vigil", "strike", 0, [2], 14), crownEv("black_coronation", "strike", 0, [20], 12)]);
        f.run(0.2);
      }
      expect(f.budget.worstPerWindow).toBeLessThanOrEqual(3);
      for (const a of f.asked) {
        expect(a.alpha).toBeLessThanOrEqual(FLASH_ALPHA_MAX);
        const { hue, sat } = hueSat(a.color);
        expect(sat <= 0.4 || (hue > 25 && hue < 335), a.color.toString(16)).toBe(true);
      }
      if (reduced) {
        expect(f.budget.granted).toBe(0);
        expect(f.shakes()).toBe(0);
        expect(f.stops()).toBe(0);
      } else {
        expect(f.budget.granted).toBeGreaterThan(0);
        expect(f.mon.counters.flashes).toBe(f.budget.granted);
      }
    }
  });

  it("reduced effects: the calmer version keeps every shape (the Legion's images and cuts, the stagger's ring) and bends no body", () => {
    const f = field({ reduced: true });
    f.view.staggerUntil = 3;
    f.mon.handle([staggerEv()]);
    f.run(0.1);
    expect(f.director.mods.get(1)?.dx ?? 0).toBe(0);
    f.run(0.5);
    expect(f.mon.shapes.pieces).toBeGreaterThan(0);
    f.mon.handle([legionEv([10, 11, 12, 13, 14, 15], [10])]);
    f.run(0.3);
    expect(f.mon.counters.legionImages).toBe(6);
    f.view.awaken = { charge: 0, stacks: new Map(), holes: [{ pos: { x: 440, y: 100 }, until: f.view.time + 1 }], a: { path: "voidfang", rank: 5, paired: false } };
    f.run(0.3);
    expect(f.director.mods.get(21)?.dx ?? 0).toBe(0);
  });

  it("the tiers draw fewer pieces, never other shapes; the crowned always cut as images", () => {
    for (let i = 1; i < QUALITY_ORDER.length; i++) {
      const lo = MONARCH_TIERS[QUALITY_ORDER[i - 1]!];
      const hi = MONARCH_TIERS[QUALITY_ORDER[i]!];
      for (const k of ["legionImages", "mirrors", "sigils", "stackFoes", "eyeArms"] as const) expect(hi[k], k).toBeGreaterThanOrEqual(lo[k]);
      for (const k of ["imageEvery", "blowEvery"] as const) expect(hi[k], k).toBeLessThanOrEqual(lo[k]);
    }
    const counts: Record<string, number> = {};
    for (const q of QUALITY_ORDER) {
      const f = field({ quality: q });
      f.mon.handle([legionEv([10, 11, 12, 13, 14, 15], [10])]);
      f.run(0.3);
      counts[q] = f.mon.counters.legionImages;
      const g = field({ quality: q });
      g.mon.handle([legionEv([10, 11, 12, 13, 14, 15], [10, 11, 12, 13, 14])]);
      g.run(0.3);
      expect(g.mon.counters.legionImages, `${q}: five crowned`).toBeGreaterThanOrEqual(5);
    }
    expect(counts.full).toBe(6);
    expect(counts.performance).toBe(MONARCH_TIERS.performance.legionImages);
  });

  it("builds its shapes once: a second Hall, stagger and singularity build nothing new", () => {
    const proto = GraphicsContext.prototype as unknown as { fill: (...a: unknown[]) => unknown; stroke: (...a: unknown[]) => unknown };
    const fill = proto.fill;
    const stroke = proto.stroke;
    let built = 0;
    proto.fill = function (this: unknown, ...a: unknown[]) {
      built += 1;
      return fill.apply(this, a);
    };
    proto.stroke = function (this: unknown, ...a: unknown[]) {
      built += 1;
      return stroke.apply(this, a);
    };
    try {
      const f = field();
      const round = (): number => {
        f.view.staggerUntil = f.view.time + 3;
        f.mon.handle([staggerEv(), crownEv("hall_of_blades", "warn")]);
        f.view.crowns!.hallUntil = f.view.time + 5;
        f.view.awaken = { charge: 0, stacks: new Map(), holes: [{ pos: { x: 440, y: 100 }, until: f.view.time + 3 }], a: { path: "voidfang", rank: 1, paired: false } };
        f.run(1.6);
        const before = built;
        f.run(1);
        return built - before;
      };
      round();
      f.run(6);
      const kept = f.mon.shapes.kept;
      expect(kept).toBeGreaterThan(0);
      expect(round(), "geometry built while it stands, the second time").toBe(0);
      expect(f.mon.shapes.kept).toBe(kept);
    } finally {
      proto.fill = fill;
      proto.stroke = stroke;
    }
  });

  it("hides what it does not draw: nothing transparent is left in the list to be batched", () => {
    const f = field();
    let transparent = 0;
    let shown = 0;
    const walk = (c: Container): void => {
      for (const ch of c.children) {
        if (!ch.visible) continue;
        if (ch.alpha <= 0.001 && ch.children.length === 0) transparent += 1;
        else shown += 1;
        walk(ch as Container);
      }
    };
    const update = f.mon.update.bind(f.mon);
    f.mon.update = (dt, real) => {
      update(dt, real);
      for (const l of [f.host.layers.ground, f.host.layers.fx]) walk(l);
    };
    everything(f);
    expect(shown).toBeGreaterThan(0);
    // Only the odd frame where a shape fades in from nothing or out to it.
    expect(transparent / shown).toBeLessThan(0.01);
  });

  it("is drawn in the army's slate and gold with the shadows' accents, and the paths' colours: never a threat's red", () => {
    const colours = [CROWN_GOLD, CROWN_LIGHT, ARMY_SLATE, ...Object.values(CROWN_ACCENT), ...Object.values(ABILITY_ACCENT), ...Object.values(PATH_LOOK).flatMap((l) => [l.main, l.hot, l.deep])];
    for (const c of colours) {
      const { hue, sat } = hueSat(c);
      expect(sat <= 0.4 || (hue > 25 && hue < 335), c.toString(16)).toBe(true);
    }
    // Three paths, three colours.
    expect(new Set(Object.values(PATH_LOOK).map((l) => l.main)).size).toBe(3);
  });
});

describe("the crowned forms", () => {
  it("all five crownable shadows wear the crowned form, a little larger at each crown; an uncrowned one is unchanged", () => {
    for (const id of CROWNABLE_IDS) {
      const base = summonSpec(id);
      expect(crownedSpec(base, 0)).toBe(base);
      let last = base.height;
      for (const c of [1, 2, 3] as const) {
        const s = crownedSpec(base, c);
        expect(s.crowned).toBe(c);
        expect(s.height).toBe(Math.round(base.height * CROWN_SCALE[c]));
        expect(s.height).toBeGreaterThanOrEqual(last);
        expect(s.glow).toBe(0xffd77a);
        last = s.height;
        const rig = new Rig(s);
        expect(rig.crownLevel).toBe(c);
        rig.animate("idle", 0, 0, 0.3, 1, false, 0, 0, 1 / 60);
        rig.setWhite(1);
        rig.setWhite(0);
        rig.destroy();
      }
      // Never more than a tenth larger: the warrior must not be hidden behind his crowned army.
      expect(last / base.height).toBeLessThanOrEqual(1.1);
    }
    expect(crownedSpec(summonSpec("husk_blade"), 4).crowned).toBe(3);
  });

  it("richer at crowns 2 and 3, and as few objects as can be: one more part at crown 1, two from crown 2", () => {
    for (const id of ["mirror_knight", "hollow_warden", "storm_titan"]) {
      const count = (spec: ReturnType<typeof summonSpec>) => {
        const rig = new Rig(spec);
        let parts = 0;
        let drawn = 0;
        const walk = (o: Container): void => {
          for (const ch of o.children) {
            const g = ch as unknown as { context?: GraphicsContext };
            if (g.context) {
              parts += 1;
              drawn += g.context.instructions.length;
            }
            walk(ch as Container);
          }
        };
        walk(rig.root);
        rig.destroy();
        return { parts, drawn };
      };
      const base = count(summonSpec(id));
      const [c1, c2, c3] = [1, 2, 3].map((c) => count(crownedSpec(summonSpec(id), c)));
      expect(c1!.parts - base.parts, id).toBe(1);
      expect(c2!.parts - base.parts, id).toBe(2);
      expect(c3!.parts - base.parts, id).toBe(2);
      expect(c2!.drawn).toBeGreaterThan(c1!.drawn);
      expect(c3!.drawn).toBeGreaterThan(c2!.drawn);
    }
  });

  it("the director dresses a crowned shadow in its crowned form, and leaves a temporary one alone", () => {
    const f = field();
    const knight = f.entities.get(10) as Combatant;
    expect(f.mon.dress(knight, summonSpec("mirror_knight")).crowned).toBe(1);
    const shade = f.entities.get(15) as Combatant;
    expect(f.mon.dress(shade, summonSpec("husk_blade")).crowned).toBeUndefined();
    const temp = { ...knight, summon: { ...(knight.summon as object), temporary: true } } as Combatant;
    expect(f.mon.dress(temp, summonSpec("mirror_knight")).crowned).toBeUndefined();
  });
});

describe("the Monarch update's sounds", () => {
  it("each moment has its voice: the toll by tier, a stagger per Sovereign, each crowned ability, the Legion Strike, each path", () => {
    const c = new SoundCues(() => 0.5);
    const names = (evs: GameEvent[]) => c.events(evs, 2).map((x) => x.name);
    expect(names([{ type: "reckoning_start", defId: "mirror_knight", tier: 1 }])).toEqual(["mon_reckoning"]);
    const r1 = c.events([{ type: "reckoning_start", defId: "mirror_knight", tier: 1 }], 2)[0]!.rate;
    const r3 = c.events([{ type: "reckoning_start", defId: "mirror_knight", tier: 3 }], 2)[0]!.rate;
    expect(r3).toBeLessThan(r1);
    const staggers = SOVEREIGN_IDS.map((id) => staggerCue(id).name);
    expect(new Set(staggers).size).toBe(3);
    expect(names([staggerEv("storm_titan")])).toEqual(["mon_stagger_storm"]);
    for (const a of Object.keys(CROWN_ABILITIES) as CrownAbilityId[]) {
      const step = a === "hall_of_blades" || a === "eye_of_the_storm" ? "warn" : "strike";
      expect(crownCue(a, step), a).not.toBeNull();
    }
    expect(crownCue("hall_of_blades", "strike")!.name).toBe("mon_mirror_cut");
    expect(names([legionEv([10], [10])])).toEqual(["mon_legion"]);
    expect(legionCue(6).volume).toBeGreaterThan(legionCue(1).volume);
    expect(legionCue(6).volume).toBeLessThanOrEqual(1);
    expect(new Set((["thunderhead", "sunfire", "event_horizon"] as const).map((r) => pathCue(r).name)).size).toBe(3);
    expect(names([procEv("infernal", true)])).toEqual(["path_sunfire", "path_paired"]);
  });

  it("the frequent ones (a mirror blow, a volley, a proc) hold their pitch; none of them slides above 150 Hz", () => {
    for (const n of ["mon_mirror_cut", "mon_volley", "path_thunder", "path_sunfire", "path_horizon", "path_paired"] as SfxName[]) expect(FREQUENT_SFX).toContain(n);
    for (const name of MONARCH_SFX) expect(glides(renderSfx(name)).filter((x) => Math.max(x.fromHz, x.toHz) >= 150), name).toEqual([]);
  }, 60_000);

  it("render within full scale; the Legion Strike is the loudest and longest of them", () => {
    const loud = (n: SfxName) => loudnessDb(renderSfx(n));
    for (const name of MONARCH_SFX) {
      const x = renderSfx(name);
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      expect(peak, name).toBeLessThanOrEqual(1);
    }
    // As they play (each at its cue's volume): the Legion Strike over every crowned ability and proc.
    const asPlayed = (n: SfxName, v: number) => loudnessDb(renderSfx(n), v);
    const legion = asPlayed("mon_legion", legionCue(1).volume);
    const others: [SfxName, number][] = [["mon_mirror_cut", crownCue("hall_of_blades", "strike")!.volume], ["mon_volley", crownCue("eye_of_the_storm", "strike")!.volume], ["mon_hall", crownCue("hall_of_blades", "warn")!.volume], ["mon_coronation", crownCue("black_coronation", "strike")!.volume], ["path_thunder", pathCue("thunderhead").volume], ["path_sunfire", pathCue("sunfire").volume], ["path_horizon", pathCue("event_horizon").volume]];
    for (const [n, v] of others) expect(legion, n).toBeGreaterThan(asPlayed(n, v));
    expect(loud("mon_legion")).toBeGreaterThan(loud("mon_hall"));
    expect(renderSfx("mon_legion").length).toBeGreaterThan(renderSfx("fury_final").length);
  }, 60_000);

  it("is budgeted: its frequent voices sit in their own categories, tighter under reduced effects", () => {
    expect(crownCue("hall_of_blades", "strike")!.category).toBe("monarch");
    expect(pathCue("sunfire").category).toBe("path");
    for (const cat of ["monarch", "path"] as const) {
      expect(BUDGETS[cat]).toBeDefined();
      expect(REDUCED_BUDGETS[cat]!.max).toBeLessThanOrEqual(BUDGETS[cat]!.max);
    }
    // The stagger and the oath's save are always heard.
    expect(staggerCue("void_queen").category).toBe("event");
    expect(crownCue("wardens_vigil", "strike")!.category).toBe("event");
  });
});

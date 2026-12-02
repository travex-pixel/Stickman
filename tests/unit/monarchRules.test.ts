import { describe, expect, it } from "vitest";
import { World, FIXED_DT } from "@/game/engine/World";
import { buildLoadout } from "@/game/progression/loadout";
import { createDefaultProfile, type Profile } from "@/game/progression/profile";
import type { GameEvent } from "@/game/engine/events";
import type { Combatant } from "@/game/entities/types";
import {
  AWAKEN_POWER,
  AWAKENINGS,
  CROWN,
  CROWN_ABILITIES,
  CROWN_MIGHT,
  CROWN_RULE,
  HORIZON,
  LEGION,
  RECKONING_STAGGER_MULT,
  RECKONING_STAGGER_SECONDS,
  RECKONING_TIER_DEFS,
  SUNFIRE,
  THUNDER,
  type AwakenablePath,
  type CrownableId,
} from "@/game/data/monarch";
import { awakeningRuleText, awakeningStepText, crownRuleText, crownStepText, legionStrikeReady, legionStrikeText, monarchDamageMult } from "@/game/progression/monarch";
import { profilePower } from "@/game/progression/stats";
import { RECKONING_HP_PER_DPS, RECKONING_STAGE, RECKONING_THREAT_SCALE, reckoningDps } from "@/game/bosses/reckoning";
import { forceMechanic, warriorBlow } from "@/game/bosses/sovereigns";
import { defenseMultiplier } from "@/game/combat/damage";
import { sovereignMight } from "@/game/summons/sovereignShadows";
import { legendMight } from "@/game/summons/crowns";
import { VOIDFANG_EXECUTE_THRESHOLD } from "@/game/progression/weaponPaths";

type Crown = Extract<GameEvent, { type: "crown_cast" }>;
type Proc = Extract<GameEvent, { type: "path_proc" }>;

/** A late-ish warrior with `defId` fielded at `crown` (AUTO on). */
function crowned(defId: string, crown: number, prep?: (p: Profile) => void): Profile {
  const p = createDefaultProfile(0);
  p.player.level = 120;
  p.player.autoCast = true;
  p.summons.firstSummonSeen = true;
  p.summons.collection.push({ instanceId: "c1", defId, level: 30, xp: 0, bond: 1, shards: 0, stars: 0, deployed: true, recruitedAt: 0, ...(crown ? { crown } : {}) });
  prep?.(p);
  return p;
}

function step(w: World, seconds: number, log: GameEvent[], each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    each?.();
    w.update(FIXED_DT);
    log.push(...w.drainEvents());
  }
}

/** Neither the warrior nor the army falls, and the boss outlasts the test. */
function endure(w: World): () => void {
  return () => {
    const b = w.boss;
    if (b) b.hp = b.stats.maxHp;
    w.player.hp = w.player.stats.maxHp;
    for (const s of w.summonEntities()) s.hp = s.stats.maxHp;
  };
}

const shadowOf = (w: World, defId: string) => w.summonEntities().find((e) => e.defId === defId && !e.summon?.temporary)!;

describe("the cards' numbers are the rules'", () => {
  it("each crown step's words carry its rule's numbers at that crown", () => {
    for (const id of ["mirror_knight", "storm_titan", "void_queen", "crownless_king", "hollow_warden"] as CrownableId[]) {
      for (const c of [1, 2, 3]) {
        const t = crownStepText(id, c);
        const r = CROWN_RULE[c]!;
        const want: Record<CrownableId, string> = {
          mirror_knight: `${Math.round(CROWN.hall.share * r * 100)}%`,
          storm_titan: `${+(CROWN.storm.power * r).toFixed(2)}× his blow`,
          void_queen: `+${Math.round(CROWN.coronation.bonus * r * 100)}%`,
          crownless_king: `+${Math.round(CROWN.king.court * r * 100)}% a shadow`,
          hollow_warden: `${Math.round(Math.min(0.9, CROWN.vigil.keep * r) * 100)}% of his health`,
        };
        expect(t, `${id} ${c}`).toContain(want[id]);
        expect(crownRuleText(id, c), `${id} ${c}`).toContain(want[id]);
        if (c > 1) {
          expect(t).toContain(`might ×${CROWN_MIGHT[c]}`);
          // A step reads what grew from what: "150% → 210%".
          expect(t).toContain("→");
        }
        // No doubled stop before the bracket ("image. (each...").
        expect(t).not.toMatch(/\. \(/);
      }
      expect(crownStepText(id, 4)).toBe("");
    }
    // The descriptions' own numbers.
    expect(CROWN_ABILITIES.hall_of_blades.description).toContain(`${CROWN.hall.time} s`);
    expect(CROWN_ABILITIES.eye_of_the_storm.description).toContain(`${CROWN.storm.time} s`);
    expect(CROWN.storm.every).toBe(0.5);
    expect(CROWN_ABILITIES.eye_of_the_storm.description).toContain("every half second");
    expect(CROWN_ABILITIES.black_coronation.description).toContain(`held for ${CROWN.coronation.hold} s`);
    expect(CROWN_ABILITIES.black_coronation.description).toContain(`for ${CROWN.coronation.time} s`);
    expect(legionStrikeText()).toContain(`${LEGION.power}× his blow each, a crowned one ${LEGION.crowned}×`);
  });

  it("each awakening rank's words carry its rule's numbers at that rank", () => {
    for (const path of ["stormblade", "infernal", "voidfang"] as AwakenablePath[]) {
      for (let r = 1; r <= 5; r++) {
        const t = awakeningStepText(path, r);
        const rule = awakeningRuleText(path, r);
        const k = AWAKEN_POWER[r]!;
        const n = (v: number) => `${+v.toFixed(2)}`;
        if (path === "stormblade") expect(rule).toContain(`every ${THUNDER.charge[r]} arcs a bolt of ${n(THUNDER.power * k)}× his blow, leaping to ${THUNDER.leaps} more`);
        if (path === "infernal") expect(rule).toContain(`at ${SUNFIRE.stacks[r]} burns an eruption of ${n(SUNFIRE.power * k)}× his blow`);
        if (path === "voidfang") expect(rule).toContain(`tears ${n(HORIZON.power * k)}× his blow every ${HORIZON.tick} s; a boss below ${HORIZON.bossBelow * 100}% opens one every ${HORIZON.bossEvery[r]} s`);
        // The step's words carry the rank's numbers (after any "→").
        expect(t).toContain(`${n(({ stormblade: THUNDER.power, infernal: SUNFIRE.power, voidfang: HORIZON.power } as const)[path] * k)}× his blow`);
        if (r === 1) expect(t).toContain(AWAKENINGS[path].pairing);
        else expect(t).toContain("→");
        expect(t).not.toMatch(/\. \(/);
      }
      expect(awakeningStepText(path, 6)).toBe("");
    }
  });
});

describe("crowned rules", () => {
  it("Hall of Blades: for its time, each blow the warrior lands is struck again at its share (more at crown 3)", () => {
    for (const c of [1, 3]) {
      const w = new World({ stage: 9, loadout: buildLoadout(crowned("mirror_knight", c)), seed: 7, mode: "boss" });
      const log: GameEvent[] = [];
      const keep = endure(w);
      step(w, 40, log, keep);
      const knight = shadowOf(w, "mirror_knight");
      const strikes = log.filter((e): e is Crown => e.type === "crown_cast" && e.ability === "hall_of_blades" && e.step === "strike");
      expect(strikes.length, `crown ${c}`).toBeGreaterThan(5);
      // Each mirror's blow follows a blow of his on the same foe, at the share.
      for (const s of strikes.slice(0, 10)) {
        const i = log.indexOf(s);
        const mine = log.slice(0, i).reverse().find((e): e is Extract<GameEvent, { type: "hit" }> => e.type === "hit" && e.sourceId === w.player.id)!;
        const echo = log.slice(i).find((e): e is Extract<GameEvent, { type: "hit" }> => e.type === "hit" && e.sourceId === knight.id)!;
        expect(echo.targetId).toBe(mine.targetId);
        expect(echo.amount / mine.amount).toBeCloseTo(CROWN.hall.share * CROWN_RULE[c]!, 1);
      }
      const warns = log.filter((e): e is Crown => e.type === "crown_cast" && e.ability === "hall_of_blades" && e.step === "warn");
      expect(warns.length).toBeLessThanOrEqual(Math.ceil(40 / CROWN_ABILITIES.hall_of_blades.cooldown) + 1);
    }
  });

  it("Eye of the Storm: a bolt every half second for its time on the strongest foes, the boss first", () => {
    const w = new World({ stage: 9, loadout: buildLoadout(crowned("storm_titan", 1)), seed: 7, mode: "boss" });
    const log: GameEvent[] = [];
    step(w, 30, log, endure(w));
    const warn = log.findIndex((e) => e.type === "crown_cast" && e.ability === "eye_of_the_storm" && e.step === "warn");
    expect(warn).toBeGreaterThanOrEqual(0);
    const cast = log.slice(warn);
    const end = cast.findIndex((e) => e.type === "crown_cast" && e.ability === "eye_of_the_storm" && e.step === "end");
    const strikes = cast.slice(0, end + 1).filter((e): e is Crown => e.type === "crown_cast" && e.ability === "eye_of_the_storm" && e.step === "strike");
    expect(strikes).toHaveLength(Math.round(CROWN.storm.time / CROWN.storm.every));
    expect(strikes.map((s) => s.index)).toEqual(strikes.map((_, i) => i + 1));
    for (const s of strikes) {
      expect(s.targetIds.length).toBeLessThanOrEqual(CROWN.storm.bolts);
      expect(s.targetIds).toContain(w.boss!.id);
    }
    // Each bolt: its power in the Titan's might (one power = one of the warrior's expected blows).
    const titan = shadowOf(w, "storm_titan");
    const bolt = cast.find((e): e is Extract<GameEvent, { type: "hit" }> => e.type === "hit" && e.sourceId === titan.id && e.targetId === w.boss!.id && e.element === "lightning" && !e.crit)!;
    const exp = CROWN.storm.power * titan.stats.attack * sovereignMight(w, titan) * defenseMultiplier(w.boss!.stats.defense);
    expect(bolt.amount / exp).toBeGreaterThan(0.85);
    expect(bolt.amount / exp).toBeLessThan(1.2);
  });

  it("Black Coronation: foes held (never the boss), and the army's blows land harder for its time", () => {
    const w = new World({ stage: 30, loadout: buildLoadout(crowned("void_queen", 3)), seed: 4, mode: "campaign" });
    const log: GameEvent[] = [];
    let seen = false;
    step(w, 60, log, () => {
      endure(w)();
      if (!seen && w.crowns && w.crowns.coronationUntil > w.time) {
        seen = true;
        expect(w.crowns.allyMult()).toBeCloseTo(1 + CROWN.coronation.bonus * CROWN_RULE[3]!, 6);
        expect(w.crowns.coronationUntil - w.time).toBeLessThanOrEqual(CROWN.coronation.time + 1e-6);
        for (const e of w.enemies()) if (e.kind !== "boss" && e.pos.x > 50 && e.pos.x < 590) expect(e.statuses.some((s) => s.kind === "stun")).toBe(true);
      }
    });
    expect(seen).toBe(true);
    expect(log.some((e) => e.type === "crown_cast" && e.ability === "black_coronation" && e.step === "end")).toBe(true);
  });

  it("The King Returns: crowned, Court grows by his crown and a second lane falls; he strikes with a Sovereign's might", () => {
    const prep = (p: Profile) => {
      for (const d of ["husk_blade", "bastion", "gravewalker"]) p.summons.collection.push({ instanceId: d, defId: d, level: 30, xp: 0, bond: 1, shards: 0, stars: 0, deployed: true, recruitedAt: 0 });
      p.skills.unlocked = ["c1", "c2", "c3"];
    };
    const plain = new World({ stage: 30, loadout: buildLoadout(crowned("crownless_king", 0, prep)), seed: 4, mode: "campaign" });
    const army = plain.summonEntities().length;
    expect(plain.courtBonus).toBeCloseTo(0.03 * (army - 1), 9);
    const w = new World({ stage: 30, loadout: buildLoadout(crowned("crownless_king", 2, prep)), seed: 4, mode: "campaign" });
    expect(w.courtBonus).toBeCloseTo(CROWN.king.court * CROWN_RULE[2]! * (army - 1), 9);
    const king = shadowOf(w, "crownless_king");
    expect(legendMight(w, king)).toBeCloseTo(Math.max(1, warriorBlow(w) / king.stats.attack) * CROWN_MIGHT[2]!, 6);
    const log: GameEvent[] = [];
    step(w, 90, log, endure(w));
    expect(log.filter((e) => e.type === "crown_cast" && e.ability === "kings_return" && e.step === "strike").length).toBeGreaterThan(0);
  });

  it("Warden's Vigil: once a fight a felling blow is taken; he keeps his share of health", () => {
    const w = new World({ stage: 9, loadout: buildLoadout(crowned("hollow_warden", 1)), seed: 7, mode: "boss" });
    const log: GameEvent[] = [];
    step(w, 4, log);
    const b = w.boss!;
    w.player.hp = 5;
    w.applyRawDamage(w.player, w.player.stats.maxHp, "void", b.id, false);
    log.push(...w.drainEvents());
    expect(w.player.dead).toBe(false);
    expect(w.player.hp).toBe(Math.round(w.player.stats.maxHp * CROWN.vigil.keep));
    expect(log.filter((e) => e.type === "crown_cast" && e.ability === "wardens_vigil" && e.step === "strike")).toHaveLength(1);
    w.applyRawDamage(w.player, w.player.stats.maxHp * 2, "void", b.id, false);
    expect(w.player.dead, "once a fight").toBe(true);
  });

  it("the Legion Strike: with a crowned shadow, the Fury's last cut is joined by every deployed shadow (sent before its hits)", () => {
    const prep = (p: Profile) => {
      p.summons.collection.push({ instanceId: "h", defId: "husk_blade", level: 30, xp: 0, bond: 1, shards: 0, stars: 0, deployed: true, recruitedAt: 0 });
      p.skills.unlocked = ["c1"];
    };
    const p = crowned("storm_titan", 1, prep);
    expect(legionStrikeReady(p)).toBe(true);
    const w = new World({ stage: 9, loadout: buildLoadout(p), seed: 7, mode: "boss" });
    const log: GameEvent[] = [];
    step(w, 4, log, endure(w));
    w.energy = 100;
    log.length = 0;
    step(w, 6, log, () => {
      endure(w)();
      if (!w.ultimate.active && w.energy >= 100) w.castAbility("ascendant_fury");
    });
    const i = log.findIndex((e) => e.type === "legion_strike");
    expect(i).toBeGreaterThanOrEqual(0);
    const ls = log[i] as Extract<GameEvent, { type: "legion_strike" }>;
    const army = w.summonEntities().filter((s) => !s.summon?.temporary);
    expect(ls.ids.sort()).toEqual(army.map((s) => s.id).sort());
    expect(ls.crowned).toEqual([shadowOf(w, "storm_titan").id]);
    const hits = log.slice(i + 1).filter((e): e is Extract<GameEvent, { type: "hit" }> => e.type === "hit" && e.targetId === ls.targetId && ls.ids.includes(e.sourceId));
    expect(new Set(hits.slice(0, army.length).map((h) => h.sourceId)).size).toBe(army.length);
    // Without a crown: no Legion Strike, and no crowned runtime at all.
    const q = crowned("storm_titan", 0, prep);
    expect(legionStrikeReady(q)).toBe(false);
    expect(new World({ stage: 9, loadout: buildLoadout(q), seed: 7, mode: "boss" }).crowns).toBeNull();
  });
});

describe("awakened paths", () => {
  const awake = (path: AwakenablePath, rank: number) => (p: Profile) => {
    p.player.weaponPath = path;
    p.player.awakening[path] = rank;
    // Strong enough to farm stage 30.
    p.player.statLevels = { attack: 120, maxHp: 200, attackSpeed: 20, critChance: 20, critDamage: 60, defense: 150 };
  };

  it("Thunderhead: a sky bolt every `charge` arcs, leaping on; Sunfire: an eruption at full stacks; path_proc before its hits", () => {
    for (const [path, rank] of [["stormblade", 1], ["stormblade", 5], ["infernal", 1], ["infernal", 5]] as const) {
      const w = new World({ stage: 30, loadout: buildLoadout(crowned("husk_blade", 0, awake(path, rank))), seed: 5, mode: "campaign" });
      expect(w.awaken).not.toBeNull();
      const log: GameEvent[] = [];
      step(w, 60, log, () => (w.player.hp = w.player.stats.maxHp));
      const procs = log.filter((e): e is Proc => e.type === "path_proc");
      expect(procs.length, `${path} ${rank}`).toBeGreaterThan(2);
      for (const pr of procs) {
        expect(pr.rule).toBe(AWAKENINGS[path].rule);
        expect(pr.paired).toBe(false);
        expect(pr.stacks).toBe(path === "stormblade" ? THUNDER.charge[rank] : SUNFIRE.stacks[rank]);
        const at = log.indexOf(pr);
        const first = log.slice(at).find((e) => e.type === "hit" && pr.targetIds.includes(e.targetId) && e.sourceId === w.player.id);
        expect(first, "its hits follow it").toBeDefined();
      }
    }
  });

  it("Sunfire's stacks on the fallen are swept out (a farming world lives for hours)", () => {
    const w = new World({ stage: 30, loadout: buildLoadout(crowned("husk_blade", 0, awake("infernal", 1))), seed: 5, mode: "campaign" });
    step(w, 1000, [], () => (w.player.hp = w.player.stats.maxHp));
    // (Without the sweep about 60% of the slain kept an entry: over 300 here.)
    expect(w.kills).toBeGreaterThan(500);
    expect(w.awaken!.stacks.size).toBeLessThanOrEqual(256);
  });

  it("Event Horizon: an execution opens a singularity; a boss is never executed but collapses one below half", () => {
    const w = new World({ stage: 30, loadout: buildLoadout(crowned("husk_blade", 0, awake("voidfang", 1))), seed: 5, mode: "campaign" });
    const log: GameEvent[] = [];
    step(w, 60, log, () => (w.player.hp = w.player.stats.maxHp));
    const procs = log.filter((e): e is Proc => e.type === "path_proc" && e.rule === "event_horizon");
    expect(procs.length).toBeGreaterThan(0);
    const b = new World({ stage: 9, loadout: buildLoadout(crowned("husk_blade", 0, awake("voidfang", 5))), seed: 5, mode: "boss" });
    const blog: GameEvent[] = [];
    step(b, 4, blog);
    const boss = b.boss!;
    // Deep below the execute threshold, with health enough that no blow fells it: the path never executes it.
    boss.stats.maxHp *= 1000;
    step(b, 3, blog, () => {
      if (!boss.dead) boss.hp = Math.max(boss.hp, boss.stats.maxHp * VOIDFANG_EXECUTE_THRESHOLD * 0.5);
      b.player.hp = b.player.stats.maxHp;
    });
    expect(boss.dead).toBe(false);
    expect(blog.some((e) => e.type === "path_proc" && e.rule === "event_horizon")).toBe(true);
  });

  it("pairings: Shadow Storm's blades throw arcs, King's Judgement erupts what it strikes, Void Collapse executes; `paired` says so", () => {
    for (const [path, sig] of [["stormblade", "shadow_storm"], ["infernal", "kings_judgement"], ["voidfang", "void_collapse"]] as const) {
      const p = crowned("husk_blade", 0, awake(path, 5));
      p.player.signatures.discovered = [sig];
      p.player.signatures.revealed = [sig];
      p.player.signatures.slots = [sig, null, null, null];
      p.player.signatures.ranks[sig] = 5;
      expect(buildLoadout(p).awakening).toEqual({ path, rank: 5, paired: true });
      const w = new World({ stage: 30, loadout: buildLoadout(p), seed: 5, mode: "campaign" });
      const log: GameEvent[] = [];
      step(w, 120, log, () => (w.player.hp = w.player.stats.maxHp));
      expect(log.some((e) => e.type === "path_proc" && e.paired), `${path} paired`).toBe(true);
    }
  });

  it("a dormant path (rank 0) or no path has no awakening at all", () => {
    expect(buildLoadout(crowned("husk_blade", 0, awake("infernal", 0))).awakening).toBeUndefined();
    expect(new World({ stage: 9, loadout: buildLoadout(crowned("husk_blade", 0)), seed: 1 }).awaken).toBeNull();
  });
});

describe("Reckonings", () => {
  it("the Sovereign is sized from the warrior: health from his damage over the tier's time, blows from his health", () => {
    for (const sov of ["mirror_knight", "storm_titan", "void_queen"] as const) {
      for (const tier of [1, 2, 3] as const) {
        const l = buildLoadout(crowned("husk_blade", 0, (p) => (p.player.level = 300)));
        const w = new World({ stage: RECKONING_STAGE[sov], loadout: l, seed: 3, mode: "reckoning", reckoning: { sovereign: sov, tier, crowns: 1 } });
        const log: GameEvent[] = [];
        step(w, 3.5, log);
        const b = w.boss!;
        expect(b.defId).toBe(sov);
        expect(b.stats.maxHp).toBe(Math.round(reckoningDps(l) * RECKONING_HP_PER_DPS * RECKONING_TIER_DEFS[tier].targetSeconds));
        expect(b.stats.attack * defenseMultiplier(l.stats.defense)).toBeCloseTo(RECKONING_TIER_DEFS[tier].threat * RECKONING_THREAT_SCALE[sov] * l.stats.maxHp, -1);
        expect(b.enemy!.eligible).toBe(false);
      }
    }
  });

  it("a warrior stronger mid-fight (gear put back on) faces a Sovereign grown to match, its share of health kept; never a smaller one", () => {
    const weak = buildLoadout(crowned("husk_blade", 0, (p) => (p.player.level = 300)));
    const strong = buildLoadout(crowned("husk_blade", 0, (p) => ((p.player.level = 300), (p.player.statLevels.attack = 200), (p.player.statLevels.maxHp = 200))));
    const w = new World({ stage: 66, loadout: weak, seed: 3, mode: "reckoning", reckoning: { sovereign: "mirror_knight", tier: 1, crowns: 1 } });
    step(w, 3.5, []);
    const b = w.boss!;
    const small = { hp: b.stats.maxHp, attack: b.stats.attack };
    b.hp = Math.round(b.stats.maxHp * 0.4);
    w.setLoadout(strong);
    expect(b.stats.maxHp).toBe(Math.round(reckoningDps(strong) * RECKONING_HP_PER_DPS * RECKONING_TIER_DEFS[1].targetSeconds));
    expect(b.stats.maxHp).toBeGreaterThan(small.hp * 2);
    expect(b.hp / b.stats.maxHp).toBeCloseTo(0.4, 4);
    expect(b.stats.attack).toBeGreaterThan(small.attack);
    const grown = { hp: b.stats.maxHp, attack: b.stats.attack };
    w.setLoadout(weak);
    expect({ hp: b.stats.maxHp, attack: b.stats.attack }).toEqual(grown);
  });

  it("an answer staggers the Sovereign: boss_stagger, stagger state, and blows land harder for its time; nothing of it outside a Reckoning", () => {
    const l = buildLoadout(crowned("husk_blade", 0, (p) => (p.player.level = 300)));
    const mk = (mode: "reckoning" | "boss") => new World({ stage: 90, loadout: l, seed: 3, mode, ...(mode === "reckoning" ? { reckoning: { sovereign: "void_queen" as const, tier: 1 as const, crowns: 1 } } : {}) });
    for (const mode of ["reckoning", "boss"] as const) {
      const w = mk(mode);
      const log: GameEvent[] = [];
      step(w, 4, log);
      const b = w.boss as Combatant;
      forceMechanic(w, b, "void_court");
      step(w, 1.2, log, () => (w.player.hp = w.player.stats.maxHp));
      // Cut the court down.
      for (const e of w.enemies()) if (e.enemy?.sovPart?.kind === "courtier") w.dealDamage(w.player, e, 1e9, "physical", false);
      log.push(...w.drainEvents());
      const st = log.find((e): e is Extract<GameEvent, { type: "boss_stagger" }> => e.type === "boss_stagger");
      if (mode === "boss") {
        expect(st).toBeUndefined();
        continue;
      }
      expect(st).toMatchObject({ id: b.id, defId: "void_queen", mech: "void_court", duration: RECKONING_STAGGER_SECONDS });
      expect(b.state).toBe("stagger");
      expect(w.staggerUntil - w.time).toBeCloseTo(RECKONING_STAGGER_SECONDS, 6);
      const hp = b.hp;
      w.applyRawDamage(b, 1000, "void", w.player.id, false);
      expect(hp - b.hp).toBeCloseTo(1000 * RECKONING_STAGGER_MULT, 0);
    }
  });
});

describe("Power counts crowns and awakening", () => {
  it("1 with neither; higher with a crowned shadow fielded and with the path awakened", () => {
    const p = crowned("void_queen", 0);
    expect(monarchDamageMult(p)).toBe(1);
    const base = profilePower(p);
    const q = crowned("void_queen", 2, (x) => {
      x.player.weaponPath = "infernal";
      x.player.awakening.infernal = 3;
    });
    expect(monarchDamageMult(q)).toBeGreaterThan(1.2);
    expect(profilePower(q)).toBeGreaterThan(base);
  });
});

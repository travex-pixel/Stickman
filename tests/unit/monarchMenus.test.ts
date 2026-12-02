import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { FIXED_DT, type World } from "@/game/engine/World";
import { createDefaultProfile, PROFILE_VERSION, type Profile } from "@/game/progression/profile";
import { EQUIP_SLOTS, type UpgradeableStat } from "@/game/data/ids";
import { SKILLS } from "@/game/data/skills";
import { AWAKENING_COSTS, AWAKENING_UNLOCK_STAGE, CROWN_COSTS, RECKONING_DAILY_KEYS, RECKONING_STAGGER_MULT, RECKONING_STAGGER_SECONDS, RECKONING_TIER_DEFS, RECKONING_TIERS } from "@/game/data/monarch";
import { SOVEREIGN_IDS } from "@/game/data/sovereigns";
import { canAwaken, canCrown, canStartReckoning, monarchDamageMult, reckoningViews } from "@/game/progression/monarch";
import { powerBreakdown } from "@/game/progression/power";
import { nextGoal } from "@/game/progression/milestones";
import { buyMaxPreview, buyMaxStat, enhanceAll, enhanceAllPreview, upgradeItemOnce, upgradeStat } from "@/game/progression/upgrades";
import { EQUIPMENT_LEVEL_CAP, equipmentUpgradeCost, generateItem } from "@/game/economy/loot";
import { claimEssence } from "@/game/summons/recruitment";
import { Rng } from "@/game/engine/rng";
import { againButton, awakeningLine, fightButton, keyLine, monarchParts, powerRows, shortReason, staggerLine, tierCellLine, whereToBind } from "@/components/monarch/rules";
import { runMigrations } from "@/persistence/migrations";
import { sanitizeProfile } from "@/persistence/SaveSchema";

const OWNER = process.env.OWNER_SAVE ?? "/tmp/claude-0/-home-user-Stickman/d341d354-1307-54b4-989e-f41b5481c3b2/scratchpad/sig/review/owner-v14.json";

function bind(p: Profile, defId: string, deployed = false): string {
  const id = `${defId}-${p.summons.collection.length}`;
  p.summons.collection.push({ instanceId: id, defId, level: 40, xp: 0, bond: 10, shards: 0, stars: 0, deployed, recruitedAt: 1 });
  return id;
}

/** A level-570 veteran at stage 84 with every seal learned (as the owner's save, the path chosen). */
function veteran(): Profile {
  const p = createDefaultProfile();
  p.tutorial.finished = true;
  p.player.level = 570;
  p.player.rank = 5;
  p.ascension.count = 1;
  p.ascension.bestEver = 84;
  p.progress.bestStage = 84;
  p.progress.currentStage = 84;
  p.skills.unlocked = SKILLS.map((s) => s.id);
  p.player.skillPoints = 0;
  p.player.weaponPath = "stormblade";
  p.player.signatures.discovered = ["void_collapse", "shadow_storm", "death_parade", "time_fracture", "legion_awakening", "abyssal_devourer", "kings_judgement", "sovereign_awakening"];
  for (const id of ["husk_blade", "ashborn_bulwark", "veilshot", "gravewalker", "bastion", "rift_caller"]) claimEssence(p, id);
  return p;
}

describe("the Reckoning list: each tier cell says what the rule says", () => {
  it("open, cleared, best and why not, for every Sovereign and tier", () => {
    const p = veteran();
    bind(p, "mirror_knight");
    bind(p, "storm_titan");
    p.modes.reckoning.mirror_knight = { cleared: 1, best: [71.4, 0, 0] };
    for (const keys of [3, 0]) {
      p.modes.keys.reckoning = keys;
      for (const v of reckoningViews(p)) {
        for (const t of v.tiers) {
          const rule = canStartReckoning(p, v.sovereign, t.tier);
          expect(t.open.ok, `${v.sovereign} ${t.tier} keys ${keys}`).toBe(rule.ok);
          expect(t.crowns).toBe(t.cleared ? RECKONING_TIER_DEFS[t.tier].repeatCrowns : RECKONING_TIER_DEFS[t.tier].firstClearCrowns);
          const line = tierCellLine(t);
          if (t.best > 0 && (rule.ok || /^Keys/.test(rule.reason))) expect(line).toBe(`Best ${t.best.toFixed(1)} s`);
          else expect(line).toBe(rule.ok ? "Open" : shortReason(rule.reason));
        }
      }
    }
    const knight = reckoningViews(p).find((v) => v.sovereign === "mirror_knight")!;
    p.modes.keys.reckoning = 0;
    expect(tierCellLine(reckoningViews(p).find((v) => v.sovereign === "mirror_knight")!.tiers[0]!)).toBe("Best 71.4 s");
    expect(tierCellLine(knight.tiers[2]!)).toBe("Clear II first");
    expect(tierCellLine(reckoningViews(p).find((v) => v.sovereign === "void_queen")!.tiers[0]!)).toBe("Bind it first");
  });

  it("an unbound Sovereign says where to find it", () => {
    const p = veteran();
    expect(whereToBind(p, "mirror_knight")).toBe("Beat stage 66 and bind the Mirror Knight");
    expect(whereToBind(p, "void_queen")).toBe("Beat stage 90 and bind the Void Queen");
    p.progress.killsByEnemy.storm_titan = 1;
    expect(whereToBind(p, "storm_titan")).toMatch(/^Beaten, never bound/);
  });
});

describe("the Reckoning card", () => {
  it("says the stagger and the key from the tuned numbers", () => {
    expect(staggerLine()).toBe(`Answer a mechanic and it staggers: ×${RECKONING_STAGGER_MULT} damage for ${RECKONING_STAGGER_SECONDS} s.`);
    expect(keyLine(true, 0)).toMatch(/no key/);
    expect(keyLine(false, 2)).toBe(`A win spends 1 of your 2 keys left (${RECKONING_DAILY_KEYS} a day). A loss spends none.`);
    expect(keyLine(false, 0)).toMatch(/No keys left today/);
  });

  it("enables FIGHT exactly when the rule does, and only while farming and on his feet", () => {
    const p = veteran();
    bind(p, "mirror_knight");
    for (const sov of SOVEREIGN_IDS) {
      for (const tier of RECKONING_TIERS) {
        for (const farming of [true, false]) {
          for (const alive of [true, false]) {
            const b = fightButton(p, sov, tier, { farming, alive });
            const rule = canStartReckoning(p, sov, tier);
            expect(b.enabled).toBe(rule.ok && farming && alive);
            if (!rule.ok) expect(b.label).toBe(rule.reason);
          }
        }
      }
    }
    expect(fightButton(p, "mirror_knight", 1, { farming: true, alive: true })).toEqual({ enabled: true, label: "Fight" });
  });

  it("the result card offers the next tier after a first clear, else the same tier, free until cleared", () => {
    const p = veteran();
    bind(p, "mirror_knight");
    p.modes.reckoning.mirror_knight.cleared = 1;
    const base = { sovereign: "mirror_knight" as const, seconds: 70, best: 70, newBest: true, crowns: 6, keySpent: false };
    expect(againButton(p, { ...base, tier: 1, won: true, unlocked: 2 })).toEqual({ tier: 2, enabled: true, label: "Next: Reckoning II", short: "Next: tier II" });
    expect(againButton(p, { ...base, tier: 2, won: false, crowns: 0, unlocked: null })).toEqual({ tier: 2, enabled: true, label: "Again · free" });
    p.modes.keys.reckoning = 2;
    expect(againButton(p, { ...base, tier: 1, won: true, keySpent: true, unlocked: null })).toEqual({ tier: 1, enabled: true, label: "Again · 2 keys" });
    p.modes.keys.reckoning = 0;
    expect(againButton(p, { ...base, tier: 1, won: true, keySpent: true, unlocked: null })).toEqual({ tier: 1, enabled: false, label: "Keys refill tomorrow" });
  });
});

describe("the controller's Reckoning flow for the menus", () => {
  async function controller() {
    const { GameController } = await import("@/game/GameController");
    const c = new GameController();
    const p = c.profile;
    p.tutorial.finished = true;
    p.player.level = 600;
    p.player.statLevels = { attack: 900, maxHp: 900, attackSpeed: 40, critChance: 60, critDamage: 400, defense: 600 };
    p.summons.firstSummonSeen = true;
    p.progress.bestStage = 70;
    p.progress.currentStage = 70;
    for (const [i, d] of ["bastion", "ashborn_bulwark", "gravewalker", "rift_caller", "hollow_warden"].entries()) p.summons.collection.push({ instanceId: `a${i}`, defId: d, level: 40, xp: 0, bond: 10, shards: 0, stars: 3, deployed: true, recruitedAt: 1 });
    p.skills.unlocked = ["c1", "c2", "c3"];
    p.player.rank = 5;
    p.player.autoCast = true;
    p.player.abilityRanks = { arc_slash: 4, thunder_strike: 4, void_nova: 4, soul_burst: 4, ascendant_fury: 4 };
    c.refreshKeys();
    c.startRun(70, "campaign");
    return c;
  }

  it("lists Reckonings once a Sovereign is bound; the row opens the list, a tier its card; nothing starts one but FIGHT", async () => {
    const c = await controller();
    expect(c.modeAvailability("reckoning")).toEqual({ ok: false, reason: "Bind a Sovereign first" });
    bind(c.profile, "mirror_knight");
    expect(c.modeAvailability("reckoning").ok).toBe(true);
    expect(c.startMode("reckoning")).toBe(false);
    expect(c.uiStore.get().modal).toEqual({ kind: "reckoning_pick" });
    expect(c.world!.mode).toBe("campaign");
    c.openReckoning("mirror_knight", 1);
    expect(c.uiStore.get().modal).toEqual({ kind: "reckoning_ready", sovereign: "mirror_knight", tier: 1 });
    expect(c.world!.mode).toBe("campaign");
    expect(c.startReckoning("mirror_knight", 1)).toBe(true);
    expect(c.world!.mode).toBe("reckoning");
    expect(c.uiStore.get().modal?.kind ?? null).not.toBe("reckoning_ready");
  });

  it("the result card's Next tier starts the next tier from the finished fight (a tap), and its phase-two line names the Sovereign", async () => {
    const { phaseTwoLine } = await import("@/game/GameController");
    expect(phaseTwoLine("mirror_knight")).toBe("The Mirror Knight rises again. Phase two: Mirror Split.");
    expect(phaseTwoLine("void_queen")).not.toMatch(/Warden/);
    expect(phaseTwoLine("hollow_warden")).toBe("The Warden remembers its oath. Phase two.");
    const c = await controller();
    bind(c.profile, "mirror_knight");
    expect(c.startReckoning("mirror_knight", 1)).toBe(true);
    const toasts: string[] = [];
    const w = c.world as World;
    for (let i = 0; i < 400 / FIXED_DT; i++) {
      if (w.boss) w.boss.stats.attack = 1;
      (c as unknown as { simulate(dt: number): void }).simulate(FIXED_DT);
      for (const t of c.uiStore.get().toasts) if (!toasts.includes(t.text)) toasts.push(t.text);
      const m = c.uiStore.get().modal;
      if (m?.kind === "mode_result") break;
    }
    const m = c.uiStore.get().modal;
    expect(m?.kind).toBe("mode_result");
    const rk = m?.kind === "mode_result" ? m.reckoning! : null;
    expect(rk).toMatchObject({ won: true, tier: 1, unlocked: 2 });
    expect(toasts.some((t) => /Warden remembers/.test(t)), toasts.join(" | ")).toBe(false);
    const again = againButton(c.profile, rk!);
    expect(again).toMatchObject({ tier: 2, enabled: true });
    expect(c.startReckoning("mirror_knight", again.tier)).toBe(true);
    expect(c.world!.reckoning).toMatchObject({ sovereign: "mirror_knight", tier: 2 });
    expect(c.uiStore.get().modal?.kind ?? null).not.toBe("mode_result");
  }, 120_000);
});

describe("crowning, awakening and the Power rows", () => {
  it("the crown goal, the button and the rule agree; crowning says so", async () => {
    const { GameController } = await import("@/game/GameController");
    const c = new GameController();
    const p = c.profile;
    Object.assign(p, veteran());
    const knight = bind(p, "mirror_knight", true);
    p.player.crowns = CROWN_COSTS[0]! - 1;
    expect(canCrown(p, knight).ok).toBe(false);
    expect(nextGoal(p).id).not.toBe("crown");
    p.player.crowns = CROWN_COSTS[0]!;
    expect(canCrown(p, knight).ok).toBe(true);
    expect(nextGoal(p)).toMatchObject({ id: "crown", go: "crown", ref: knight, text: "Crown the Mirror Knight: Hall of Blades" });
    const said: string[] = [];
    const toast = c.toast.bind(c);
    c.toast = (text, ...rest) => (said.push(text), toast(text, ...rest));
    expect(c.crownShadow(knight)).toBe(true);
    expect(p.summons.collection.find((s) => s.instanceId === knight)!.crown).toBe(1);
    expect(said).toContain("The Mirror Knight is crowned: Hall of Blades");
    p.player.crowns = CROWN_COSTS[1]!;
    expect(c.crownShadow(knight)).toBe(true);
    expect(said).toContain("The Mirror Knight: crown II");
    expect(p.player.crowns).toBe(0);
    expect(c.crownShadow(knight), "no Crowns left").toBe(false);
  });

  it("the awakening card's line follows the rule: what opens it, the cost, ready, done", () => {
    const p = veteran();
    p.ascension.bestEver = AWAKENING_UNLOCK_STAGE - 1;
    p.progress.bestStage = AWAKENING_UNLOCK_STAGE - 1;
    p.player.riftCores = 99;
    expect(canAwaken(p).ok).toBe(false);
    expect(awakeningLine(p)).toBe(`Opens at stage ${AWAKENING_UNLOCK_STAGE}: Rift Cores awaken it`);
    p.progress.bestStage = 84;
    p.player.riftCores = AWAKENING_COSTS[0]! - 1;
    expect(awakeningLine(p)).toBe(`Rank I next · ${AWAKENING_COSTS[0]} Rift Cores · you have ${AWAKENING_COSTS[0]! - 1}`);
    p.player.riftCores = AWAKENING_COSTS[0]!;
    expect(canAwaken(p).ok).toBe(true);
    expect(awakeningLine(p)).toMatch(/ready$/);
    p.player.awakening.stormblade = 5;
    expect(awakeningLine(p)).toBe("Fully awakened · Thunderhead");
  });

  it("splits the monarch row into crowned shadows and awakening, adding up to it exactly", () => {
    const p = veteran();
    const k = bind(p, "mirror_knight", true);
    p.summons.collection.find((s) => s.instanceId === k)!.crown = 2;
    p.player.awakening.stormblade = 3;
    const m = monarchParts(p);
    expect(m.crowned * m.awakening).toBeCloseTo(monarchDamageMult(p), 12);
    const b = powerBreakdown(p);
    const monarch = b.rows.find((r) => r.source === "monarch")!;
    expect(monarch.share).toBeGreaterThan(0);
    const rows = powerRows(p, b.rows);
    expect(rows.some((r) => (r.source as string) === "monarch")).toBe(false);
    const crowned = rows.find((r) => r.source === "crowned")!;
    const awakening = rows.find((r) => r.source === "awakening")!;
    expect(crowned.share + awakening.share).toBeCloseTo(monarch.share, 12);
    expect(crowned.share / awakening.share).toBeCloseTo(Math.log(m.crowned) / Math.log(m.awakening), 9);
    // Nothing crowned or awakened: both rows are idle.
    const q = veteran();
    const idle = powerRows(q, powerBreakdown(q).rows);
    expect(idle.find((r) => r.source === "crowned")!.share).toBe(0);
    expect(idle.find((r) => r.source === "awakening")!.share).toBe(0);
  });
});

describe("Buy max and Enhance all equal buying one at a time", () => {
  const STATS: UpgradeableStat[] = ["attack", "maxHp", "defense", "attackSpeed", "critChance", "critDamage"];

  it("Buy max buys the levels a hold would, at the same prices, and its preview says so", () => {
    for (const gold of [0, 50, 5_000, 2_000_000, 3e8]) {
      for (const stat of STATS) {
        const a = veteran();
        a.player.gold = gold;
        a.player.statLevels = { attack: 90, maxHp: 90, attackSpeed: 30, critChance: 40, critDamage: 90, defense: 90 };
        const b = structuredClone(a);
        const preview = buyMaxPreview(a, stat);
        expect(a.player.gold, "the preview spends nothing").toBe(gold);
        const max = buyMaxStat(a, stat);
        let levels = 0;
        let cost = 0;
        for (;;) {
          const r = upgradeStat(b, stat);
          if (!r.ok) break;
          levels += 1;
          cost += r.cost!;
        }
        expect(max).toEqual({ levels, cost });
        expect(preview).toEqual(max);
        expect(a.player.gold).toBe(b.player.gold);
        expect(a.player.statLevels).toEqual(b.player.statLevels);
      }
    }
  });

  it("through the controller: one tap, the same gold and levels, and the same count toward objectives", async () => {
    const { GameController } = await import("@/game/GameController");
    const make = () => {
      const c = new GameController();
      Object.assign(c.profile, veteran());
      c.profile.player.gold = 4_000_000;
      c.profile.player.statLevels = { attack: 90, maxHp: 90, attackSpeed: 30, critChance: 40, critDamage: 90, defense: 90 };
      return c;
    };
    const a = make();
    const b = make();
    const res = a.buyMaxStat("attack");
    expect(res.levels).toBeGreaterThan(5);
    let n = 0;
    while (b.upgradeStat("attack").ok) n += 1;
    expect(n).toBe(res.levels);
    expect(a.profile.player.gold).toBe(b.profile.player.gold);
    expect(a.profile.player.statLevels).toEqual(b.profile.player.statLevels);
    expect(a.profile.objectives).toEqual(b.profile.objectives);
    // Nothing affordable: nothing bought; the single buy is still there.
    expect(a.buyMaxStat("attack").levels).toBe(0);
  });

  function geared(gold: number): Profile {
    const p = veteran();
    const rng = new Rng(7);
    p.equipment.inventory = [];
    p.equipment.equipped = {};
    for (const [i, slot] of EQUIP_SLOTS.entries()) {
      const item = generateItem(rng, 84, slot === "relic" ? "legendary" : i % 2 ? "epic" : "legendary", slot);
      item.level = 1 + i * 3;
      p.equipment.inventory.push(item);
      p.equipment.equipped[slot] = item.uid;
    }
    // A stronger piece in the bag is never touched.
    const spare = generateItem(rng, 84, "legendary", "weapon");
    p.equipment.inventory.push(spare);
    p.player.gold = gold;
    return p;
  }

  it("Enhance all is single upgrades, the cheapest next level first, on worn items only", () => {
    for (const gold of [0, 1_000, 40_000, 250_000, 5e8]) {
      const a = geared(gold);
      const b = structuredClone(a);
      const preview = enhanceAllPreview(a);
      expect(a.player.gold).toBe(gold);
      const res = enhanceAll(a);
      expect(preview).toEqual(res);
      // The same, by hand: the cheapest worn level each time, one upgrade at a time.
      const worn = EQUIP_SLOTS.map((s) => b.equipment.inventory.find((i) => i.uid === b.equipment.equipped[s])!);
      let levels = 0;
      for (;;) {
        const open = worn.filter((i) => i.level < EQUIPMENT_LEVEL_CAP).sort((x, y) => equipmentUpgradeCost(x) - equipmentUpgradeCost(y));
        if (!open.length || upgradeItemOnce(b, open[0]!.uid) === null) break;
        levels += 1;
      }
      expect(res.levels).toBe(levels);
      expect(a.player.gold).toBe(b.player.gold);
      expect(a.equipment.inventory.map((i) => i.level)).toEqual(b.equipment.inventory.map((i) => i.level));
      expect(gold - a.player.gold).toBe(res.cost);
      // The bag's spare is never enhanced.
      expect(a.equipment.inventory.at(-1)!.level).toBe(b.equipment.inventory.at(-1)!.level);
    }
    const rich = geared(5e8);
    expect(enhanceAll(rich).items.every((i) => i.to === EQUIPMENT_LEVEL_CAP)).toBe(true);
  });

  it("through the controller, Enhance all matches the gear panel's single Upgrade, gold and levels and objectives", async () => {
    const { GameController } = await import("@/game/GameController");
    const make = () => {
      const c = new GameController();
      Object.assign(c.profile, geared(300_000));
      return c;
    };
    const a = make();
    const b = make();
    const res = a.enhanceAll();
    expect(res.levels).toBeGreaterThan(10);
    const worn = () => EQUIP_SLOTS.map((s) => b.profile.equipment.inventory.find((i) => i.uid === b.profile.equipment.equipped[s])!);
    for (;;) {
      const open = worn().filter((i) => i.level < EQUIPMENT_LEVEL_CAP).sort((x, y) => equipmentUpgradeCost(x) - equipmentUpgradeCost(y));
      if (!open.length || !b.upgradeItem(open[0]!.uid)) break;
    }
    // The single Upgrade leaves the after-purchase checks (achievements and their rewards) to the next
    // progression; Enhance all runs them once at the end. Run them for the hand-made side too.
    (b as unknown as { afterProgression(): void }).afterProgression();
    expect(a.profile.player.gold).toBe(b.profile.player.gold);
    expect(a.profile.equipment.inventory.map((i) => i.level)).toEqual(b.profile.equipment.inventory.map((i) => i.level));
    expect(a.profile.objectives).toEqual(b.profile.objectives);
  });

  it("on the owner's save: six legendary pieces at +1 go to +30 for about half a million gold", () => {
    if (!existsSync(OWNER)) return;
    const { raw } = runMigrations(JSON.parse(readFileSync(OWNER, "utf8")), PROFILE_VERSION);
    const p = sanitizeProfile(raw).profile;
    p.player.gold = 3e8;
    const res = enhanceAll(p);
    expect(res.items.length).toBe(6);
    expect(res.levels).toBe(6 * (EQUIPMENT_LEVEL_CAP - 1));
    expect(res.cost).toBeGreaterThan(400_000);
    expect(res.cost).toBeLessThan(600_000);
  });
});

describe("the Next line's veteran goals for the Monarch update", () => {
  it("in order: a crown, an awakening rank, a Reckoning's first clear, then signature skills and the rest, a repeat before the next gate", () => {
    const p = veteran();
    // Every signature found: the line falls through to the gate ahead.
    expect(nextGoal(p).id).toBe("next_gate");
    const knight = bind(p, "mirror_knight", true);
    // A bound Sovereign opens a first clear.
    const first = nextGoal(p);
    expect(first).toMatchObject({ id: "reckoning_first", go: "reckoning", ref: "mirror_knight:1" });
    expect(first.text).toBe(`Reckoning I with the Mirror Knight: ${RECKONING_TIER_DEFS[1].firstClearCrowns} Crowns`);
    // Rift Cores for a rank come before it.
    p.player.riftCores = AWAKENING_COSTS[0]!;
    expect(nextGoal(p)).toMatchObject({ id: "awaken", go: "awaken", text: `Awaken Stormblade to rank I (${AWAKENING_COSTS[0]} Rift Cores)` });
    // Crowns for a crown come first of the three.
    p.player.crowns = CROWN_COSTS[0]!;
    expect(nextGoal(p)).toMatchObject({ id: "crown", ref: knight });
    p.player.crowns = 0;
    p.player.riftCores = 0;
    // Every tier cleared, keys left: the best repeat, after the day's other chores, before the gate.
    p.modes.reckoning.mirror_knight = { cleared: 3, best: [60, 70, 80] };
    expect(nextGoal(p)).toMatchObject({ id: "reckoning", ref: "mirror_knight:3", text: `Reckoning III with the Mirror Knight: ${RECKONING_TIER_DEFS[3].repeatCrowns} Crowns` });
    p.modes.keys.reckoning = 0;
    expect(nextGoal(p).id).toBe("next_gate");
    // A waiting boss still comes before all of it.
    p.player.crowns = 99;
    p.progress.bossGate = 87;
    expect(nextGoal(p).id).toBe("gate");
  });

  it("a signature skill to find waits behind a crown, but ahead of a repeat Reckoning", () => {
    const p = veteran();
    p.player.signatures.discovered = ["void_collapse"];
    const knight = bind(p, "mirror_knight", true);
    p.modes.reckoning.mirror_knight = { cleared: 3, best: [60, 70, 80] };
    expect(nextGoal(p).id).toBe("signature");
    p.player.crowns = CROWN_COSTS[0]!;
    expect(nextGoal(p)).toMatchObject({ id: "crown", ref: knight });
  });
});

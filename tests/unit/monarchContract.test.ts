import { describe, expect, it } from "vitest";
import { sanitizeProfile, MAX_DEPLOY_SLOTS } from "@/persistence/SaveSchema";
import { runMigrations } from "@/persistence/migrations";
import { createDefaultProfile, PROFILE_VERSION, type SummonInstance } from "@/game/progression/profile";
import { computeModifiers } from "@/game/progression/stats";
import { SUMMONS } from "@/game/data/summons";
import { AWAKENING_COSTS, CROWNABLE_IDS, CROWN_ABILITIES, CROWN_COSTS, AWAKENINGS, crownAbilityFor } from "@/game/data/monarch";
import { awakenPath, canAwaken, canCrown, canStartReckoning, crownShadow, reckoningViews } from "@/game/progression/monarch";

const shadow = (defId: string, deployed: boolean, extra: Partial<SummonInstance> = {}): SummonInstance => ({ instanceId: `${defId}-1`, defId, level: 40, xp: 0, bond: 10, shards: 0, stars: 3, deployed, recruitedAt: 1, ...extra });

describe("the Monarch contract (save v16)", () => {
  it("a v15 save migrates to v16 with every new field at its default", () => {
    const old = createDefaultProfile() as unknown as Record<string, unknown>;
    old.version = 15;
    const player = old.player as Record<string, unknown>;
    delete player.crowns;
    delete player.awakening;
    const modes = old.modes as Record<string, unknown>;
    delete modes.reckoning;
    delete (modes.keys as Record<string, unknown>).reckoning;
    delete (old.tutorial as Record<string, unknown>).tipsSeen;
    const settings = old.settings as Record<string, unknown>;
    delete settings.damageNumbers;
    delete settings.autoBind;
    delete settings.showFps;
    const { raw, migrated } = runMigrations(old, PROFILE_VERSION);
    expect(migrated).toBe(true);
    const { profile } = sanitizeProfile(raw);
    expect(profile.version).toBe(16);
    expect(profile.player.crowns).toBe(0);
    expect(profile.player.awakening).toEqual({ stormblade: 0, infernal: 0, voidfang: 0 });
    expect(profile.modes.keys.reckoning).toBe(3);
    expect(profile.modes.reckoning.mirror_knight).toEqual({ cleared: 0, best: [0, 0, 0] });
    expect(profile.tutorial.tipsSeen).toEqual({});
    expect(profile.settings).toMatchObject({ damageNumbers: "all", autoBind: false, showFps: false });
  });

  it("corrupt new fields fall back field by field", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a deliberately corrupt save
    const p = createDefaultProfile() as unknown as Record<string, any>;
    p.player.crowns = -5;
    p.player.awakening = { stormblade: 99, infernal: "x" };
    p.modes.reckoning = { void_queen: { cleared: 7, best: [12, -1, "a"] }, nobody: {} };
    p.settings.damageNumbers = "loud";
    p.summons.collection = [shadow("mirror_knight", false, { crown: 9 }), shadow("husk_blade", false, { crown: 2 })];
    const { profile } = sanitizeProfile(p);
    expect(profile.player.crowns).toBe(0);
    expect(profile.player.awakening).toEqual({ stormblade: 5, infernal: 0, voidfang: 0 });
    expect(profile.modes.reckoning.void_queen.cleared).toBe(3);
    expect(profile.modes.reckoning.void_queen.best).toEqual([12, 0, 0]);
    expect(profile.settings.damageNumbers).toBe("all");
    expect(profile.summons.collection[0]!.crown).toBe(3);
    // Only a crownable legendary keeps a crown; an uncrowned shadow carries no field at all.
    expect("crown" in profile.summons.collection[1]!).toBe(false);
  });

  it("a save keeps every shadow its slots allow (it used to drop all past four on load)", () => {
    const p = createDefaultProfile();
    p.skills.unlocked = ["c1", "c2", "c3"];
    p.ascension.nodes.command = 1;
    p.player.rank = 5;
    expect(computeModifiers(p).deploySlots).toBe(MAX_DEPLOY_SLOTS);
    p.summons.collection = ["husk_blade", "gravewalker", "veilshot", "bastion", "rift_caller", "ember_acolyte"].map((d) => shadow(d, true));
    const { profile, repaired } = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    expect(repaired).toBe(false);
    expect(profile.summons.collection.filter((s) => s.deployed)).toHaveLength(6);
    // A seventh is beyond any save.
    p.summons.collection.push(shadow("tidestalker", true));
    expect(sanitizeProfile(JSON.parse(JSON.stringify(p))).profile.summons.collection.filter((s) => s.deployed)).toHaveLength(6);
  });

  it("every crownable shadow exists and has exactly one crowned ability", () => {
    for (const id of CROWNABLE_IDS) {
      expect(SUMMONS[id]?.rarity).toBe("legendary");
      expect(Object.values(CROWN_ABILITIES).filter((a) => a.shadow === id)).toHaveLength(1);
      expect(crownAbilityFor(id).shadow).toBe(id);
    }
    expect(Object.keys(AWAKENINGS).sort()).toEqual(["infernal", "stormblade", "voidfang"]);
  });

  it("crowning spends Crowns and stops at the top; awakening needs a path, the stage and the Cores", () => {
    const p = createDefaultProfile();
    p.summons.collection = [shadow("void_queen", true), shadow("husk_blade", true)];
    expect(canCrown(p, "void_queen-1").ok).toBe(false);
    p.player.crowns = 1000;
    expect(canCrown(p, "husk_blade-1").ok).toBe(false);
    for (let i = 0; i < 3; i++) expect(crownShadow(p, "void_queen-1")).toBe(true);
    expect(crownShadow(p, "void_queen-1")).toBe(false);
    expect(p.summons.collection[0]!.crown).toBe(3);
    expect(p.player.crowns).toBe(1000 - CROWN_COSTS[0]! - CROWN_COSTS[1]! - CROWN_COSTS[2]!);

    expect(canAwaken(p)).toEqual({ ok: false, reason: "Choose a weapon path first" });
    p.player.weaponPath = "voidfang";
    expect(canAwaken(p).ok).toBe(false);
    p.progress.bestStage = 61;
    p.player.riftCores = AWAKENING_COSTS[0]!;
    expect(awakenPath(p)).toBe(true);
    expect(p.player.awakening.voidfang).toBe(1);
    expect(p.player.riftCores).toBe(0);
  });

  it("a Reckoning needs the Sovereign bound and the tier below cleared; a first clear needs no key", () => {
    const p = createDefaultProfile();
    expect(canStartReckoning(p, "mirror_knight", 1).ok).toBe(false);
    p.summons.collection = [shadow("mirror_knight", false)];
    p.modes.keys.reckoning = 0;
    expect(canStartReckoning(p, "mirror_knight", 1).ok).toBe(true);
    expect(canStartReckoning(p, "mirror_knight", 2).ok).toBe(false);
    p.modes.reckoning.mirror_knight.cleared = 1;
    expect(canStartReckoning(p, "mirror_knight", 1)).toEqual({ ok: false, reason: "Keys refill tomorrow" });
    expect(canStartReckoning(p, "mirror_knight", 2).ok).toBe(true);
    const view = reckoningViews(p).find((v) => v.sovereign === "mirror_knight")!;
    expect(view.bound).toBe(true);
    expect(view.tiers.map((t) => t.cleared)).toEqual([true, false, false]);
  });
});

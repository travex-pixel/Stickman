import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createDefaultProfile, PROFILE_VERSION, type Profile } from "@/game/progression/profile";
import { isVeteran, nextGoal, nextMilestone, weaponPathWaiting } from "@/game/progression/milestones";
import { SKILLS } from "@/game/data/skills";
import { claimEssence } from "@/game/summons/recruitment";
import { tipOpen, WEAPON_PATH_DOT } from "@/game/progression/tips";
import { runMigrations } from "@/persistence/migrations";
import { sanitizeProfile } from "@/persistence/SaveSchema";

/** The seal that opens the weapon path. */
const PATH_SEAL = SKILLS.find((s) => s.effect.kind === "unlockWeaponPath")!.id;

/** A level-570 veteran with every seal learned and no weapon path (as the owner's save). */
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
  p.player.techniques = [];
  for (const id of ["husk_blade", "ashborn_bulwark", "veilshot", "gravewalker", "bastion", "rift_caller"]) claimEssence(p, id);
  return p;
}

describe("the Next line", () => {
  it("keeps the beginner's goals for a beginner", () => {
    const p = createDefaultProfile();
    expect(isVeteran(p)).toBe(false);
    p.progress.bestStage = 1;
    expect(nextGoal(p).id).toBe("mode");
    p.progress.bestStage = 5;
    expect(nextGoal(p)).toMatchObject({ id: "region", go: "rift" });
    expect(nextMilestone(p)).toContain("Drowned Hollow");
  });

  it("puts an unchosen, unlocked weapon path first, before even a waiting boss", () => {
    const p = veteran();
    p.progress.bossGate = 87;
    expect(weaponPathWaiting(p)).toBe(true);
    expect(nextGoal(p)).toMatchObject({ id: "path", go: "path" });
    expect(nextGoal(p).text).toBe("Choose your weapon path, once for good");
    p.player.weaponPath = "voidfang";
    expect(nextGoal(p)).toMatchObject({ id: "gate", go: "boss" });
    // Not before the seal that opens it.
    const q = createDefaultProfile();
    q.progress.bestStage = 5;
    expect(weaponPathWaiting(q)).toBe(false);
    q.skills.unlocked = [PATH_SEAL];
    expect(nextGoal(q).id).toBe("path");
  });

  it("points a veteran at what matters, in order, never at a technique while there is more", () => {
    const p = veteran();
    p.player.weaponPath = "stormblade";
    expect(isVeteran(p)).toBe(true);
    const order: string[] = [];
    const take = () => {
      const g = nextGoal(p);
      order.push(g.id);
      return g;
    };
    // A Sovereign beaten but never bound.
    p.progress.killsByEnemy.mirror_knight = 1;
    expect(take().text).toContain("Mirror Knight");
    claimEssence(p, "mirror_knight");
    // Bound, its Reckoning's first clear is open (monarchMenus.test.ts holds the Monarch goals' order).
    expect(take()).toMatchObject({ id: "reckoning_first", go: "reckoning" });
    p.modes.reckoning.mirror_knight.cleared = 3;
    p.modes.keys.reckoning = 0;
    // A signature skill's rule (the one nearest done).
    const sig = take();
    expect(sig.go).toBe("signatures");
    expect(sig.text).toMatch(/^Find /);
    p.player.signatures.discovered = ["void_collapse", "shadow_storm", "death_parade", "time_fracture", "legion_awakening", "abyssal_devourer", "kings_judgement", "sovereign_awakening"];
    // A Rank Trial.
    p.player.rank = 4;
    expect(take().go).toBe("trial");
    p.player.rank = 5;
    // A shadow ready for its star.
    const s = p.summons.collection.find((x) => x.defId === "veilshot")!;
    s.shards = 999;
    p.player.riftCores = 99;
    // (The path fully awakened: Rift Cores for a rank would come first.)
    p.player.awakening.stormblade = 5;
    expect(take().id).toBe("star");
    s.shards = 0;
    p.player.riftCores = 0;
    // Then the next gate ahead, not "Learn Chain Hook".
    const g = take();
    expect(g.id).toBe("next_gate");
    expect(g.text).toMatch(/^Push to stage \d+/);
    expect(order).toEqual(["sovereign", "reckoning_first", "signature", "trial", "star", "next_gate"]);
  });

  it("tells the owner's level-570 save to choose its weapon path", () => {
    const file = process.env.OWNER_SAVE ?? "/tmp/claude-0/-home-user-Stickman/d341d354-1307-54b4-989e-f41b5481c3b2/scratchpad/sig/review/owner-v14.json";
    if (!existsSync(file)) return;
    const { raw } = runMigrations(JSON.parse(readFileSync(file, "utf8")), PROFILE_VERSION);
    const p = sanitizeProfile(raw).profile;
    expect(p.player.weaponPath).toBe("none");
    expect(nextGoal(p).id).toBe("path");
    p.player.weaponPath = "infernal";
    expect(nextGoal(p).text).not.toMatch(/^Learn /);
  });
});

describe("the weapon-path prompt", () => {
  it("dots the Skills tab once, until Skills is opened; the card and the Next line stay until the choice", async () => {
    const { GameController } = await import("@/game/GameController");
    const c = new GameController();
    const p = c.profile;
    p.tutorial.finished = true;
    p.skills.unlocked = [PATH_SEAL];
    expect(weaponPathWaiting(p)).toBe(true);
    expect(tipOpen(p, WEAPON_PATH_DOT, 1)).toBe(true);
    c.setPanel("skills");
    expect(tipOpen(p, WEAPON_PATH_DOT, 1)).toBe(false);
    expect(nextGoal(p).id).toBe("path");
    // No pop-up: nothing opened a sheet on its own.
    expect(c.uiStore.get().modal).toBeNull();
    c.openWeaponPath();
    expect(c.uiStore.get().modal?.kind).toBe("weapon_path");
    expect(c.chooseWeaponPath("infernal")).toBe(true);
    expect(p.player.weaponPath).toBe("infernal");
    expect(weaponPathWaiting(p)).toBe(false);
    // Permanent: a second choice is refused.
    expect(c.chooseWeaponPath("voidfang")).toBe(false);
    expect(p.player.weaponPath).toBe("infernal");
  });
});

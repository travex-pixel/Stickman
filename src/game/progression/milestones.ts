import { MODES, type ModeId } from "../data/modes";
import { REGIONS } from "../data/regions";
import { TWISTS, depthForStage, localStage, romanDepth, twistForDepth } from "../data/depths";
import { ENEMIES } from "../data/enemies";
import { bossForStage } from "../data/regions";
import { ABILITIES, TECHNIQUES } from "../data/abilities";
import type { Profile } from "./profile";
import { nextRankStep, rankLetter } from "./ranks";
import { frontierStage, isGateStage } from "./campaign";
import { computeModifiers } from "./stats";
import { WEAPON_PATHS } from "./weaponPaths";
import { SOVEREIGN_IDS, SOVEREIGN_START } from "../data/sovereigns";
import { SIGNATURES, SIGNATURE_IDS, type SignatureId } from "../data/signatures";
import { SUMMONS } from "../data/summons";
import { SKILLS } from "../data/skills";
import { ownedSpecies } from "../summons/extraction";
import { canStarUp } from "../summons/progression";
import { bestEverStage, discoveryMet, discoveryProgress, isDiscovered, signaturesVisible } from "./signatures";
import { canUnlockSkill } from "./skills";
import { anyApexReady } from "./apex";
import { anyAbilityRankReady } from "./abilityRanks";

/** Where the "Next" line leads when tapped. */
export type GoalTarget = "path" | "boss" | "rift" | "signatures" | "trial" | "summons" | "skills" | "hero";

export interface NextGoal {
  /** Which rule chose it (stable, for tests and the Hero tab's tap). */
  id: string;
  text: string;
  go: GoalTarget;
}

/**
 * A veteran: past the beginner arc (an ascension, level 150 and its Apex road, or the Sovereigns'
 * ground). The beginner order (the next region, a mode to open, a technique) would point them at
 * small things they no longer need ("Learn Chain Hook" at level 570).
 */
export function isVeteran(p: Profile): boolean {
  return p.ascension.count > 0 || p.player.level >= 150 || bestEverStage(p) >= SOVEREIGN_START;
}

/** The weapon path is open (its seal learned) and still unchosen: the one choice not to miss. */
export function weaponPathWaiting(p: Profile): boolean {
  return p.player.weaponPath === "none" && computeModifiers(p).weaponPathUnlocked;
}

/** The single most meaningful next goal, in plain words, for the Hero tab and the return card. */
export function nextMilestone(p: Profile): string {
  return nextGoal(p).text;
}

/**
 * The next goal. For everyone, an unchosen weapon path comes first, then a waiting boss. A
 * veteran is then pointed at what changes their game: a Sovereign to bind, a signature skill's
 * rule, a Rank Trial, a shadow ready for its star, points to spend, then the next gate ahead; a
 * beginner at what the next stages open, a rank, then the next technique.
 */
export function nextGoal(p: Profile): NextGoal {
  if (weaponPathWaiting(p)) return { id: "path", text: `Choose your weapon path: ${WEAPON_PATHS.map((w) => w.name).join(", ").replace(/, ([^,]*)$/, " or $1")}`, go: "path" };
  const gate = p.progress.bossGate;
  if (gate) return { id: "gate", text: `Defeat ${ENEMIES[bossForStage(gate)]?.name ?? "the boss"} at stage ${gate}`, go: "boss" };
  return isVeteran(p) ? veteranGoal(p) : beginnerGoal(p);
}

function beginnerGoal(p: Profile): NextGoal {
  const best = p.progress.bestStage;
  const modes = (Object.keys(MODES) as ModeId[])
    .filter((m) => m !== "campaign" && m !== "boss" && m !== "trial" && m !== "reckoning" && MODES[m].unlockAfterStage > (m === "tyrant" ? Math.max(best, p.ascension.bestEver) : best))
    .sort((a, b) => MODES[a].unlockAfterStage - MODES[b].unlockAfterStage);
  const firstMode = modes[0];
  const next = nextRegionStart(frontierStage(p));
  const regionStart = next.stage;
  if (firstMode && MODES[firstMode].unlockAfterStage < regionStart) return { id: "mode", text: `Clear stage ${MODES[firstMode].unlockAfterStage} to open ${MODES[firstMode].name}`, go: "rift" };
  if (regionStart - best <= 6) return { id: "region", text: `Reach stage ${regionStart}: ${next.name}`, go: "rift" };
  const step = nextRankStep(p);
  if (step) return p.player.level >= step.level ? { id: "trial", text: `Take the Rank Trial to reach rank ${rankLetter(step.to)}`, go: "trial" } : { id: "rank_level", text: `Reach level ${step.level} for the rank ${rankLetter(step.to)} trial`, go: "hero" };
  return techniqueGoal(p) ?? pushGoal(p);
}

function veteranGoal(p: Profile): NextGoal {
  // A Sovereign beaten but not bound: its Hunt is where its essence comes back.
  const owned = ownedSpecies(p);
  const unbound = SOVEREIGN_IDS.find((id) => (p.progress.killsByEnemy[id] ?? 0) > 0 && !owned.includes(id));
  if (unbound) return { id: "sovereign", text: `Bind ${ENEMIES[unbound]?.name ?? "the Sovereign"}: hunt it from the Rift`, go: "rift" };
  const sig = signatureGoal(p);
  if (sig) return sig;
  const step = nextRankStep(p);
  if (step && p.player.level >= step.level) return { id: "trial", text: `Take the Rank Trial to reach rank ${rankLetter(step.to)}`, go: "trial" };
  const star = p.summons.collection.find((s) => canStarUp(s, p.player.riftCores));
  if (star) return { id: "star", text: `${SUMMONS[star.defId]?.name ?? "A shadow"} is ready for ★${(star.stars ?? 0) + 1}`, go: "summons" };
  if (p.player.skillPoints > 0 && (SKILLS.some((n) => canUnlockSkill(p, n.id).ok) || anyApexReady(p))) return { id: "points", text: `Spend your ${p.player.skillPoints} skill point${p.player.skillPoints === 1 ? "" : "s"} in Skills`, go: "skills" };
  if (anyAbilityRankReady(p)) return { id: "arts", text: "Rank up an ability in Skills, Arts", go: "skills" };
  const ahead = nextGateAhead(p);
  if (ahead) return { id: "next_gate", text: `Push to stage ${ahead}: ${ENEMIES[bossForStage(ahead)]?.name ?? "a boss"} waits`, go: "rift" };
  return techniqueGoal(p) ?? pushGoal(p);
}

/** The undiscovered signature skill whose rule is closest to met (a hidden one keeps its secret). */
function signatureGoal(p: Profile): NextGoal | null {
  if (!signaturesVisible(p)) return null;
  let best: { id: SignatureId; frac: number; text: string } | null = null;
  for (const id of SIGNATURE_IDS) {
    if (isDiscovered(p, id) || discoveryMet(p, id)) continue;
    const d = discoveryProgress(p, id);
    if (d.hidden) continue;
    const frac = d.need ? (d.have ?? 0) / d.need : 0;
    const text = `Find ${SIGNATURES[id].name}: ${d.text}${d.need && d.need > 1 ? ` (${d.have ?? 0} of ${d.need})` : ""}`;
    if (!best || frac > best.frac) best = { id, frac, text };
  }
  return best ? { id: "signature", text: best.text, go: "signatures" } : null;
}

function techniqueGoal(p: Profile): NextGoal | null {
  const tech = TECHNIQUES.find((t) => !p.player.techniques.includes(t));
  return tech ? { id: "technique", text: `Learn ${ABILITIES[tech].name}: ${ABILITIES[tech].learn ?? ""}`.trim(), go: "skills" } : null;
}

function pushGoal(p: Profile): NextGoal {
  return { id: "push", text: `Push past stage ${p.progress.bestStage}`, go: "rift" };
}

/** The next stage whose boss still holds the way (a remembered gate does not). */
export function nextGateAhead(p: Profile): number | null {
  const from = frontierStage(p);
  for (let s = from; s < from + 90; s++) if (isGateStage(p, s)) return s;
  return null;
}

/** The next stage after `stage` where a region (or a new Rift Depth) begins, and its name. */
export function nextRegionStart(stage: number): { stage: number; name: string } {
  for (let s = stage + 1; s < stage + 40; s++) {
    const local = localStage(s);
    const depth = depthForStage(s);
    const twist = twistForDepth(depth);
    if (twist && local === 1) return { stage: s, name: `Rift Depth ${romanDepth(depth)} (${TWISTS[twist].name})` };
    const region = REGIONS.find((r) => r.firstStage === local && local > 1);
    if (region) return { stage: s, name: depth > 1 ? `${region.name}, Depth ${romanDepth(depth)}` : region.name };
  }
  return { stage: Infinity, name: "" };
}

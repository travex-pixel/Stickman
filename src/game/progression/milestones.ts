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
import { awakeningCost, awakeningRank, canAwaken, crownViews, reckoningViews } from "./monarch";
import type { AwakenablePath } from "../data/monarch";

/** Where the "Next" line leads when tapped. */
export type GoalTarget = "path" | "boss" | "rift" | "signatures" | "trial" | "summons" | "skills" | "hero" | "reckoning" | "crown" | "awaken";

export interface NextGoal {
  /** Which rule chose it (stable, for tests and the Hero tab's tap). */
  id: string;
  text: string;
  go: GoalTarget;
  /** What it is about, where the tap needs it: the shadow to crown (its instance), the Reckoning ("sovereign:tier"). */
  ref?: string;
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
  // Short enough for the Hero tab's one line at 360px (the sheet names the three).
  if (weaponPathWaiting(p)) return { id: "path", text: "Choose your weapon path, once for good", go: "path" };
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
  // The Monarch update: Crowns and Rift Cores ready to spend, then a Reckoning's first clear.
  const crown = crownGoal(p);
  if (crown) return crown;
  const awaken = awakenGoal(p);
  if (awaken) return awaken;
  const first = reckoningGoal(p, true);
  if (first) return first;
  const sig = signatureGoal(p);
  if (sig) return sig;
  const step = nextRankStep(p);
  if (step && p.player.level >= step.level) return { id: "trial", text: `Take the Rank Trial to reach rank ${rankLetter(step.to)}`, go: "trial" };
  const star = p.summons.collection.find((s) => canStarUp(s, p.player.riftCores));
  if (star) return { id: "star", text: `${SUMMONS[star.defId]?.name ?? "A shadow"} is ready for ★${(star.stars ?? 0) + 1}`, go: "summons" };
  if (p.player.skillPoints > 0 && (SKILLS.some((n) => canUnlockSkill(p, n.id).ok) || anyApexReady(p))) return { id: "points", text: `Spend your ${p.player.skillPoints} skill point${p.player.skillPoints === 1 ? "" : "s"} in Skills`, go: "skills" };
  if (anyAbilityRankReady(p)) return { id: "arts", text: "Rank up an ability in Skills, Arts", go: "skills" };
  // A cleared Reckoning with keys left: the day's Crowns.
  const repeat = reckoningGoal(p, false);
  if (repeat) return repeat;
  const ahead = nextGateAhead(p);
  if (ahead) return { id: "next_gate", text: `Push to stage ${ahead}: ${ENEMIES[bossForStage(ahead)]?.name ?? "a boss"} waits`, go: "rift" };
  return techniqueGoal(p) ?? pushGoal(p);
}

/**
 * A shadow that can be crowned now: a fielded one first (it fights, and brings the Legion Strike),
 * then the lowest crown (the first crown is the rule itself).
 */
function crownGoal(p: Profile): NextGoal | null {
  const fielded = (id: string) => (p.summons.collection.find((s) => s.instanceId === id)?.deployed ? 0 : 1);
  const v = crownViews(p)
    .filter((x) => x.can.ok)
    .sort((a, b) => fielded(a.instanceId) - fielded(b.instanceId) || a.crown - b.crown)[0];
  if (!v) return null;
  const name = (SUMMONS[v.defId]?.name ?? "a shadow").replace(/^The /, "the ");
  return { id: "crown", text: v.crown === 0 ? `Crown ${name}: ${v.ability.name}` : `Raise ${name} to crown ${ROMAN[v.crown + 1]}`, go: "crown", ref: v.instanceId };
}

/** The chosen path's next awakening rank, when the Rift Cores for it are there. */
function awakenGoal(p: Profile): NextGoal | null {
  if (!canAwaken(p).ok) return null;
  const path = p.player.weaponPath as AwakenablePath;
  const rank = awakeningRank(p) + 1;
  const name = path.charAt(0).toUpperCase() + path.slice(1);
  return { id: "awaken", text: `Awaken ${name} to rank ${ROMAN[rank]} (${awakeningCost(p)} Rift Cores)`, go: "awaken" };
}

/**
 * A Reckoning to fight: `first`, the lowest open tier not yet cleared (it pays the most and spends no
 * key); otherwise, with keys left, the highest cleared tier (the best repeat).
 */
function reckoningGoal(p: Profile, first: boolean): NextGoal | null {
  let best: { sov: string; tier: number; crowns: number } | null = null;
  for (const v of reckoningViews(p)) {
    for (const t of v.tiers) {
      if (!t.open.ok || t.cleared === first) continue;
      if (!best || (first ? t.tier < best.tier : t.tier > best.tier)) best = { sov: v.sovereign, tier: t.tier, crowns: t.crowns };
    }
  }
  if (!best) return null;
  const name = (ENEMIES[best.sov]?.name ?? "a Sovereign").replace(/^The /, "the ");
  return { id: first ? "reckoning_first" : "reckoning", text: `Reckoning ${ROMAN[best.tier]} with ${name}: ${best.crowns} Crowns`, go: "reckoning", ref: `${best.sov}:${best.tier}` };
}

const ROMAN = ["", "I", "II", "III", "IV", "V"];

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

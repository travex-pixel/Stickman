/**
 * The Monarch update's rules outside a fight: what a Reckoning offers, what crowning and awakening cost
 * and whether they can be bought. The menus read only these; the controller's mutators call them.
 * Contract (data/monarch.ts): these signatures are frozen; the bodies are the simulation's to finish.
 */
import type { Profile, SummonInstance } from "./profile";
import { SOVEREIGN_IDS, type SovereignId } from "../data/sovereigns";
import {
  AWAKENING_COSTS,
  AWAKENING_MAX,
  AWAKENING_UNLOCK_STAGE,
  AWAKENINGS,
  CROWN_COSTS,
  CROWN_MAX,
  RECKONING_TIER_DEFS,
  RECKONING_TIERS,
  crownAbilityFor,
  isCrownable,
  type AwakenablePath,
  type AwakeningDef,
  type CrownAbilityDef,
  type ReckoningTier,
} from "../data/monarch";

export type Refusal = { ok: true } | { ok: false; reason: string };

// ---------------------------------------------------------------------------------------------------
// Reckonings

export interface ReckoningTierView {
  tier: ReckoningTier;
  name: string;
  cleared: boolean;
  /** Best clear in seconds (0 = not cleared). */
  best: number;
  /** Crowns it pays now: the first-clear reward until cleared, then the repeat reward. */
  crowns: number;
  /** Whether it can be fought now (the tier below cleared, a key or a first clear). */
  open: Refusal;
}

export interface ReckoningView {
  sovereign: SovereignId;
  /** Whether this Sovereign has ever been bound (a Reckoning needs its shadow in the collection). */
  bound: boolean;
  tiers: ReckoningTierView[];
}

function owns(p: Profile, defId: string): boolean {
  return p.summons.collection.some((s) => s.defId === defId);
}

export function reckoningKeys(p: Profile): number {
  return p.modes.keys.reckoning;
}

/** Whether `tier` of `sov` can be fought now, and why not. */
export function canStartReckoning(p: Profile, sov: SovereignId, tier: ReckoningTier): Refusal {
  if (!owns(p, sov)) return { ok: false, reason: "Bind this Sovereign first" };
  const rec = p.modes.reckoning[sov];
  if (tier > rec.cleared + 1) return { ok: false, reason: `Clear ${RECKONING_TIER_DEFS[(tier - 1) as ReckoningTier].name} first` };
  const firstClear = tier > rec.cleared;
  if (!firstClear && p.modes.keys.reckoning <= 0) return { ok: false, reason: "Keys refill tomorrow" };
  return { ok: true };
}

export function reckoningViews(p: Profile): ReckoningView[] {
  return SOVEREIGN_IDS.map((sov) => {
    const rec = p.modes.reckoning[sov];
    return {
      sovereign: sov,
      bound: owns(p, sov),
      tiers: RECKONING_TIERS.map((tier) => {
        const def = RECKONING_TIER_DEFS[tier];
        const cleared = rec.cleared >= tier;
        return { tier, name: def.name, cleared, best: rec.best[tier - 1] ?? 0, crowns: cleared ? def.repeatCrowns : def.firstClearCrowns, open: canStartReckoning(p, sov, tier) };
      }),
    };
  });
}

// ---------------------------------------------------------------------------------------------------
// Crowning

export function crownOf(s: SummonInstance): number {
  return s.crown ?? 0;
}

/** Crowns to raise this shadow's crown one step, or null at the top (or when it cannot be crowned). */
export function crownCost(s: SummonInstance): number | null {
  if (!isCrownable(s.defId)) return null;
  const c = crownOf(s);
  return c >= CROWN_MAX ? null : (CROWN_COSTS[c] ?? null);
}

export function canCrown(p: Profile, instanceId: string): Refusal {
  const s = p.summons.collection.find((x) => x.instanceId === instanceId);
  if (!s) return { ok: false, reason: "Unknown shadow" };
  if (!isCrownable(s.defId)) return { ok: false, reason: "Only a legendary shadow can be crowned" };
  const cost = crownCost(s);
  if (cost === null) return { ok: false, reason: "Fully crowned" };
  if (p.player.crowns < cost) return { ok: false, reason: `Needs ${cost} Crowns` };
  return { ok: true };
}

/** Raise the crown one step, spending Crowns. Returns false (and changes nothing) when it cannot. */
export function crownShadow(p: Profile, instanceId: string): boolean {
  if (!canCrown(p, instanceId).ok) return false;
  const s = p.summons.collection.find((x) => x.instanceId === instanceId)!;
  p.player.crowns -= crownCost(s)!;
  s.crown = crownOf(s) + 1;
  return true;
}

export interface CrownView {
  instanceId: string;
  defId: string;
  crown: number;
  ability: CrownAbilityDef;
  cost: number | null;
  can: Refusal;
  /** What the next crown adds, in the card's words (the simulation fills it from its tuned numbers). */
  nextText: string;
}

export function crownViews(p: Profile): CrownView[] {
  return p.summons.collection
    .filter((s) => isCrownable(s.defId))
    .map((s) => ({ instanceId: s.instanceId, defId: s.defId, crown: crownOf(s), ability: crownAbilityFor(s.defId as Parameters<typeof crownAbilityFor>[0]), cost: crownCost(s), can: canCrown(p, s.instanceId), nextText: crownStepText(s.defId, crownOf(s) + 1) }));
}

/** The words for a crown step (1: the crowned rule; 2 and 3: how it grows). Filled by the simulation. */
export function crownStepText(defId: string, step: number): string {
  if (!isCrownable(defId) || step > CROWN_MAX) return "";
  const a = crownAbilityFor(defId);
  return step === 1 ? `${a.name}: ${a.description}` : `${a.name} grows stronger.`;
}

/** Whether the Legion Strike is in play: at least one crowned shadow fielded. Filled by the simulation. */
export function legionStrikeReady(p: Profile): boolean {
  return p.summons.collection.some((s) => s.deployed && crownOf(s) >= 1);
}

// ---------------------------------------------------------------------------------------------------
// Path Awakening

export function awakeningRank(p: Profile): number {
  const path = p.player.weaponPath;
  return path === "none" ? 0 : p.player.awakening[path];
}

export function awakeningDef(p: Profile): AwakeningDef | null {
  const path = p.player.weaponPath;
  return path === "none" ? null : AWAKENINGS[path];
}

export function awakeningCost(p: Profile): number | null {
  const path = p.player.weaponPath;
  if (path === "none") return null;
  const r = p.player.awakening[path];
  return r >= AWAKENING_MAX ? null : (AWAKENING_COSTS[r] ?? null);
}

export function canAwaken(p: Profile): Refusal {
  if (p.player.weaponPath === "none") return { ok: false, reason: "Choose a weapon path first" };
  if (Math.max(p.progress.bestStage, p.ascension.bestEver) < AWAKENING_UNLOCK_STAGE) return { ok: false, reason: `Reach stage ${AWAKENING_UNLOCK_STAGE}` };
  const cost = awakeningCost(p);
  if (cost === null) return { ok: false, reason: "Fully awakened" };
  if (p.player.riftCores < cost) return { ok: false, reason: `Needs ${cost} Rift Cores` };
  return { ok: true };
}

/** Raise the chosen path's awakening one rank, spending Rift Cores. False (and no change) when it cannot. */
export function awakenPath(p: Profile): boolean {
  if (!canAwaken(p).ok) return false;
  const path = p.player.weaponPath as AwakenablePath;
  p.player.riftCores -= awakeningCost(p)!;
  p.player.awakening[path] += 1;
  return true;
}

/** The words for an awakening rank (1: the colour and the rule; later ranks: how it grows). Filled by the simulation. */
export function awakeningStepText(path: AwakenablePath, rank: number): string {
  const d = AWAKENINGS[path];
  return rank === 1 ? `${d.ruleName}: ${d.description}` : `${d.ruleName} grows stronger.`;
}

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
  type CrownableId,
  CROWN,
  CROWN_MIGHT,
  CROWN_RULE,
  LEGION,
  AWAKEN_POWER,
  HORIZON,
  SUNFIRE,
  THUNDER,
} from "../data/monarch";
import { SIGNATURES } from "../data/signatures";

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

const pct = (v: number) => `${Math.round(v * 100)}%`;
const num = (v: number) => `${+v.toFixed(2)}`;

/** The crowned rule's own numbers at a crown (summons/crowns.ts), in the card's words. */
export function crownRuleText(defId: CrownableId, crown: number): string {
  const r = CROWN_RULE[crown] ?? 1;
  switch (defId) {
    case "mirror_knight":
      return `each mirror's blow ${pct(CROWN.hall.share * r)} of his`;
    case "storm_titan":
      return `${CROWN.storm.bolts} bolts every ${num(CROWN.storm.every)} s, ${num(CROWN.storm.power * r)} of his blows each`;
    case "void_queen":
      return `the kneeling take +${pct(CROWN.coronation.bonus * r)} from the army`;
    case "crownless_king":
      return `the second lane ${num(CROWN.king.power * r)} of his blows, Court +${pct(CROWN.king.court * r)} a shadow`;
    case "hollow_warden":
      return `he keeps ${pct(Math.min(0.9, CROWN.vigil.keep * r))} of his health`;
  }
}

/**
 * The words for a crown step (1: the crowned rule; 2 and 3: how it grows), from the tuned numbers.
 * Every number here is tied to its rule by a test (tests/unit/monarchRules.test.ts).
 */
export function crownStepText(defId: string, step: number): string {
  if (!isCrownable(defId) || step < 1 || step > CROWN_MAX) return "";
  const a = crownAbilityFor(defId);
  const legend = defId === "crownless_king" || defId === "hollow_warden";
  if (step === 1) return `${a.name}: ${a.description} (${crownRuleText(defId, 1)}${legend ? "; he strikes with a Sovereign's might" : ""}).`;
  return `${a.name}: ${crownRuleText(defId, step)}, was ${crownRuleText(defId, step - 1)}; its might x${num(CROWN_MIGHT[step] ?? 1)}.`;
}

/** The fielded shadows (deployed; a save never deploys past its slots). */
function fielded(p: Profile): SummonInstance[] {
  return p.summons.collection.filter((s) => s.deployed);
}

/** Whether the Legion Strike is in play: at least one crowned shadow fielded. */
export function legionStrikeReady(p: Profile): boolean {
  return fielded(p).filter((s) => crownOf(s) >= 1).length >= 1;
}

/** The Legion Strike's words: each shadow's cut, in the warrior's blows. */
export function legionStrikeText(): string {
  return `As the Fury ends, every fielded shadow cuts its target: ${num(LEGION.power)} of his blows each, a crowned one ${num(LEGION.crowned)} (times its might).`;
}

/**
 * What crowned shadows and the awakened path add to boss damage, as measured (DESIGN.md, "The Monarch
 * update": the owner's save, boss fights on AUTO): Power counts them by this multiplier, as it counts
 * signature skills. 1 with nothing crowned or awakened.
 */
export const CROWN_POWER_SHARE: readonly number[] = [0, 0.09, 0.14, 0.19];
export const AWAKEN_POWER_SHARE: readonly number[] = [0, 0.13, 0.19, 0.25, 0.31, 0.38];

export function monarchDamageMult(p: Profile): number {
  let m = 1;
  for (const s of fielded(p)) if (isCrownable(s.defId)) m *= 1 + (CROWN_POWER_SHARE[crownOf(s)] ?? 0);
  return m * (1 + (AWAKEN_POWER_SHARE[awakeningRank(p)] ?? 0));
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

/** The awakened rule's numbers at a rank (combat/awakening.ts), in the card's words. */
export function awakeningRuleText(path: AwakenablePath, rank: number): string {
  const k = AWAKEN_POWER[rank] ?? 1;
  switch (path) {
    case "stormblade":
      return `every ${THUNDER.charge[rank]} arcs a bolt of ${num(THUNDER.power * k)} of his blows, leaping to ${THUNDER.leaps} more`;
    case "infernal":
      return `at ${SUNFIRE.stacks[rank]} burns an eruption of ${num(SUNFIRE.power * k)} of his blows`;
    case "voidfang":
      return `the singularity tears ${num(HORIZON.power * k)} of his blows every ${num(HORIZON.tick)} s; a boss below ${pct(HORIZON.bossBelow)} opens one every ${num(HORIZON.bossEvery[rank] ?? 2.5)} s`;
  }
}

/**
 * The words for an awakening rank (1: the colour and the rule; later ranks: how it grows), from the
 * tuned numbers (tied to the rules by tests/unit/monarchRules.test.ts).
 */
export function awakeningStepText(path: AwakenablePath, rank: number): string {
  const d = AWAKENINGS[path];
  if (rank < 1 || rank > AWAKENING_MAX) return "";
  if (rank === 1) return `${d.ruleName}: ${d.description} (${awakeningRuleText(path, 1)}). With ${SIGNATURES[d.pairs].name} equipped: ${d.pairing}`;
  return `${d.ruleName}: ${awakeningRuleText(path, rank)} (was ${awakeningRuleText(path, rank - 1)}).`;
}

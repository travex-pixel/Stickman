/**
 * The Monarch update: what the late game climbs toward once the Sovereigns are bound.
 *
 * - Reckonings: a bound Sovereign's rematch, scaled to the warrior's own might so its mechanics matter,
 *   where answering a mechanic staggers it. Three tiers per Sovereign; they pay Crowns.
 * - Crowning (the Monarch Army): Crowns raise a legendary shadow's crown. A crowned Sovereign wields a
 *   fourth ability and takes a grander form; the Hollow Warden and the Crownless King each gain one
 *   crowned rule. With any crowned shadow deployed, the Ascendant Fury calls the Legion Strike: every
 *   deployed shadow cuts with the warrior in one blow.
 * - Path Awakening: the weapon path the warrior chose (Stormblade, Infernal, Voidfang) awakens with Rift
 *   Cores: every blow he lands takes the path's colour, and each path gains one new rule that pairs with
 *   one signature skill.
 *
 * This file is the shared contract between the simulation, the renderer and the menus:
 * - The ids below are frozen. Names and words may be polished.
 * - The numbers are provisional: the simulation tunes them by measurement and records why in
 *   docs/DESIGN.md.
 * - A player with none of it (nothing crowned, no path awakened, no Reckoning fought) fights exactly as
 *   before, bit for bit.
 */
import type { SovereignId } from "./sovereigns";
import type { SignatureId } from "./signatures";
import type { WeaponPath } from "./ids";

// ---------------------------------------------------------------------------------------------------
// Reckonings

/** A Reckoning's tier: I, II, III. Each asks more of the warrior and pays more Crowns. */
export type ReckoningTier = 1 | 2 | 3;
export const RECKONING_TIERS: readonly ReckoningTier[] = [1, 2, 3];

export interface ReckoningTierDef {
  tier: ReckoningTier;
  name: string;
  /**
   * The fight's intended length for a warrior who answers its mechanics, in seconds (the Sovereign's
   * health is set from the warrior's expected damage so the fight lasts about this long).
   */
  targetSeconds: number;
  /** How hard the Sovereign hits, as a share of the warrior's health per landed blow (provisional). */
  threat: number;
  /** Crowns for the first clear of this tier, and for each later clear (which spends a key). */
  firstClearCrowns: number;
  repeatCrowns: number;
}

export const RECKONING_TIER_DEFS: Readonly<Record<ReckoningTier, ReckoningTierDef>> = {
  1: { tier: 1, name: "Reckoning I", targetSeconds: 60, threat: 0.07, firstClearCrowns: 6, repeatCrowns: 2 },
  2: { tier: 2, name: "Reckoning II", targetSeconds: 75, threat: 0.13, firstClearCrowns: 10, repeatCrowns: 3 },
  3: { tier: 3, name: "Reckoning III", targetSeconds: 90, threat: 0.28, firstClearCrowns: 16, repeatCrowns: 4 },
};

/** Reckonings fought per day, across every Sovereign (a first clear of a tier spends none). */
export const RECKONING_DAILY_KEYS = 3;

/**
 * Answering a Sovereign's mechanic in a Reckoning (dashing through its mirror, felling a rod before it
 * charges, cutting down its court, keeping out of the well's core...) staggers it: for this long it
 * stands open and takes `RECKONING_STAGGER_MULT` times the damage.
 */
export const RECKONING_STAGGER_SECONDS = 3;
export const RECKONING_STAGGER_MULT = 1.75;

/** What the save keeps per Sovereign: the highest tier cleared (0 = none) and each tier's best time. */
export interface ReckoningRecord {
  cleared: 0 | ReckoningTier;
  /** Best clear time per tier in seconds (0 = not cleared). */
  best: [number, number, number];
}

export type ReckoningState = Record<SovereignId, ReckoningRecord>;

export function emptyReckoningState(): ReckoningState {
  const rec = (): ReckoningRecord => ({ cleared: 0, best: [0, 0, 0] });
  return { mirror_knight: rec(), storm_titan: rec(), void_queen: rec() };
}

// ---------------------------------------------------------------------------------------------------
// Crowning: the Monarch Army

/** The shadows that can be crowned: the three Sovereigns and the two older legendaries. */
export type CrownableId = SovereignId | "crownless_king" | "hollow_warden";
export const CROWNABLE_IDS: readonly CrownableId[] = ["mirror_knight", "storm_titan", "void_queen", "crownless_king", "hollow_warden"];

/** A shadow's crown: 0 = uncrowned, 1 = crowned (its crowned rule and form), 2 and 3 strengthen it. */
export const CROWN_MAX = 3;

/** Crowns to raise a shadow's crown from `crown` to `crown + 1` (provisional). */
export const CROWN_COSTS: readonly number[] = [12, 24, 40];

/** Each shadow's crowned rule: a fourth ability for a Sovereign, one rule for an older legendary. */
export type CrownAbilityId = "hall_of_blades" | "eye_of_the_storm" | "black_coronation" | "kings_return" | "wardens_vigil";

export interface CrownAbilityDef {
  id: CrownAbilityId;
  shadow: CrownableId;
  name: string;
  /** What it does, in the card's words (the simulation ties every number here to its rule by a test). */
  description: string;
  /** Seconds between casts (0 for a standing rule). */
  cooldown: number;
}

export const CROWN_ABILITIES: Readonly<Record<CrownAbilityId, CrownAbilityDef>> = {
  hall_of_blades: { id: "hall_of_blades", shadow: "mirror_knight", name: "Hall of Blades", description: "Mirrors ring the warrior for 5 s: each blow he lands is struck again by a mirror image.", cooldown: 18 },
  eye_of_the_storm: { id: "eye_of_the_storm", shadow: "storm_titan", name: "Eye of the Storm", description: "A storm stands over the field for 6 s: lightning falls on the strongest foes every half second.", cooldown: 20 },
  black_coronation: { id: "black_coronation", shadow: "void_queen", name: "Black Coronation", description: "The field kneels: foes are held for 2 s (a boss is not) and all take more from the army for 6 s.", cooldown: 22 },
  kings_return: { id: "kings_return", shadow: "crownless_king", name: "The King Returns", description: "Crowned again, his Royal Decree strikes a second lane and each shadow's Court grows.", cooldown: 0 },
  wardens_vigil: { id: "wardens_vigil", shadow: "hollow_warden", name: "Warden's Vigil", description: "Once a fight, a blow that would fell the warrior is taken by the Warden's oath instead.", cooldown: 0 },
};

export function crownAbilityFor(shadow: CrownableId): CrownAbilityDef {
  return Object.values(CROWN_ABILITIES).find((a) => a.shadow === shadow)!;
}

export function isCrownable(defId: string): defId is CrownableId {
  return (CROWNABLE_IDS as readonly string[]).includes(defId);
}

/**
 * The Legion Strike: with at least one crowned shadow deployed, each Ascendant Fury ends with every
 * deployed shadow cutting the Fury's target together (crowned shadows harder).
 */
export const LEGION_STRIKE_MIN_CROWNED = 1;

// ---------------------------------------------------------------------------------------------------
// Path Awakening

export type AwakenablePath = Exclude<WeaponPath, "none">;
export const AWAKENABLE_PATHS: readonly AwakenablePath[] = ["stormblade", "infernal", "voidfang"];

/** Awakening ranks for the chosen path: 0 = dormant, 1 = awakened (colour and rule), up to the max. */
export const AWAKENING_MAX = 5;

/** Rift Cores to raise the path's awakening from `rank` to `rank + 1` (provisional). */
export const AWAKENING_COSTS: readonly number[] = [6, 10, 16, 24, 36];

/** The stage (best ever) from which a chosen path can awaken. */
export const AWAKENING_UNLOCK_STAGE = 61;

/** Each awakened path's new rule (procs carry this id). */
export type AwakeningRuleId = "thunderhead" | "sunfire" | "event_horizon";

export interface AwakeningDef {
  path: AwakenablePath;
  name: string;
  rule: AwakeningRuleId;
  ruleName: string;
  description: string;
  /** The signature skill it pairs with: while both are in play, the pairing below applies. */
  pairs: SignatureId;
  pairing: string;
}

export const AWAKENINGS: Readonly<Record<AwakenablePath, AwakeningDef>> = {
  stormblade: {
    path: "stormblade",
    name: "Tempest Awakened",
    rule: "thunderhead",
    ruleName: "Thunderhead",
    description: "Every arc his blade throws builds the storm; at its height a sky bolt falls on the arc's target and leaps on.",
    pairs: "shadow_storm",
    pairing: "Shadow Storm's blades carry his arcs.",
  },
  infernal: {
    path: "infernal",
    name: "Sunfire Awakened",
    rule: "sunfire",
    ruleName: "Sunfire",
    description: "His burns stack; at full stacks a foe erupts in sunfire that sets those around it alight.",
    pairs: "kings_judgement",
    pairing: "King's Judgement ignites every foe it strikes at full stacks.",
  },
  voidfang: {
    path: "voidfang",
    name: "Void Awakened",
    rule: "event_horizon",
    ruleName: "Event Horizon",
    description: "A foe he executes collapses into a small singularity that draws its neighbours in and tears at them.",
    pairs: "void_collapse",
    pairing: "Void Collapse's well executes what it draws below the threshold.",
  },
};

/** What the save keeps: awakening rank per path (only the chosen path's counts in a fight). */
export type AwakeningState = Record<AwakenablePath, number>;

export function emptyAwakeningState(): AwakeningState {
  return { stormblade: 0, infernal: 0, voidfang: 0 };
}

// ---------------------------------------------------------------------------------------------------
// Settings and tips (wave 1)

/** Which damage numbers the battlefield shows (never changes the fight). */
export type DamageNumbersMode = "all" | "big" | "off";
export const DAMAGE_NUMBER_MODES: readonly DamageNumbersMode[] = ["all", "big", "off"];

/** A tip (elite note, readiness hint...) stops showing once it has been seen this many times. */
export const TIP_SEEN_LIMIT = 3;

import type { AbilityId, SummonCommand, WeaponPath } from "../data/ids";
import type { CombatStats } from "../entities/types";
import type { Profile } from "./profile";
import { ABILITIES, ABILITY_SLOTS, ULTIMATE_ID } from "../data/abilities";
import { computeModifiers, computePlayerStats, type PlayerModifiers } from "./stats";
import { summonStats } from "../summons/progression";
import { summonDef } from "../data/summons";
import { ownedSpecies } from "../summons/extraction";
import { slotForm } from "./techniques";
import { activeSynergies, synergyTotals, type SynergyDef } from "../data/synergies";
import { noApex, type ApexRanks } from "../data/apex";
import type { SignatureLoadout } from "../data/signatures";
import { signatureLoadout } from "./signatures";
import { isSovereign } from "../data/sovereigns";
import { SOVEREIGN_ENDURANCE } from "../data/summons";
import { AWAKENINGS } from "../data/monarch";
import type { AwakeningLoadout } from "../combat/awakening";

export interface DeployedSummonLoadout {
  instanceId: string;
  defId: string;
  level: number;
  stats: CombatStats;
  /** Its crown (1 to 3); absent when uncrowned (data/monarch.ts). */
  crown?: number;
}

/** Everything the simulation needs to know about the player; derived from the profile, never mutated by the world. */
export interface PlayerLoadout {
  stats: CombatStats;
  abilities: AbilityId[];
  ultimateUnlocked: boolean;
  weaponPath: WeaponPath;
  mods: PlayerModifiers;
  summons: DeployedSummonLoadout[];
  command: SummonCommand;
  autoCast: boolean;
  level: number;
  /** True once the player owns any summon; the first-essence guarantee stops applying. */
  hasSummons: boolean;
  /** Species already sworn: ordinary kills of these convert straight to shards. */
  owned: string[];
  bestStage: number;
  /** Bonus rank per ability (0 = rank I). */
  abilityRanks: Partial<Record<AbilityId, number>>;
  /** Which ability fills each base slot (the base itself or a learned technique). */
  slots: Partial<Record<AbilityId, AbilityId>>;
  /** Apex ranks (all zero without Apex: the world then fights exactly as before). */
  apex: ApexRanks;
  /** Signature skills equipped (none: the world fights exactly as before). */
  signatures: SignatureLoadout;
  /** The chosen path's awakening (combat/awakening.ts); absent while dormant. */
  awakening?: AwakeningLoadout;
}

/** The deployed shadows that actually take the field (never more than the army's slots). */
export function fieldedSummons(profile: Profile, slots = computeModifiers(profile).deploySlots) {
  return profile.summons.collection.filter((s) => s.deployed).slice(0, slots);
}

/** The synergies the fielded army has active. */
export function armySynergies(profile: Profile): SynergyDef[] {
  return activeSynergies(fieldedSummons(profile).map((s) => summonDef(s.defId).role));
}

export function buildLoadout(profile: Profile): PlayerLoadout {
  const mods = computeModifiers(profile);
  const deployed = fieldedSummons(profile, mods.deploySlots);
  const syn = synergyTotals(activeSynergies(deployed.map((s) => summonDef(s.defId).role)));
  const armyMods = { damageMult: mods.summonDamageMult + syn.attack, defenseMult: mods.summonDefenseMult + syn.defense, hpMult: mods.summonHpMult + syn.hp };
  const stats = computePlayerStats(profile);
  return {
    stats,
    abilities: ABILITY_SLOTS.filter((id) => ABILITIES[id].unlockLevel <= profile.player.level).map((id) => slotForm(profile, id)),
    slots: Object.fromEntries(ABILITY_SLOTS.map((id) => [id, slotForm(profile, id)])),
    ultimateUnlocked: ABILITIES[ULTIMATE_ID].unlockLevel <= profile.player.level,
    weaponPath: profile.player.weaponPath,
    mods,
    summons: deployed.map((s) => ({
      instanceId: s.instanceId,
      defId: s.defId,
      level: s.level,
      // A crowned legendary endures as a bound Sovereign does.
      stats: isSovereign(s.defId) || (s.crown ?? 0) >= 1 ? sovereignEndurance(summonStats(s, armyMods), stats) : summonStats(s, armyMods),
      ...((s.crown ?? 0) >= 1 ? { crown: s.crown } : {}),
    })),
    command: profile.summons.command,
    autoCast: profile.player.autoCast,
    level: profile.player.level,
    hasSummons: profile.summons.collection.length > 0,
    owned: ownedSpecies(profile),
    bestStage: profile.progress.bestStage,
    abilityRanks: { ...profile.player.abilityRanks },
    apex: { ...noApex(), ...profile.player.apex },
    signatures: signatureLoadout(profile),
    ...awakeningLoadout(profile),
  };
}

/** The chosen path's awakening, when it has one: its rank, and whether its signature pairing is equipped. */
function awakeningLoadout(profile: Profile): { awakening?: AwakeningLoadout } {
  const path = profile.player.weaponPath;
  if (path === "none") return {};
  const rank = profile.player.awakening?.[path] ?? 0;
  if (rank < 1) return {};
  const paired = signatureLoadout(profile).equipped.some((e) => e.id === AWAKENINGS[path].pairs);
  return { awakening: { path, rank, paired } };
}

export function summonRole(defId: string) {
  return summonDef(defId).role;
}

/**
 * A bound Sovereign endures with its oath-bearer: on the field its health and defence are never
 * below their shares of the warrior's (SOVEREIGN_ENDURANCE). A late warrior's foes would otherwise
 * fell it with any blow, and its kit would never be seen.
 */
export function sovereignEndurance(own: CombatStats, warrior: CombatStats): CombatStats {
  const maxHp = Math.max(own.maxHp, Math.round(warrior.maxHp * SOVEREIGN_ENDURANCE.hp));
  return { ...own, maxHp, defense: Math.max(own.defense, warrior.defense * SOVEREIGN_ENDURANCE.defense), hpRegen: Math.max(own.hpRegen, warrior.hpRegen * SOVEREIGN_ENDURANCE.hp) };
}

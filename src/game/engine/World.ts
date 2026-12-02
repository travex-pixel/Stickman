import type { SignatureId } from "../data/signatures";
import { Rng } from "./rng";
import { EventQueue, type GameEvent } from "./events";
import { clamp, dist, type Vec2 } from "./math";
import type { Combatant, EssenceOrb, GroundHazard, Projectile, Telegraph, Faction, ActionState } from "../entities/types";
import { createPlayer, createEnemy, createSummon, makeElite } from "../entities/factory";
import { ELITES, ELITE_IDS, ELITE_REWARD_MULT, eliteChance } from "../data/elites";
import type { EliteAffix, EquipSlot } from "../data/ids";
import { RARITY_ORDER } from "../data/ids";
import { BOSS_ATTEMPTS } from "../summons/extraction";
import { MODES, VAULT_GOLD_MULT, cryptWaves, endlessStage, endlessWave, riftWaves, vaultWaves, type ModeDef, type ModeId } from "../data/modes";
import type { PlayerLoadout, DeployedSummonLoadout } from "../progression/loadout";
import type { AbilityId, SummonCommand, Element } from "../data/ids";
import { ABILITIES, ABILITY_SLOTS, ULTIMATE_ENERGY_COST, ULTIMATE_ID } from "../data/abilities";
import { enemyDef } from "../data/enemies";
import { bossForStage, bossScale, regionForStage, stageScale, type WaveDef } from "../data/regions";
import { TWISTS, twistForStage, type TwistId } from "../data/depths";
import { TYRANT_BREAK_FURY } from "../progression/tyrant";
import { computeDamage } from "../combat/damage";
import { addStatus, hasStatus, speedMultiplier, statusValue, tickStatuses } from "../combat/statuses";
import { nearestHostile, hostilesWithin, factionWithin, isHidden, mostDangerous } from "../combat/targeting";
import { updateEnemyAi } from "../enemies/ai";
import { updateBossAi } from "../bosses/hollowWarden";
import { PART_REACH, dismissAllParts, guardUp, newSovereignState, onManualDash, onPartFell, priorityPart, sovereignIncoming } from "../bosses/sovereigns";
import { isSovereign } from "../data/sovereigns";
import { majesty, mirrorShadowIncoming, onFury, tickAllyWells, titanBlow } from "../summons/sovereignShadows";
import { rankCooldownMult, rankPowerMult } from "../progression/abilityRanks";
import { updateSummonAi } from "../summons/ai";
import { castPlayerAbility, resolvePlayerAbility, playerDodge } from "../abilities/execute";
import { STORMBLADE_CHAIN_CHANCE, INFERNAL_BURN_FRACTION, VOIDFANG_EXECUTE_THRESHOLD } from "../progression/weaponPaths";
import { generateItem, rollRarity } from "../economy/loot";
import { ECHO_DELAY, ECHO_POWER, PRISM_MULT, STORM_EVERY, STORM_FORKS, STORM_FORK_POWER, STORM_FORK_RANGE, STORM_POWER, doubleChance, prismChance, tripleChance } from "../data/apex";
import type { EquipmentItem } from "../progression/profile";
import { SignatureRuntime, hasSignatures } from "../signatures/runtime";
import { resizeReckoningBoss, scaleReckoningBoss, type ReckoningSpec } from "../bosses/reckoning";
import { AwakeningRuntime } from "../combat/awakening";
import { CrownRuntime, courtPer, fieldsCrowned, hallStrike, legionStrike, wardensVigil } from "../summons/crowns";

export const ARENA = { minX: 44, maxX: 596, minY: 8, maxY: 142, width: 640, depth: 150, homeX: 190, homeY: 78 } as const;
export const FIXED_DT = 1 / 60;
export const CHAIN_WINDOW = 2.4;

export type RunPhase = "intro" | "wave" | "between" | "boss_intro" | "boss" | "victory" | "defeat";

export interface WorldSnapshot {
  mode: ModeId;
  /** Seconds left in timed modes, otherwise null. */
  timeLeft: number | null;
  /** Rift Tyrant: bars broken so far (fractional), otherwise null. */
  tyrantScore: number | null;
  phase: RunPhase;
  /** Campaign farming loop (as opposed to a boss challenge or another mode). */
  farming: boolean;
  /** Farming cycles completed in this world. */
  cycle: number;
  /** The tapped focus target (-1 when none). */
  focusId: number;
  stage: number;
  wave: number;
  wavesTotal: number;
  time: number;
  player: { hp: number; maxHp: number; energy: number; x: number; y: number; alive: boolean; level: number };
  cooldowns: Record<AbilityId, number>;
  cooldownMax: Record<AbilityId, number>;
  dodgeCooldown: number;
  dodgeCooldownMax: number;
  enemiesAlive: number;
  boss: { hp: number; maxHp: number; phase: number; name: string; defId: string } | null;
  orbs: { id: number; summonId: string; x: number; y: number; remaining: number; total: number; isBoss: boolean; elite: boolean; attempts: number }[];
  summons: { id: number; instanceId: string; defId: string; hp: number; maxHp: number; alive: boolean; abilityCooldown: number }[];
  command: SummonCommand;
  autoCast: boolean;
  kills: number;
  entities: number;
  projectiles: number;
  ultimateActive: boolean;
  timeScale: number;
  chain: number;
  /** Equipped signature skills in slot order (empty without any). */
  signatures: { id: SignatureId; cooldown: number; cooldownMax: number; casting: boolean }[];
}

export interface WorldOptions {
  stage: number;
  loadout: PlayerLoadout;
  seed?: number;
  mode?: ModeId;
  /** Relic Crypt: the slot every elite drop belongs to. */
  cryptSlot?: EquipSlot;
  /** Rift Tyrant: this week's boss and twist. */
  tyrant?: { bossId: string; twist: TwistId | null };
  /** Reckoning: the Sovereign, the tier and the Crowns a win pays (bosses/reckoning.ts). */
  reckoning?: ReckoningSpec;
}

interface WaveRunner {
  def: WaveDef;
  spawnQueue: { enemyId: string; at: number; elite?: EliteAffix; attackMult?: number; keeper?: boolean }[];
  elapsed: number;
}

interface LootDrop {
  item: EquipmentItem;
}

/** Ascendant Fury in progress: its clock, and where the blink-strike flurry has taken the warrior. */
export interface FuryState {
  active: boolean;
  /** Raw seconds left in the ultimate. */
  timer: number;
  /** Strikes landed so far (0 to 7). */
  strikes: number;
  /** Raw seconds to the next strike. */
  nextStrike: number;
  /** The enemy the last blink landed beside (-1 before the first). */
  leadId: number;
  /** The end of the field the next blink goes to (-1 left, 1 right; 0 until the second strike). */
  next: number;
  /** Foes taken so far from the left and right ends of the field (ends-inward order). */
  lo: number;
  hi: number;
  /** The side of its lead the coming blink must land on (-1 left, 1 right), or 0 to alternate. */
  wantSide: number;
  /** Side of its lead target the warrior last landed on: -1 left, 1 right (0 before the first). */
  side: number;
  /** Where the warrior stood when the ultimate began; shields still judge the blows from there. */
  originX: number;
  originY: number;
  /** His facing when the ultimate began (kept on his return when no foe is left). */
  originFacing: 1 | -1;
}

/** Ascendant Fury: strikes, the first strike's delay and the gap between strikes (raw seconds). */
export const FURY_STRIKES = 7;
export const FURY_FIRST = 0.25;
export const FURY_GAP = 0.16;
/** The depth step a blink takes instead when the arena wall would land him where he stands. */
export const FURY_DEPTH_STEP = 24;
/** A perfect dodge slows the world to a quarter speed for 0.35s of real time, then eases back over 0.25s. */
export const PERFECT_SLOW = 0.25;
export const PERFECT_HOLD = 0.35;
export const PERFECT_RAMP = 0.25;
/** Invulnerability left when Ascendant Fury ends (world seconds): the usual short window. */
export const FURY_AFTER_INVULN = 0.3;
/**
 * Bosses past the stage-1 Warden carry extra health, largest at the first gate and fading by a
 * fixed step per stage to none: since AUTO's arts land, the warrior's power rises most early (the
 * arts are 43% of his damage at gate 3, about a third from gate 12 on), and this keeps each gate
 * where it was.
 * Fitted per gate on the boss probe (forecast fights on the simulator's saved profiles): x1.55 at
 * stage 3, x1.29 at 20, x1.12 at 30, none from stage 39. It applies to every boss but the stage-1
 * Warden and the Rank Trial's Warden: Boss Hunts keep it (rematches of gates beaten at the lifted
 * health), and so does the Rift Tyrant: measured on saved profiles, its bars broken stay within
 * -15% to +6% of before with the lift, against +6% to +21% without it.
 */
export const BOSS_LIFT_AT_FIRST_GATE = 0.55;
export const BOSS_LIFT_FADE_PER_STAGE = 0.0155;
export function bossHealthLift(stage: number): number {
  if (stage <= 1) return 1;
  return 1 + Math.max(0, BOSS_LIFT_AT_FIRST_GATE - BOSS_LIFT_FADE_PER_STAGE * Math.max(0, stage - 3));
}
/**
 * Each blink also lands a real sword cut on its lead: a basic blow (his attack, crits, on-hit
 * effects; no energy, as nothing charges the ultimate while it runs) at this strength relative to
 * an ordinary one. It is there
 * for feel: the smallest strength that still reads as a hit beside the strike (about a fifth of
 * the lead's number). It does not spend a perfect dodge's crit.
 */
export const FURY_CUT_POWER = 0.25;
/** Economy-simulator knob (A/B): 0 keeps the warrior in place through Ascendant Fury (no blinks in the simulation). */
export const FURY_BLINKS = Number(process.env.ASCEND_FURY_BLINKS ?? 1) !== 0;
/** Economy-simulator knob (A/B): 0 always throws all seven strikes, even once the field is clear. */
export const FURY_EARLY_END = Number(process.env.ASCEND_FURY_EARLY_END ?? 1) !== 0;

/** Rift Depth twists (see data/depths.ts). */
export const BLOODBOUND_LIFESTEAL = 0.15;
export const VOLATILE_RADIUS = 46;
export const VOLATILE_FUSE = 1.0;
export const VOLATILE_POWER = 0.8;
export const SWARM_HP = 0.7;

/** A twist's effect on one foe as it enters the field. */
export function applyTwist(e: Combatant, twist: TwistId): void {
  if (twist === "frenzy") {
    e.stats.attackSpeed *= e.kind === "boss" ? 1.1 : 1.2;
    e.stats.moveSpeed *= 1.15;
  } else if (twist === "swarm" && e.kind !== "boss" && !e.enemy?.minion) {
    e.stats.maxHp = Math.max(1, Math.round(e.stats.maxHp * SWARM_HP));
    e.hp = e.stats.maxHp;
  }
}

export class World {
  readonly rng: Rng;
  readonly events = new EventQueue();
  readonly entities = new Map<number, Combatant>();
  readonly projectiles: Projectile[] = [];
  readonly orbs: EssenceOrb[] = [];
  readonly telegraphs: Telegraph[] = [];
  readonly hazards: GroundHazard[] = [];
  /** The stage being fought. Campaign farming can move it in place (see queueStage). */
  stage: number;
  loadout: PlayerLoadout;
  /** Completed farming cycles (all ordinary encounters of a stage cleared) in this world. */
  cycles = 0;
  /** Set by the controller during a cycle break: the stage the next cycle farms. */
  private nextStage: number | null = null;
  time = 0;
  /** The bound King's Court bonus for the army, recomputed when the army changes. */
  get courtBonus(): number {
    const army = this.summonEntities().filter((s) => !s.summon?.temporary);
    const king = army.find((s) => s.defId === "crownless_king" && !s.dead);
    if (!king) return 0;
    // Crowned, the King's Court grows (summons/crowns.ts).
    return courtPer(king) * Math.max(0, army.length - 1);
  }

  /** Set while a card covers the field: essence orbs wait instead of fading. */
  holdOrbs = false;
  /** The enemy the player tapped: the warrior and the army prefer it while it lives. */
  focusId = -1;
  /** Blood Pact: basic hits heal until this world time. */
  pactUntil = -1;
  timeScale = 1;
  phase: RunPhase = "intro";
  phaseTimer = 0.9;
  wave = 0;
  kills = 0;
  player: Combatant;
  energy = 0;
  cooldowns: Record<AbilityId, number>;
  dodgeCooldown = 0;
  ultimate: FuryState = { active: false, timer: 0, strikes: 0, nextStrike: 0, leadId: -1, next: 0, lo: 0, hi: 0, wantSide: 0, side: 0, originX: 0, originY: 0, originFacing: 1 };
  pendingLoot: LootDrop[] = [];
  /** Game-mode reward multiplier on enemy gold (the Gold Vault sets this). */
  modeGoldMult = 1;
  private nextId = 1;
  private waveRunner: WaveRunner | null = null;
  private bossId = -1;
  private regionWaves: WaveDef[];
  private autoCastTimer = 0;
  private autoDodgeRolled = new Set<number>();
  private nextOrbExpiryWarned = new Set<number>();
  playerMoveLockTimer = 0;
  /** Set by the tutorial director while it teaches dodging. */
  tutorialSlow = false;
  private basicHits = 0;
  /** Apex: set while an echo or Stormcrown's bolt strikes; nothing it does charges the ultimate. */
  private apexStrike = false;
  /** Apex: set while Stormcrown's bolt strikes; its blows are critical and prismatic. */
  private stormStrike = false;
  /** Apex, Stormcrown: blows landed (ordinary blows and echoes) since the world began. */
  private apexBlows = 0;
  /** Kill chain: kills landed within CHAIN_WINDOW of each other. Feeds the HUD and energy. */
  chain = 0;
  private chainTimer = 0;
  private guaranteedEssenceGiven = false;

  readonly mode: ModeId;
  readonly modeDef: ModeDef;
  readonly cryptSlot: EquipSlot;
  /** Seconds spent fighting in this run (drives the Gold Vault timer). */
  modeTime = 0;
  /** Rift Tyrant: this week's boss and twist, and how many times its bar has broken. */
  readonly tyrant: { bossId: string; twist: TwistId | null } | null;
  tyrantBreaks = 0;
  /** Reckoning: what is fought (null in any other mode), and until when its Sovereign stands staggered. */
  readonly reckoning: ReckoningSpec | null;
  staggerUntil = -1;
  /** Reckoning: its outcome has been sent (`reckoning_end`). */
  private reckoningSent = false;
  private tyrantFinal: number | null = null;
  /** Damage the warrior took this farming cycle, and the last cycle's share of their health. */
  private cycleHurt = 0;
  lastCycleHurt = 0;
  /**
   * Signature skills (src/game/signatures). Null until a signature skill is equipped: a world without
   * one has no runtime, draws nothing and sends nothing more than before.
   */
  sig: SignatureRuntime | null = null;
  /** Set while a signature skill strikes: its hits are tagged and charge nothing (kills charge as before). */
  sigStrike: SignatureId | null = null;
  /** World time the boss fight proper began (its entrance over), or -1. */
  bossEngagedAt = -1;
  /** Strikes the running Ascendant Fury throws (more when crowned by Sovereign Awakening). */
  furyStrikeCount = FURY_STRIKES;
  /** The warrior's last ability cast in this world (a Mirror Knight throws it back). */
  lastArt: AbilityId | null = null;
  /** Rift Sovereigns: ground the warrior's own feet leave (a Void Well's core) until `until`. */
  readonly sovZones: { pos: Vec2; radius: number; until: number }[] = [];
  /**
   * Sovereign shadows fielded (summons/sovereignShadows.ts), by species; all false without one, and
   * then nothing below that serves them runs.
   */
  sovShadows = { mirror_knight: false, storm_titan: false, void_queen: false, any: false };
  /** A Storm Titan shadow's planted rods (foes beside one count as marked for the signature skills). */
  readonly allyRods: { pos: Vec2; radius: number; until: number }[] = [];
  /** A Void Queen shadow's open wells. */
  readonly allyWells: { pos: Vec2; until: number; next: number; ownerId: number }[] = [];
  /** The warrior's last signature blow (a Mirror Knight shadow's echo carries a share of it). */
  lastSigHit: { amount: number; at: number } | null = null;
  /**
   * The Monarch Army's crowned rules (summons/crowns.ts). Null without a crowned shadow on the field:
   * then nothing of them runs.
   */
  crowns: CrownRuntime | null = null;
  /** The awakened path's rule (combat/awakening.ts). Null while the path is dormant. */
  awaken: AwakeningRuntime | null = null;
  /** Set while an awakened path's rule strikes: its hits charge nothing (its kills do). */
  pathStrike = false;

  private noteSovShadows(): void {
    const ids = new Set(this.loadout.summons.map((s) => s.defId));
    const k = ids.has("mirror_knight");
    const t = ids.has("storm_titan");
    const q = ids.has("void_queen");
    this.sovShadows = { mirror_knight: k, storm_titan: t, void_queen: q, any: k || t || q };
  }

  constructor(opts: WorldOptions) {
    this.stage = Math.max(1, opts.stage);
    this.loadout = opts.loadout;
    this.mode = opts.mode ?? "campaign";
    this.modeDef = MODES[this.mode];
    this.rng = new Rng(opts.seed ?? (this.stage * 7919 + 17));
    this.cryptSlot = opts.cryptSlot ?? "weapon";
    this.tyrant = opts.tyrant ?? null;
    this.reckoning = this.mode === "reckoning" && opts.reckoning ? { ...opts.reckoning } : null;
    this.regionWaves =
      this.mode === "vault" ? vaultWaves() : this.mode === "rift" ? riftWaves(this.stage) : this.mode === "crypt" ? cryptWaves(this.stage) : this.mode === "trial" ? regionForStage(this.stage).waves(this.stage).slice(0, 1) : regionForStage(this.stage).waves(this.stage);
    if (this.mode === "vault") this.modeGoldMult = VAULT_GOLD_MULT;
    this.cooldowns = { arc_slash: 0, thunder_strike: 0, shadow_dash: 0, soul_burst: 0, void_nova: 0, ascendant_fury: 0, blade_tempest: 0, chain_hook: 0, blood_pact: 0 };
    this.player = createPlayer(this.allocId(), opts.loadout, { x: ARENA.homeX, y: ARENA.homeY });
    this.entities.set(this.player.id, this.player);
    if (this.reckoning) this.events.push({ type: "reckoning_start", defId: this.reckoning.sovereign, tier: this.reckoning.tier });
    this.events.push({ type: "spawn", id: this.player.id, kind: "player", defId: "ascendant", pos: { ...this.player.pos } });
    for (const s of opts.loadout.summons) this.deploySummon(s, true);
    this.noteSovShadows();
    if (hasSignatures(opts.loadout.signatures)) this.sig = new SignatureRuntime(this);
    if (fieldsCrowned(opts.loadout.summons)) this.crowns = new CrownRuntime(this);
    if (opts.loadout.awakening) this.awaken = new AwakeningRuntime(this, { ...opts.loadout.awakening });
  }

  allocId(): number {
    return this.nextId++;
  }

  dispose(): void {
    this.sig?.dispose();
    this.timers.length = 0;
    this.entities.clear();
    this.projectiles.length = 0;
    this.orbs.length = 0;
    this.hazards.length = 0;
    this.telegraphs.length = 0;
  }

  // ---------------------------------------------------------------------
  // Public controls
  // ---------------------------------------------------------------------

  setLoadout(loadout: PlayerLoadout): void {
    // Keep the warrior's health fraction so mid-run upgrades feel rewarding without a free heal.
    const frac = this.player.hp / this.player.stats.maxHp;
    // Swapping a slot's form mid-fight carries the slot's cooldown over: no free casts.
    for (const base of ABILITY_SLOTS) {
      const before = this.slot(base);
      const after = loadout.slots?.[base] ?? base;
      if (before !== after) this.cooldowns[after] = Math.max(this.cooldowns[after], this.cooldowns[before]);
    }
    this.loadout = loadout;
    this.noteSovShadows();
    if (!this.crowns && fieldsCrowned(loadout.summons)) this.crowns = new CrownRuntime(this);
    if (loadout.awakening) {
      if (this.awaken) this.awaken.a = { ...loadout.awakening };
      else this.awaken = new AwakeningRuntime(this, { ...loadout.awakening });
    } else this.awaken = null;
    if (this.sig) this.sig.setLoadout();
    else if (hasSignatures(loadout.signatures)) this.sig = new SignatureRuntime(this);
    this.player.stats = { ...loadout.stats };
    this.player.hp = Math.min(this.player.stats.maxHp, Math.max(1, Math.round(this.player.stats.maxHp * frac)));
    this.player.level = loadout.level;
    // A Reckoning's Sovereign follows the warrior's might up, never down (bosses/reckoning.ts).
    if (this.reckoning && this.boss) resizeReckoningBoss(this.boss, loadout, this.reckoning.tier, this.reckoning.sovereign);
    for (const s of loadout.summons) {
      const ent = this.summonEntity(s.instanceId);
      if (ent) {
        const f = ent.hp / ent.stats.maxHp;
        ent.stats = { ...s.stats };
        ent.hp = Math.round(ent.stats.maxHp * f);
        ent.level = s.level;
        if (ent.summon && (s.crown ?? 0) >= 1) ent.summon.crown = s.crown;
        if (ent.defId !== s.defId) {
          // Evolution mid-run: swap identity in place.
          ent.defId = s.defId;
          ent.name = s.defId;
          ent.hp = ent.stats.maxHp;
          this.events.push({ type: "summon_deployed", id: ent.id, defId: s.defId, pos: { ...ent.pos } });
        }
      } else {
        this.deploySummon(s, false);
      }
    }
    for (const ent of this.summonEntities()) {
      if (ent.summon?.temporary) continue;
      if (!loadout.summons.some((s) => s.instanceId === ent.summon?.instanceId)) this.recallSummon(ent.summon!.instanceId);
    }
    this.setCommand(loadout.command);
  }

  setCommand(cmd: SummonCommand): void {
    const changed = this.loadout.command !== cmd || this.summonEntities().some((s) => s.summon?.command !== cmd);
    this.loadout = { ...this.loadout, command: cmd };
    for (const s of this.summonEntities()) if (s.summon) s.summon.command = cmd;
    if (changed) this.events.push({ type: "command", command: cmd });
  }

  setAutoCast(on: boolean): void {
    this.loadout = { ...this.loadout, autoCast: on };
  }

  deploySummon(s: DeployedSummonLoadout, silent: boolean): Combatant | null {
    if (this.summonEntity(s.instanceId)) return null;
    const offset = this.summonEntities().length;
    const pos = { x: this.player.pos.x - 60 - offset * 30, y: clamp(this.player.pos.y + (offset % 2 === 0 ? 28 : -28), ARENA.minY, ARENA.maxY) };
    const ent = createSummon(this.allocId(), s, pos, this.loadout.command);
    ent.state = "emerge";
    ent.stateTime = 0;
    ent.stateDuration = silent ? 0.4 : 0.9;
    this.entities.set(ent.id, ent);
    this.events.push({ type: "summon_deployed", id: ent.id, defId: s.defId, pos: { ...pos } });
    return ent;
  }

  recallSummon(instanceId: string): void {
    const ent = this.summonEntity(instanceId);
    if (!ent) return;
    this.entities.delete(ent.id);
    this.events.push({ type: "summon_recalled", instanceId });
  }

  castAbility(id: AbilityId): boolean {
    if (this.phase === "victory" || this.phase === "defeat" || this.player.dead) return false;
    const def = ABILITIES[id];
    if (def.ultimate) {
      if (!this.loadout.ultimateUnlocked || this.energy < ULTIMATE_ENERGY_COST || this.ultimate.active) return false;
    } else {
      if (!this.loadout.abilities.includes(id)) return false;
      if (this.cooldowns[id] > 0) return false;
    }
    if (this.player.state === "cast" || this.player.state === "dodge" || this.player.state === "hit") return false;
    if (id === "shadow_dash") return this.dodge();
    const ok = castPlayerAbility(this, id);
    if (ok) {
      this.lastArt = id;
      if (def.ultimate) this.energy = 0;
      else this.cooldowns[id] = this.abilityCooldown(id);
    }
    return ok;
  }

  /** Deferred simulation-time callbacks (e.g. an ember landing). Cleared with the World. */
  private timers: { at: number; fn: () => void }[] = [];

  schedule(delay: number, fn: () => void): void {
    this.timers.push({ at: this.time + delay, fn });
  }

  /** The Rift Depth's twist on this fight: campaign farming, its boss gates and hunts only. */
  get twist(): TwistId | null {
    if (this.mode === "tyrant") return this.tyrant?.twist ?? null;
    return this.mode === "campaign" || this.mode === "boss" || this.mode === "hunt" ? twistForStage(this.stage) : null;
  }

  /** Rift Tyrant score: bars broken, plus the share of the current bar. */
  get tyrantScore(): number {
    if (this.tyrantFinal !== null) return this.tyrantFinal;
    const b = this.entities.get(this.bossId);
    const bar = b && b.stats.maxHp > 0 ? 1 - Math.max(0, b.hp) / b.stats.maxHp : 0;
    return this.tyrantBreaks + Math.max(0, Math.min(1, bar));
  }

  get pendingTimers(): number {
    return this.timers.length;
  }

  private runTimers(): void {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i]!;
      if (this.time >= t.at) {
        this.timers.splice(i, 1);
        t.fn();
      }
    }
  }

  /** Window before a telegraphed hit lands in which a manual dodge counts as perfect. */
  static readonly PERFECT_WINDOW = 0.35;
  /** Set by a perfect dodge: the warrior's next basic hit is a guaranteed critical. */
  private perfectCrit = false;

  dodge(manual = true): boolean {
    if (this.phase === "victory" || this.phase === "defeat" || this.player.dead) return false;
    if (this.dodgeCooldown > 0) return false;
    if (this.player.state === "dodge") return false;
    // Not mid-flurry: the Fury holds him (and he is untouchable through it anyway).
    if (this.ultimate.active) return false;
    const p = this.player;
    const perfect = manual && this.impendingThreat(World.PERFECT_WINDOW) !== null;
    const from = { x: p.pos.x, y: p.pos.y };
    playerDodge(this);
    // A dash through a Mirror Knight's standing mirror shatters it (the player's own dash only).
    if (manual && this.bossId >= 0) onManualDash(this, from);
    if (perfect) {
      this.perfectCrit = true;
      this.gainEnergy(15);
      this.timeScale = PERFECT_SLOW;
      this.finisher = { timer: PERFECT_HOLD };
      this.perfectRamp = 0;
      this.events.push({ type: "perfect_dodge", pos: { ...p.pos } });
    }
    this.dodgeCooldown = this.abilityCooldown("shadow_dash");
    this.cooldowns.shadow_dash = this.dodgeCooldown;
    return true;
  }

  /** Whether `pos` is inside a telegraphed (not yet landed) enemy attack. */
  static insideTelegraph(t: Telegraph, pos: Vec2): boolean {
    const dx = pos.x - t.pos.x;
    const dy = pos.y - t.pos.y;
    if (t.shape === "circle") return dx * dx + dy * dy < t.radius * t.radius;
    if (t.shape === "line") return dx * t.dir >= 0 && dx * t.dir <= t.length && Math.abs(dy) < t.radius;
    return dx * t.dir >= 0 && dx * dx + dy * dy < t.length * t.length;
  }

  /**
   * A blow about to land on the warrior within `window` seconds: a melee wind-up aimed at them,
   * a boss charge bearing down, or a telegraphed zone they stand in.
   */
  impendingThreat(window: number): { id: number } | null {
    const p = this.player;
    for (const e of this.entities.values()) {
      if (e.dead || e.faction !== "enemy") continue;
      const left = e.stateDuration - e.stateTime;
      if (e.state === "windup" && left <= window && (e.pendingTargetId === p.id || e.kind === "boss") && dist(e.pos, p.pos) < e.stats.range + 120) return { id: e.id };
      if (e.kind === "boss" && e.state === "attack" && e.boss?.pattern === "charge") {
        const ahead = (p.pos.x - e.pos.x) * e.facing;
        if (ahead > 0 && ahead < 620 * window + e.radius + p.radius && Math.abs(p.pos.y - e.pos.y) < 46) return { id: e.id };
      }
    }
    for (const t of this.telegraphs) if (t.hostile && t.remaining <= window && World.insideTelegraph(t, p.pos)) return { id: t.id };
    // A bolt that will reach the warrior within the window.
    for (const pr of this.projectiles) {
      if (pr.faction !== "enemy" || pr.vel.x === 0) continue;
      const tx = (p.pos.x - pr.pos.x) / pr.vel.x;
      if (tx < 0 || tx > window) continue;
      if (Math.abs(pr.pos.y + pr.vel.y * tx - p.pos.y) < pr.radius + p.radius + 6) return { id: pr.id };
    }
    return null;
  }

  /** Where a dash should go to leave the danger the warrior is standing in, if any. */
  escapeFrom(pos: Vec2): Vec2 | null {
    let best: { t: number; to: Vec2 } | null = null;
    const consider = (urgency: number, to: Vec2) => {
      if (!best || urgency < best.t) best = { t: urgency, to };
    };
    const clear = (p: Vec2) => p.y >= ARENA.minY && p.y <= ARENA.maxY && p.x >= ARENA.minX && p.x <= ARENA.maxX && !this.telegraphs.some((o) => o.hostile && World.insideTelegraph(o, p));
    for (const t of this.telegraphs) {
      if (!t.hostile || !World.insideTelegraph(t, pos)) continue;
      if (t.shape === "line") {
        // Out of the lane, preferring the nearer side, and never into another lane.
        const up = pos.y - t.pos.y;
        const near = up === 0 ? (pos.y > (ARENA.minY + ARENA.maxY) / 2 ? -1 : 1) : Math.sign(up);
        const options: Vec2[] = [];
        for (const side of [near, -near]) for (const m of [6, 12, 22]) options.push({ x: pos.x, y: t.pos.y + side * (t.radius + m) });
        consider(t.remaining, options.find(clear) ?? (options[2] as Vec2));
      } else {
        const r = t.shape === "circle" ? t.radius : t.length;
        const dx = pos.x - t.pos.x;
        const dy = pos.y - t.pos.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = len < 1 ? 1 : dx / len;
        const uy = len < 1 ? 0 : dy / len;
        consider(t.remaining, { x: t.pos.x + ux * (r + 24), y: t.pos.y + uy * (r + 24) });
      }
    }
    for (const h of this.hazards) {
      if (h.faction !== "enemy" || dist(pos, h.pos) >= h.radius) continue;
      const dx = pos.x - h.pos.x;
      const dy = pos.y - h.pos.y;
      const len = Math.hypot(dx, dy) || 1;
      consider(99, { x: h.pos.x + (dx / len) * (h.radius + 20), y: h.pos.y + (dy / len) * (h.radius + 20) });
    }
    const out = best as { t: number; to: Vec2 } | null;
    if (!out) return null;
    return { x: clamp(out.to.x, ARENA.minX + 10, ARENA.maxX - 10), y: clamp(out.to.y, ARENA.minY, ARENA.maxY) };
  }

  claimEssence(orbId: number): EssenceOrb | null {
    const orb = this.orbs.find((o) => o.id === orbId && !o.claimed);
    if (!orb) return null;
    orb.claimed = true;
    return orb;
  }

  peekOrb(orbId: number): EssenceOrb | undefined {
    return this.orbs.find((o) => o.id === orbId && !o.claimed);
  }

  /** A failed BIND: the oath is refused. Bosses keep their remaining attempts. */
  failExtraction(orbId: number): number {
    const orb = this.peekOrb(orbId);
    if (!orb) return 0;
    orb.attempts -= 1;
    this.events.push({ type: "extract_fail", orbId, pos: { ...orb.pos }, attemptsLeft: Math.max(0, orb.attempts) });
    if (orb.attempts <= 0) orb.claimed = true;
    return Math.max(0, orb.attempts);
  }

  /** Temporary shades called by a Rift Caller: weaker copies that fight for a few seconds. */
  spawnShade(caller: Combatant, pos: Vec2, lifetime: number): Combatant {
    const level = caller.level;
    const stats = { ...caller.stats, maxHp: Math.round(caller.stats.maxHp * 0.55), attack: Math.round(caller.stats.attack * 0.6 * 10) / 10, attackSpeed: 1.2, range: 42, moveSpeed: 135, defense: 0 };
    const ent = createSummon(this.allocId(), { instanceId: `shade_${this.nextId}`, defId: "shade", level, stats }, pos, this.loadout.command);
    if (ent.summon) {
      ent.summon.temporary = true;
      ent.summon.expiresAt = this.time + lifetime;
    }
    ent.state = "emerge";
    ent.stateDuration = 0.4;
    this.entities.set(ent.id, ent);
    this.events.push({ type: "summon_deployed", id: ent.id, defId: "shade", pos: { ...pos } });
    return ent;
  }

  // ---------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------

  summonEntities(): Combatant[] {
    const out: Combatant[] = [];
    for (const e of this.entities.values()) if (e.kind === "summon" && !e.dead) out.push(e);
    return out;
  }

  summonEntity(instanceId: string): Combatant | undefined {
    for (const e of this.entities.values()) if (e.kind === "summon" && e.summon?.instanceId === instanceId) return e;
    return undefined;
  }

  enemies(): Combatant[] {
    const out: Combatant[] = [];
    for (const e of this.entities.values()) if (e.faction === "enemy" && !e.dead) out.push(e);
    return out;
  }

  /** Difficulty stage for spawns. Endless climbs as waves pass; everything else uses the run's stage. */
  get scaleStage(): number {
    return this.mode === "endless" ? endlessStage(this.stage, Math.max(1, this.wave)) : this.stage;
  }

  get wavesTotal(): number {
    return this.modeDef.waves;
  }

  /**
   * Whether this world fights a boss on its own. Campaign farming never does: bosses are only
   * fought in a "boss" world the player starts deliberately (or a Rank Trial).
   */
  get hasBoss(): boolean {
    return this.modeDef.boss;
  }

  /** True while this world is the endless campaign farming loop. */
  get farming(): boolean {
    return this.mode === "campaign";
  }

  /** Farming: the next cycle fights `stage` instead of repeating the current one. */
  queueStage(stage: number): void {
    if (!this.farming) return;
    this.nextStage = Math.max(1, Math.floor(stage));
  }

  /**
   * Farming: move to `stage` now. The current stage's remaining foes withdraw (no rewards),
   * and the new stage begins after a short beat. Used when the player pushes or retreats.
   */
  moveToStage(stage: number): void {
    if (!this.farming || this.player.dead) return;
    for (const e of this.enemies()) {
      e.dead = true;
      e.hp = 0;
      e.state = "dead";
      e.deathTime = 1;
    }
    if (this.waveRunner) this.waveRunner.spawnQueue.length = 0;
    this.nextStage = Math.max(1, Math.floor(stage));
    this.wave = this.wavesTotal;
    this.phase = "between";
    this.phaseTimer = 0.7;
  }

  private applyStage(stage: number): void {
    const from = this.stage;
    this.stage = stage;
    this.regionWaves = regionForStage(stage).waves(stage);
    this.events.push({ type: "stage_advanced", from, stage });
  }

  get boss(): Combatant | undefined {
    const b = this.entities.get(this.bossId);
    return b && !b.dead ? b : undefined;
  }

  /** The ability occupying a base slot in this run's loadout. */
  slot(base: AbilityId): AbilityId {
    return this.loadout.slots?.[base] ?? base;
  }

  /** Rank multiplier on an ability's damage. */
  abilityPower(id: AbilityId): number {
    return rankPowerMult(this.loadout.abilityRanks?.[id] ?? 0);
  }

  /** Full cooldown of an ability after gear, skills and rank. */
  abilityCooldown(id: AbilityId): number {
    const rank = rankCooldownMult(this.loadout.abilityRanks?.[id] ?? 0);
    if (id === "shadow_dash") return ABILITIES.shadow_dash.cooldown * this.loadout.mods.dodgeCooldownMult * rank;
    return ABILITIES[id].cooldown * this.loadout.mods.cooldownMult * rank;
  }

  snapshot(): WorldSnapshot {
    const boss = this.entities.get(this.bossId);
    const cdMax = {} as Record<AbilityId, number>;
    for (const id of Object.keys(ABILITIES) as AbilityId[]) {
      cdMax[id] = this.abilityCooldown(id);
    }
    return {
      mode: this.mode,
      timeLeft: this.modeDef.duration ? Math.max(0, this.modeDef.duration - this.modeTime) : null,
      tyrantScore: this.mode === "tyrant" ? this.tyrantScore : null,
      phase: this.phase,
      farming: this.farming,
      cycle: this.cycles,
      focusId: this.focusId,
      stage: this.stage,
      wave: this.wave,
      wavesTotal: Number.isFinite(this.wavesTotal) ? this.wavesTotal : 0,
      time: this.time,
      player: { hp: this.player.hp, maxHp: this.player.stats.maxHp, energy: this.energy, x: this.player.pos.x, y: this.player.pos.y, alive: !this.player.dead, level: this.player.level },
      cooldowns: { ...this.cooldowns },
      cooldownMax: cdMax,
      dodgeCooldown: this.dodgeCooldown,
      dodgeCooldownMax: cdMax.shadow_dash,
      enemiesAlive: this.enemies().length,
      boss: boss && !boss.dead ? { hp: boss.hp, maxHp: boss.stats.maxHp, phase: boss.boss?.phase ?? 1, name: boss.name, defId: boss.defId } : null,
      orbs: this.orbs.filter((o) => !o.claimed).map((o) => ({ id: o.id, summonId: o.summonId, x: o.pos.x, y: o.pos.y, remaining: o.remaining, total: o.total, isBoss: o.isBoss, elite: o.elite, attempts: o.attempts })),
      summons: Array.from(this.entities.values())
        .filter((e) => e.kind === "summon" && !e.summon?.temporary)
        .map((e) => ({ id: e.id, instanceId: e.summon?.instanceId ?? "", defId: e.defId, hp: e.hp, maxHp: e.stats.maxHp, alive: !e.dead, abilityCooldown: e.summon?.abilityCooldown ?? 0 })),
      command: this.loadout.command,
      autoCast: this.loadout.autoCast,
      kills: this.kills,
      entities: this.entities.size,
      projectiles: this.projectiles.length,
      ultimateActive: this.ultimate.active,
      chain: this.chain,
      signatures: this.sig ? this.sig.snapshot() : [],
      timeScale: this.timeScale,
    };
  }

  drainEvents(): GameEvent[] {
    return this.events.drain();
  }

  takeLoot(): LootDrop[] {
    const out = this.pendingLoot;
    this.pendingLoot = [];
    return out;
  }

  // ---------------------------------------------------------------------
  // Simulation step
  // ---------------------------------------------------------------------

  update(rawDt: number): void {
    const dt = rawDt * (this.tutorialSlow ? Math.min(this.timeScale, 0.35) : this.timeScale);
    this.time += dt;
    this.updateRunState(rawDt);
    this.updateTimers(dt, rawDt);
    this.updateUltimate(rawDt);

    for (const e of this.entities.values()) {
      if (e.dead) continue;
      e.prevPos.x = e.pos.x;
      e.prevPos.y = e.pos.y;
      const burn = tickStatuses(e, dt);
      if (burn.burnDamage > 0) this.applyRawDamage(e, burn.burnDamage, "fire", -1, false);
      if (e.stats.hpRegen > 0 && e.hp < e.stats.maxHp && e.state !== "dead") e.hp = Math.min(e.stats.maxHp, e.hp + e.stats.hpRegen * dt);
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      // A foe frozen by Time Fracture stands outside time: its wind-up and recovery wait.
      if (this.sig && hasStatus(e, "frozen")) continue;
      e.attackCooldown = Math.max(0, e.attackCooldown - dt * (1 + statusValue(e, "haste")));
      e.stateTime += dt;
    }

    for (const e of this.entities.values()) {
      if (e.dead) continue;
      if (this.sig && this.sig.holds(e)) {
        // Frozen, trapped at a singularity's edge, or being drawn into one: it does not act.
        e.vel.x = 0;
        e.vel.y = 0;
        continue;
      }
      if (e.state === "emerge") {
        if (e.stateTime >= e.stateDuration) this.setState(e, "idle");
        continue;
      }
      if (e.kind === "player") this.updatePlayer(dt);
      else if (e.kind === "summon") updateSummonAi(this, e, dt);
      else if (e.kind === "boss") updateBossAi(this, e, dt);
      else updateEnemyAi(this, e, dt);
    }

    this.runTimers();
    this.sig?.update(dt, rawDt);
    this.integrate(dt);
    this.updateProjectiles(dt);
    this.updateHazards(dt);
    if (this.awaken) this.awaken.update(dt);
    if (this.allyWells.length > 0) tickAllyWells(this, dt);
    this.updateOrbs(rawDt);
    this.updateTelegraphs(dt);
    this.cleanup(dt);
  }

  finisher: { timer: number } | null = null;
  /** Seconds into the return to full speed after a perfect dodge's slowed moment (-1: none running). */
  private perfectRamp = -1;

  /** How deep in a perfect dodge's slowed moment the fight is (1 held, falling to 0 as time returns); for the renderer's focus. */
  get perfectFocus(): number {
    return this.perfectRamp < 0 ? 0 : (1 - this.timeScale) / (1 - PERFECT_SLOW);
  }

  private updateTimers(dt: number, rawDt: number): void {
    if (this.chainTimer > 0) {
      this.chainTimer -= dt;
      if (this.chainTimer <= 0) this.chain = 0;
    }
    if (this.finisher) {
      this.finisher.timer -= rawDt;
      if (this.finisher.timer <= 0) this.finisher = null;
    }
    for (const id of Object.keys(this.cooldowns) as AbilityId[]) this.cooldowns[id] = Math.max(0, this.cooldowns[id] - rawDt);
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - rawDt);
    this.cooldowns.shadow_dash = this.dodgeCooldown;
    this.playerMoveLockTimer = Math.max(0, this.playerMoveLockTimer - dt);
    if (this.ultimate.active || (this.finisher && this.timeScale !== PERFECT_SLOW)) this.perfectRamp = -1;
    if (this.timeScale < 1 && !this.ultimate.active && !this.finisher) {
      if (this.perfectRamp >= 0) {
        // A perfect dodge lets go of time quickly at first and then gently: a cubic ease-out.
        this.perfectRamp += rawDt;
        const k = Math.min(1, this.perfectRamp / PERFECT_RAMP);
        const inv = 1 - k;
        this.timeScale = PERFECT_SLOW + (1 - PERFECT_SLOW) * (1 - inv * inv * inv);
        if (k >= 1) this.perfectRamp = -1;
      } else this.timeScale = Math.min(1, this.timeScale + rawDt * 2.5);
    } else if (this.timeScale >= 1) this.perfectRamp = -1;
  }

  private updateRunState(rawDt: number): void {
    switch (this.phase) {
      case "intro":
        this.phaseTimer -= rawDt;
        if (this.phaseTimer <= 0) {
          if (this.wavesTotal === 0 && this.hasBoss) this.startBossIntro();
          else this.startWave(1);
        }
        break;
      case "wave": {
        this.runWave(rawDt);
        this.modeTime += rawDt;
        if (this.mode === "vault" && this.modeTime >= (this.modeDef.duration ?? 45)) {
          this.endRun();
          break;
        }
        const done = this.waveRunner !== null && this.waveRunner.spawnQueue.length === 0 && this.enemies().length === 0;
        if (done) {
          this.events.push({ type: "wave_cleared", wave: this.wave });
          if (this.mode === "vault") {
            this.endRun();
            break;
          }
          this.phase = "between";
          this.phaseTimer = this.wave >= this.wavesTotal ? 1.6 : this.mode === "endless" ? 1.1 : 1.4;
          if (this.farming && this.wave >= this.wavesTotal) {
            // A cycle is complete: catch a breath, and let the controller decide where the next one is fought.
            this.cycles += 1;
            this.restoreAfterCycle();
            // A farming cycle is a fight of its own: the Warden's oath is answered again.
            if (this.crowns) this.crowns.vigilSpent = false;
            this.lastCycleHurt = this.player.stats.maxHp > 0 ? this.cycleHurt / this.player.stats.maxHp : 0;
            this.cycleHurt = 0;
            this.events.push({ type: "encounters_cleared", stage: this.stage, cycle: this.cycles, hurt: this.lastCycleHurt });
          }
        }
        break;
      }
      case "between":
        this.phaseTimer -= rawDt;
        if (this.phaseTimer <= 0) {
          if (this.wave >= this.wavesTotal) {
            if (this.farming) {
              if (this.nextStage !== null && this.nextStage !== this.stage) this.applyStage(this.nextStage);
              this.nextStage = null;
              this.startWave(1);
            } else if (this.hasBoss) this.startBossIntro();
            else this.endRun();
          } else this.startWave(this.wave + 1);
        }
        break;
      case "boss_intro":
        this.phaseTimer -= rawDt;
        if (this.phaseTimer <= 0) {
          this.phase = "boss";
          this.bossEngagedAt = this.time;
          const b = this.entities.get(this.bossId);
          if (b) this.setState(b, "idle");
        }
        break;
      case "boss": {
        const b = this.entities.get(this.bossId);
        if (this.mode === "tyrant") {
          // The clock only runs while the Tyrant is on its feet and fighting.
          this.modeTime += rawDt;
          if (this.modeTime >= (this.modeDef.duration ?? 60) && !this.player.dead) {
            // Freeze the score first: ending the run clears the field, the Tyrant's bar with it.
            this.tyrantFinal = this.tyrantScore;
            this.endRun();
          }
          break;
        }
        if (b && b.dead && this.enemies().length === 0) this.endRun();
        break;
      }
      default:
        break;
    }
    if (this.player.dead && this.phase !== "defeat" && this.phase !== "victory") {
      this.phase = "defeat";
      this.events.push({ type: "player_defeated", stage: this.stage, wave: this.wave, mode: this.mode });
      if (this.reckoning) this.sendReckoningEnd(false);
    }
  }

  /** The warrior (and army) raise their weapons: a cycle cleared, or a boss down. */
  private celebrate(duration: number): void {
    for (const e of this.entities.values()) {
      if (e.dead || (e.kind !== "player" && e.kind !== "summon") || e.summon?.temporary) continue;
      if (e.state !== "idle" && e.state !== "move" && e.state !== "recover" && duration < 10) continue;
      this.stop(e);
      this.setState(e, "victory", duration);
    }
  }

  /** Between farming cycles the warrior and army recover a quarter of what they lost. */
  private restoreAfterCycle(): void {
    this.celebrate(1.1);
    for (const e of this.entities.values()) {
      if (e.dead || (e.kind !== "player" && e.kind !== "summon")) continue;
      const heal = Math.round((e.stats.maxHp - e.hp) * 0.25);
      if (heal <= 0) continue;
      e.hp += heal;
      this.events.push({ type: "heal", targetId: e.id, amount: heal, pos: { ...e.pos } });
    }
  }

  /** Resolves the run as a success. Timed modes dismiss whatever is still on the field. */
  private endRun(): void {
    for (const e of this.enemies()) {
      e.dead = true;
      e.hp = 0;
      e.state = "dead";
      e.deathTime = 0;
    }
    this.phase = "victory";
    this.phaseTimer = 1.2;
    if (this.mode === "boss" || this.mode === "trial" || this.mode === "tyrant" || this.mode === "reckoning") this.celebrate(99);
    this.events.push({ type: "stage_cleared", stage: this.stage, mode: this.mode, wave: this.wave, time: this.modeTime });
    if (this.reckoning) this.sendReckoningEnd(true);
  }

  /** The Reckoning's fight proper so far, in world seconds (from the end of the entrance). */
  get reckoningSeconds(): number {
    return this.bossEngagedAt < 0 ? 0 : Math.round((this.time - this.bossEngagedAt) * 100) / 100;
  }

  private sendReckoningEnd(won: boolean): void {
    const r = this.reckoning;
    if (!r || this.reckoningSent) return;
    this.reckoningSent = true;
    this.events.push({ type: "reckoning_end", defId: r.sovereign, tier: r.tier, won, seconds: this.reckoningSeconds, crowns: won ? r.crowns : 0 });
  }

  private startWave(n: number): void {
    this.wave = n;
    const def = this.mode === "endless" ? endlessWave(n) : (this.regionWaves[n - 1] ?? this.regionWaves[this.regionWaves.length - 1]);
    if (!def) return;
    const queue: { enemyId: string; at: number; elite?: EliteAffix; attackMult?: number; keeper?: boolean }[] = [];
    const swarm = this.twist === "swarm";
    for (const group of def.spawns) {
      const count = swarm ? Math.ceil(group.count * 1.5) : group.count;
      for (let i = 0; i < count; i++) queue.push({ enemyId: group.enemyId, at: group.delay + i * group.interval, elite: i === 0 ? group.elite : undefined, attackMult: group.attackMult, keeper: i === 0 && group.keeper });
    }
    queue.sort((a, b) => a.at - b.at);
    this.waveRunner = { def, spawnQueue: queue, elapsed: 0 };
    this.phase = "wave";
    this.events.push({ type: "wave_start", wave: n, total: Number.isFinite(this.wavesTotal) ? this.wavesTotal : 0, stage: this.stage });
  }

  private runWave(rawDt: number): void {
    const r = this.waveRunner;
    if (!r) return;
    r.elapsed += rawDt;
    while (r.spawnQueue.length > 0 && (r.spawnQueue[0] as { at: number }).at <= r.elapsed) {
      const next = r.spawnQueue.shift() as { enemyId: string; at: number; elite?: EliteAffix; attackMult?: number; keeper?: boolean };
      const e = this.spawnEnemy(next.enemyId, { elite: next.elite });
      if (next.attackMult) e.stats.attack = Math.round(e.stats.attack * next.attackMult * 10) / 10;
      if (next.keeper && e.enemy) {
        e.enemy.keeper = true;
        e.name = "Crypt Keeper";
        e.stats.maxHp = Math.round(e.stats.maxHp * 2.2);
        e.hp = e.stats.maxHp;
        e.scale *= 1.15;
      }
    }
  }

  private startBossIntro(): void {
    const def = enemyDef(this.reckoning ? this.reckoning.sovereign : this.mode === "tyrant" && this.tyrant ? this.tyrant.bossId : bossForStage(this.stage, this.mode));
    const base = stageScale(this.stage);
    const gate = bossScale(this.stage);
    const scale = { ...base, hp: base.hp * gate.hp, attack: base.attack * gate.attack };
    // A Reckoning's Sovereign is already bound: it leaves no essence.
    const boss = createEnemy(this.allocId(), def, { x: ARENA.maxX - 70, y: ARENA.homeY }, scale, this.stage, this.mode !== "trial" && this.mode !== "reckoning");
    boss.kind = "boss";
    if (this.stage === 1 && this.mode !== "trial") {
      // The first Warden is a lesson, not a wall: always the same, shown honestly in its forecast.
      // Its blows are softened; its health is its full stage strength (it was 70% while AUTO's
      // arts never landed, and a fresh AUTO player then beat it as a matter of course).
      boss.stats.attack = Math.round(boss.stats.attack * 0.8 * 10) / 10;
    }
    if (this.mode === "trial") {
      // The trial Warden is empowered: brutal, and it remembers its second phase sooner.
      makeElite(boss, "brutal");
      boss.stats.maxHp = Math.round(boss.stats.maxHp * 1.15);
      boss.hp = boss.stats.maxHp;
    }
    if (this.reckoning) scaleReckoningBoss(boss, this.loadout, this.reckoning.tier, this.reckoning.sovereign);
    else if (this.stage > 1 && this.mode !== "trial") {
      boss.stats.maxHp = Math.round(boss.stats.maxHp * bossHealthLift(this.stage));
      boss.hp = boss.stats.maxHp;
    }
    if (this.twist === "frenzy") applyTwist(boss, "frenzy");
    boss.boss = { phase: 1, patternTimer: 1.2, pattern: "idle", patternStep: 0, introTimer: 2.4, enraged: false };
    if (isSovereign(def.id)) boss.boss.sov = newSovereignState();
    boss.state = "emerge";
    boss.stateDuration = 2.4;
    this.bossId = boss.id;
    this.entities.set(boss.id, boss);
    this.phase = "boss_intro";
    this.phaseTimer = 2.4;
    this.events.push({ type: "boss_intro", id: boss.id, defId: def.id });
    this.events.push({ type: "spawn", id: boss.id, kind: "boss", defId: def.id, pos: { ...boss.pos } });
  }

  spawnEnemy(enemyId: string, opts: { pos?: Vec2; elite?: EliteAffix | null; minion?: boolean; ownerId?: number } = {}): Combatant {
    const def = enemyDef(enemyId);
    const scale = stageScale(this.scaleStage);
    const fromLeft = this.stage >= 2 && this.rng.chance(0.25);
    const x = opts.pos?.x ?? (fromLeft ? ARENA.minX - 30 : ARENA.maxX + 30);
    const y = opts.pos?.y ?? this.rng.range(ARENA.minY + 10, ARENA.maxY - 10);
    const firstEver = def.essenceSummonId !== undefined && this.stage === 1 && this.wave === 1 && enemyId === "husk" && !this.guaranteedEssenceGiven && this.loadout.summons.length === 0 && !this.loadout.hasSummons;
    if (firstEver) this.guaranteedEssenceGiven = true;
    const twist = this.twist;
    const chance = twist === "elite_tide" ? Math.min(0.45, 3 * eliteChance(this.stage, Math.max(2, this.wave))) : eliteChance(this.stage, this.wave);
    const elite = opts.minion ? null : (opts.elite ?? (this.rng.chance(chance) ? this.rng.pick(ELITE_IDS) : null));
    const ownedAlready = def.essenceSummonId !== undefined && this.loadout.owned.includes(def.essenceSummonId);
    const eligibleChance = def.essenceChance * this.loadout.mods.essenceChanceMult * (ownedAlready ? 0.5 : 1);
    // Elites always leave a shadow behind: they are the encounters worth hoping for.
    // The Gold Vault is about gold; shadows belong to the campaign and the Essence Rift.
    const eligible = this.mode !== "vault" && !opts.minion && def.essenceSummonId !== undefined && (firstEver || elite !== null || this.mode === "rift" || this.rng.chance(eligibleChance));
    const e = createEnemy(this.allocId(), def, { x, y }, scale, this.scaleStage, eligible);
    if (opts.minion && e.enemy) {
      e.enemy.minion = true;
      e.enemy.ownerId = opts.ownerId ?? -1;
      e.stats.maxHp = Math.round(e.stats.maxHp * 0.6);
      e.hp = e.stats.maxHp;
    }
    if (elite) makeElite(e, elite);
    if (twist) applyTwist(e, twist);
    e.facing = opts.pos ? (this.player.pos.x >= x ? 1 : -1) : fromLeft ? 1 : -1;
    this.entities.set(e.id, e);
    this.events.push({ type: "spawn", id: e.id, kind: "enemy", defId: def.id, pos: { ...e.pos } });
    if (elite) this.events.push({ type: "elite_spawn", id: e.id, affix: elite, defId: def.id, pos: { ...e.pos } });
    return e;
  }

  // ---------------------------------------------------------------------
  // Player
  // ---------------------------------------------------------------------

  private updatePlayer(dt: number): void {
    const p = this.player;
    if (p.state === "victory") {
      // A short flourish after a cleared cycle; held for good after a won boss fight.
      this.stop(p);
      if (p.stateTime >= p.stateDuration && this.phase !== "victory") this.setState(p, "idle");
      return;
    }
    if (p.state === "cast") {
      resolvePlayerAbility(this);
      if (p.stateTime >= p.stateDuration) this.setState(p, "idle");
      return;
    }
    if (p.state === "dodge") {
      if (p.stateTime >= p.stateDuration) this.setState(p, "idle");
      return;
    }
    if (p.state === "hit" || p.state === "stagger") {
      if (p.stateTime >= p.stateDuration) this.setState(p, "idle");
      return;
    }
    // A cast AUTO starts this tick stands: its cast (or dodge) state must not be overwritten by the
    // movement and attack logic below, or the ability never resolves and the lock never holds.
    if (this.loadout.autoCast && this.autoCast(dt)) return;
    // A Void Well's core: his own feet carry him out of it, against the pull.
    if (this.sovZones.length > 0 && this.leaveZone(dt)) return;

    const target = this.acquireTarget(p);
    p.targetId = target ? target.id : -1;
    if (!target) {
      // Drift back toward the home position when nothing threatens.
      const home = { x: ARENA.homeX, y: ARENA.homeY };
      if (dist(p.pos, home) > 12) this.moveToward(p, home, dt, 0.6);
      else this.setState(p, "idle");
      return;
    }
    const d = dist(p.pos, target.pos);
    p.facing = target.pos.x >= p.pos.x ? 1 : -1;
    if (p.state === "windup" || p.state === "attack" || p.state === "recover") {
      this.progressAttack(p);
      return;
    }
    if (d > p.stats.range + target.radius * 0.5) {
      if (this.playerMoveLockTimer <= 0) this.moveToward(p, target.pos, dt, 1);
      return;
    }
    p.vel.x = 0;
    p.vel.y = 0;
    if (p.attackCooldown <= 0) this.beginAttack(p, target, 0.13, 0.12, 0.12);
    else if (p.state !== "idle") this.setState(p, "idle");
  }

  /** Walks the warrior out of a Sovereign's zone he stands in. Returns whether he is walking out. */
  private leaveZone(dt: number): boolean {
    const p = this.player;
    for (let i = this.sovZones.length - 1; i >= 0; i--) if (this.time >= this.sovZones[i]!.until) this.sovZones.splice(i, 1);
    const z = this.sovZones.find((o) => dist(o.pos, p.pos) < o.radius + 10);
    if (!z || p.state === "windup" || p.state === "attack") return false;
    // Straight out from the middle; from the very middle, back toward his own side of the field.
    let dx = p.pos.x - z.pos.x;
    let dy = p.pos.y - z.pos.y;
    if (Math.hypot(dx, dy) < 1) {
      dx = ARENA.homeX - z.pos.x || -1;
      dy = 0;
    }
    const len = Math.hypot(dx, dy);
    const out = { x: clamp(z.pos.x + (dx / len) * (z.radius + 30), ARENA.minX, ARENA.maxX), y: clamp(z.pos.y + (dy / len) * (z.radius + 30), ARENA.minY, ARENA.maxY) };
    this.moveToward(p, out, dt, 1);
    return true;
  }

  /** AUTO's choices, four times a second. Returns whether it cast or dodged this tick. */
  private autoCast(dt: number): boolean {
    this.autoCastTimer -= dt;
    if (this.autoCastTimer > 0) return false;
    this.autoCastTimer = 0.25;
    const enemies = this.enemies();
    if (enemies.length === 0) return false;
    const near = hostilesWithin(this.player, enemies, 170).length;
    const p = this.player;
    // AUTO dodges at the last moment, and only about half the time: reading the fight is the player's edge.
    const threat = this.dodgeCooldown <= 0 ? this.impendingThreat(0.3) : null;
    if (threat && !this.autoDodgeRolled.has(threat.id)) {
      this.autoDodgeRolled.add(threat.id);
      if (this.autoDodgeRolled.size > 64) this.autoDodgeRolled.clear();
      if (p.hp / p.stats.maxHp < 0.95 && this.rng.chance(0.5)) {
        return this.dodge(false);
      }
    }
    // With signature skills equipped, a Fury charged a while is cast on fewer foes (SIG_FURY_PATIENCE).
    // A Mirror Knight's standing mirror would flash the flurry back: AUTO keeps the Fury for after it.
    if (this.loadout.ultimateUnlocked && this.energy >= ULTIMATE_ENERGY_COST && (enemies.length >= 3 || this.boss || (this.sig && this.sig.furyPatient())) && !guardUp(this.boss)) {
      if (this.castAbility(ULTIMATE_ID)) return true;
    }
    const soul = this.slot("soul_burst");
    const arc = this.slot("arc_slash");
    const bolt = this.slot("thunder_strike");
    const ready = (id: AbilityId) => this.cooldowns[id] <= 0;
    if (soul === "soul_burst" && p.hp / p.stats.maxHp < 0.55 && ready(soul) && near > 0 && this.castAbility(soul)) return true;
    if (soul === "blood_pact" && near >= 1 && ready(soul) && (p.hp / p.stats.maxHp < 0.7 || near >= 3) && this.castAbility(soul)) return true;
    if (near >= 3 && ready("void_nova") && this.castAbility("void_nova")) return true;
    if (near >= 2 && ready(arc) && this.castAbility(arc)) return true;
    if (bolt === "chain_hook" && ready(bolt) && enemies.some((e) => e.enemy && (e.enemy.archetype === "ranger" || e.enemy.archetype === "arcanist" || e.enemy.archetype === "summoner")) && this.castAbility(bolt)) return true;
    if (near >= 1 && ready(bolt) && this.castAbility(bolt)) return true;
    if (near >= 1 && ready(arc) && enemies.length >= 1 && this.castAbility(arc)) return true;
    return false;
  }

  // ---------------------------------------------------------------------
  // Shared combat helpers (used by AI modules)
  // ---------------------------------------------------------------------

  /** Marks an enemy as the focus target (or clears focus with -1). Returns whether it took. */
  setFocus(id: number): boolean {
    if (id < 0) {
      this.focusId = -1;
      return true;
    }
    const e = this.entities.get(id);
    if (!e || e.dead || e.faction !== "enemy") return false;
    this.focusId = id;
    return true;
  }

  /** The living, reachable focus target, if any. */
  focusTarget(): Combatant | null {
    if (this.focusId < 0) return null;
    const e = this.entities.get(this.focusId);
    if (!e || e.dead) {
      this.focusId = -1;
      return null;
    }
    return hasStatus(e, "submerged") ? null : e;
  }

  acquireTarget(self: Combatant): Combatant | null {
    if (self.faction === "ally") {
      const f = this.focusTarget();
      if (f) return f;
      // A Sovereign's charging rod or kneeling courtier close by is struck down first (as the
      // King's guards); one farther off waits for a tap (or the army's Aggressive command).
      if (this.boss?.boss?.sov) {
        const part = priorityPart(this, self.pos, PART_REACH);
        if (part) return part;
      }
    }
    const current = self.targetId >= 0 ? this.entities.get(self.targetId) : undefined;
    if (current && !current.dead && current.faction !== self.faction && !isHidden(current)) {
      const n = nearestHostile(self, this.entities.values());
      if (n && n.id !== current.id && dist(self.pos, n.pos) < dist(self.pos, current.pos) * 0.6) return n;
      return current;
    }
    return nearestHostile(self, this.entities.values());
  }

  setState(e: Combatant, state: ActionState, duration = 0): void {
    e.state = state;
    e.stateTime = 0;
    e.stateDuration = duration;
  }

  moveToward(e: Combatant, target: Vec2, dt: number, speedMult = 1): void {
    const dx = target.x - e.pos.x;
    const dy = target.y - e.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const sp = e.stats.moveSpeed * speedMult * speedMultiplier(e);
    e.vel.x = (dx / len) * sp;
    e.vel.y = (dy / len) * sp;
    if (Math.abs(dx) > 2) e.facing = dx > 0 ? 1 : -1;
    if (e.state === "idle") this.setState(e, "move");
    else if (e.state !== "move") e.state = "move";
  }

  moveAway(e: Combatant, from: Vec2, dt: number, speedMult = 1): void {
    const dx = e.pos.x - from.x;
    const dy = e.pos.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const sp = e.stats.moveSpeed * speedMult * speedMultiplier(e);
    e.vel.x = (dx / len) * sp;
    e.vel.y = (dy / len) * sp * 0.6;
    e.facing = from.x >= e.pos.x ? 1 : -1;
    if (e.state !== "move") this.setState(e, "move");
  }

  stop(e: Combatant): void {
    e.vel.x = 0;
    e.vel.y = 0;
    if (e.state === "move") this.setState(e, "idle");
  }

  /** Begins a basic attack: windup -> hit -> recover. */
  beginAttack(e: Combatant, target: Combatant, windup: number, strike: number, recover: number, onHit?: () => void): void {
    e.vel.x = 0;
    e.vel.y = 0;
    e.pendingTargetId = target.id;
    e.pendingHitLanded = false;
    e.facing = target.pos.x >= e.pos.x ? 1 : -1;
    // Fast Hands (Husk Blade): +20% attack speed after a second on the same target.
    const fastHands = e.defId === "husk_blade" && e.kind === "summon" && (e.summon?.sameTargetTime ?? 0) > 1 ? 1.2 : 1;
    e.attackCooldown = 1 / Math.max(0.1, e.stats.attackSpeed * fastHands * (1 + statusValue(e, "haste")));
    this.setState(e, "windup", windup);
    // A fresh record: a payload from an interrupted attack can never fire on a later one.
    e.attack = { strike, recover, onHit };
  }

  /** Attach the strike payload to the attack that was just begun. */
  setAttackHit(e: Combatant, fn: () => void): void {
    if (e.attack) e.attack.onHit = fn;
  }

  progressAttack(e: Combatant): void {
    if (e.state === "windup" && e.stateTime >= e.stateDuration) {
      this.setState(e, "attack", e.attack?.strike ?? 0.12);
      this.events.push({ type: "attack_swing", id: e.id, kind: e.kind, heavy: e.enemy?.archetype === "brute" || e.kind === "boss", pos: { ...e.pos }, facing: e.facing });
      this.landBasicHit(e);
    } else if (e.state === "attack" && e.stateTime >= e.stateDuration) {
      this.setState(e, "recover", e.attack?.recover ?? 0.1);
    } else if (e.state === "recover" && e.stateTime >= e.stateDuration) {
      this.setState(e, "idle");
    }
  }

  private landBasicHit(e: Combatant): void {
    if (e.pendingHitLanded) return;
    e.pendingHitLanded = true;
    const target = this.entities.get(e.pendingTargetId);
    const ranged = isRangedAttacker(e);
    const fn = e.attack?.onHit;
    if (fn) {
      e.attack!.onHit = undefined;
      fn();
      if (ranged) return;
    }
    if (!target || target.dead) return;
    const reach = e.stats.range + target.radius + 26;
    if (dist(e.pos, target.pos) > reach) return;
    if (e.kind === "player") this.playerBasicHit(target);
    else if (e.kind === "summon") this.summonBasicHit(e, target);
    else this.dealDamage(e, target, 1, "physical", e.enemy?.archetype === "brute" || e.kind === "boss");
  }

  /**
   * A landed basic blow (or the Ascendant Fury's cut, at `power` times a basic blow; or an Apex
   * echo, `echo` 1 or 2): damage and every on-hit effect. Only an ordinary blow spends the crit a
   * perfect dodge earned, and only an ordinary blow can echo. An echo is a real blow for its
   * on-hit effects, but nothing it does charges the ultimate.
   */
  private playerBasicHit(target: Combatant, power = 1, ordinary = true, echo: 0 | 1 | 2 = 0): void {
    if (echo === 0) {
      this.basicBlow(target, power, ordinary, 0);
      return;
    }
    const was = this.apexStrike;
    this.apexStrike = true;
    try {
      this.basicBlow(target, power, false, echo);
    } finally {
      this.apexStrike = was;
    }
  }

  private basicBlow(target: Combatant, power: number, ordinary: boolean, echo: 0 | 1 | 2): void {
    const p = this.player;
    const fx = this.loadout.mods.gearEffects;
    const forceCrit = ordinary && this.perfectCrit;
    if (ordinary) this.perfectCrit = false;
    const res = this.dealDamage(p, target, (forceCrit ? 1.5 : 1) * power, echo === 2 ? "lightning" : "physical", forceCrit, 1, forceCrit, undefined, echo || undefined);
    if (!res) return;
    // Hall of Blades: a crowned Mirror Knight's images strike each blow again.
    if (this.crowns) hallStrike(this, target, res.amount);
    this.gainEnergy(6);
    this.basicHits += 1;
    if (this.time < this.pactUntil && !p.dead) {
      const heal = Math.round(res.amount * 0.25);
      if (heal > 0) {
        p.hp = Math.min(p.stats.maxHp, p.hp + heal);
        this.events.push({ type: "heal", targetId: p.id, amount: heal, pos: { ...p.pos } });
      }
    }
    if (fx.has("bloodthirst") && !p.dead) {
      const heal = res.amount * 0.06;
      p.hp = Math.min(p.stats.maxHp, p.hp + heal);
    }
    if (fx.has("huntmark") && res.crit && !target.dead) addStatus(target, { kind: "mark", remaining: 3, value: 0.2, sourceId: p.id });
    if (fx.has("thunderclap") && this.basicHits % 5 === 0) {
      let current = target;
      const struck = new Set<number>();
      for (let i = 0; i < 3 && current; i++) {
        struck.add(current.id);
        this.events.push({ type: "chain", from: i === 0 ? { x: current.pos.x, y: current.pos.y - 140 } : { ...current.pos }, to: { ...current.pos }, color: 0xa8c4e6 });
        if (!current.dead) this.dealDamage(p, current, 1.2, "lightning", false);
        current = factionWithin(current.pos, "enemy", this.entities.values(), 140).find((o) => !struck.has(o.id)) as Combatant;
      }
    }
    const path = this.loadout.weaponPath;
    if (path === "stormblade" && this.rng.chance(STORMBLADE_CHAIN_CHANCE)) {
      const others = hostilesWithin(p, this.entities.values(), 160).filter((o) => o.id !== target.id && !o.dead);
      let to = target;
      if (others.length > 0) {
        const o = others[0] as Combatant;
        this.events.push({ type: "chain", from: { ...target.pos }, to: { ...o.pos }, color: 0x4ee6ff });
        this.dealDamage(p, o, 0.6, "lightning", false);
        to = o;
      }
      // Thunderhead: every arc builds the storm.
      if (this.awaken) this.awaken.onArc(to);
    } else if (path === "infernal") {
      addStatus(target, { kind: "burn", remaining: 3, value: p.stats.attack * INFERNAL_BURN_FRACTION, sourceId: p.id });
      for (const o of factionWithin(target.pos, target.faction, this.entities.values(), 55)) {
        if (o.id !== target.id && o.faction === "enemy") this.dealDamage(p, o, 0.35, "fire", false);
      }
      // Sunfire: the burns stack.
      if (this.awaken) this.awaken.onBurn(target);
    } else if (path === "voidfang" && !target.dead && target.kind !== "boss" && target.hp / target.stats.maxHp < VOIDFANG_EXECUTE_THRESHOLD) {
      this.events.push({ type: "hit", targetId: target.id, sourceId: p.id, amount: Math.round(target.hp), crit: true, pos: { ...target.pos }, element: "void", faction: "enemy", targetKind: target.kind, heavy: true });
      target.hp = 0;
      this.kill(target, p.id);
      // Event Horizon: the executed collapses into a singularity.
      if (this.awaken) this.awaken.onExecute(target.pos);
    } else if (path === "voidfang" && this.awaken && target.kind === "boss") {
      // ...and a boss, never executed, collapses one at its feet when worn low.
      this.awaken.onBossBlow(target);
    }
    // Apex. Every draw waits on its rank: a warrior without Apex draws nothing more than before.
    const apex = this.loadout.apex;
    if (ordinary && power === 1 && echo === 0) {
      // Double Strike: an ordinary blow (never the Fury's cut, never an echo) may strike again.
      const c = doubleChance(apex);
      if (c > 0 && (c >= 1 || this.rng.chance(c))) this.queueEcho(target.id, 1);
    } else if (echo === 1) {
      // Triple Strike: a Double Strike's echo may strike a third time.
      const c = tripleChance(apex);
      if (c > 0 && (c >= 1 || this.rng.chance(c))) this.queueEcho(target.id, 2);
    }
    if (apex.crown > 0 && (ordinary || echo > 0)) {
      this.apexBlows += 1;
      if (this.apexBlows % STORM_EVERY === 0) this.stormBolt(target);
    }
  }

  /** An echo lands ECHO_DELAY world seconds after the blow it follows (scheduled on the world, so deterministic). */
  private queueEcho(targetId: number, index: 1 | 2): void {
    this.schedule(ECHO_DELAY, () => this.landEcho(targetId, index));
  }

  /**
   * An echo strikes the blow's target if it still stands in reach; otherwise the nearest foe in
   * reach (`jumped`); with none, it is lost. It is lost too if the warrior has fallen, the fight is
   * over, or the Ascendant Fury has begun (the flurry is its own).
   */
  private landEcho(targetId: number, index: 1 | 2): void {
    const p = this.player;
    if (p.dead || this.ultimate.active || this.phase === "victory" || this.phase === "defeat") return;
    const inReach = (e: Combatant) => !e.dead && e.faction === "enemy" && !isHidden(e) && dist(p.pos, e.pos) <= p.stats.range + e.radius + 26;
    const first = this.entities.get(targetId);
    let target: Combatant | null = first && inReach(first) ? first : null;
    const jumped = target === null;
    if (!target) {
      let best = Infinity;
      for (const e of this.entities.values()) {
        if (!inReach(e)) continue;
        const d = dist(p.pos, e.pos);
        if (d < best) {
          best = d;
          target = e;
        }
      }
    }
    if (!target) return;
    this.events.push({ type: "echo_strike", id: p.id, targetId: target.id, index, pos: { ...p.pos }, targetPos: { ...target.pos }, facing: target.pos.x >= p.pos.x ? 1 : -1, jumped });
    this.playerBasicHit(target, ECHO_POWER[index], false, index);
  }

  /**
   * Stormcrown: a bolt on the blow's target (or, if it fell, the nearest foe to where it stood),
   * critical and prismatic, forking to up to STORM_FORKS other foes near it. It charges nothing.
   */
  private stormBolt(target: Combatant): void {
    const p = this.player;
    let lead: Combatant | null = !target.dead && !isHidden(target) ? target : null;
    if (!lead) {
      let best = Infinity;
      for (const e of this.entities.values()) {
        if (e.dead || e.faction !== "enemy" || isHidden(e)) continue;
        const d = dist(target.pos, e.pos);
        if (d <= STORM_FORK_RANGE && d < best) {
          best = d;
          lead = e;
        }
      }
    }
    if (!lead) return;
    const forks: Combatant[] = [];
    const others = [...this.entities.values()].filter((e) => e.id !== lead!.id && !e.dead && e.faction === "enemy" && !isHidden(e) && dist(lead!.pos, e.pos) <= STORM_FORK_RANGE);
    others.sort((a, b) => dist(lead!.pos, a.pos) - dist(lead!.pos, b.pos) || a.id - b.id);
    for (const e of others.slice(0, STORM_FORKS)) forks.push(e);
    this.events.push({ type: "storm_bolt", id: p.id, targetPos: { ...lead.pos }, forks: forks.map((e) => ({ ...e.pos })) });
    const was = [this.apexStrike, this.stormStrike];
    this.apexStrike = true;
    this.stormStrike = true;
    try {
      this.dealDamage(p, lead, STORM_POWER, "lightning", true, 1, true);
      for (const e of forks) this.dealDamage(p, e, STORM_FORK_POWER, "lightning", false, 1, true);
    } finally {
      [this.apexStrike, this.stormStrike] = was as [boolean, boolean];
    }
  }

  private summonBasicHit(s: Combatant, target: Combatant): void {
    const sum = s.summon;
    if (!sum) return;
    let power = 1;
    if (sum.lastTargetId === target.id) sum.sameTargetTime += 0.5;
    else {
      sum.lastTargetId = target.id;
      sum.sameTargetTime = 0;
    }
    sum.hitCounter += 1;
    if (s.defId === "gravewalker" && sum.hitCounter % 3 === 0) {
      this.dealDamage(s, target, 1, "physical", false);
    }
    if (hasStatus(target, "opening") && sum.role === "reaper") power *= 1.5;
    if (s.defId === "ember_acolyte") {
      for (const o of factionWithin(target.pos, target.faction, this.entities.values(), 60)) if (o.id !== target.id) this.dealDamage(s, o, 0.4, "fire", false);
    }
    this.dealDamage(s, target, power, s.defId === "ember_acolyte" ? "fire" : "physical", false);
    if (s.defId === "storm_titan") titanBlow(this, s, target);
    if (s.defId === "tidestalker" && !target.dead) addStatus(target, { kind: "slow", remaining: 1.5, value: 0.2, sourceId: s.id });
  }

  gainEnergy(amount: number, kill = false): void {
    if (!this.loadout.ultimateUnlocked) return;
    // Apex echoes and Stormcrown's bolt charge nothing by striking (their hits, crits and the
    // on-hit effects they set off): at three blows a swing AUTO would otherwise cast the Fury back
    // to back. A kill is a kill, whoever lands it, and charges as before.
    if (this.apexStrike && !kill) return;
    // An awakened path's rule charges nothing by striking either.
    if (this.pathStrike && !kill) return;
    // Signature skills' hits charge nothing either (their kills charge as any kill does).
    if (this.sigStrike !== null && !kill) return;
    // Ascendant Fury never pays for the next one: nothing charges it while it runs (its cut, its
    // strikes' crits and kills, the army's kills alike). Charging resumes the moment it ends.
    if (this.ultimate.active) return;
    const before = this.energy;
    this.energy = clamp(this.energy + amount * this.loadout.mods.ultimateGainMult, 0, ULTIMATE_ENERGY_COST);
    if (before < ULTIMATE_ENERGY_COST && this.energy >= ULTIMATE_ENERGY_COST) this.events.push({ type: "ultimate_ready" });
  }

  /** Full damage pipeline with crits, marks, shields, invulnerability and death. Returns null if no damage was dealt. */
  dealDamage(source: Combatant, target: Combatant, power: number, element: Element, heavy: boolean, bonusMult = 1, forceCrit?: boolean, blockFromX?: number, echo?: 1 | 2): { amount: number; crit: boolean } | null {
    if (target.dead || source.dead) return null;
    // Invariant: nothing ever damages its own side.
    if (source.faction === target.faction) return null;
    if (hasStatus(target, "invuln") || hasStatus(target, "submerged")) return null;
    let bonus = bonusMult;
    if (hasStatus(target, "mark") && source.faction === "ally") bonus *= 1 + statusValue(target, "mark");
    // Rally: a banner's colours (an enemy Bannerman's, or the army's Banner Bearer's).
    if (hasStatus(source, "rally")) bonus *= 1 + statusValue(source, "rally");
    // Court: the bound Crownless King lends the army 3% attack per other deployed shadow.
    if (source.faction === "ally" && this.courtBonus > 0) bonus *= 1 + this.courtBonus;
    if (source.faction === "ally") bonus *= 1 + 0.04 * this.shadeCount();
    // Dark Majesty: a fielded Void Queen shadow's presence weighs on the foes near her.
    if (this.sovShadows.void_queen && source.faction === "ally") bonus *= majesty(this, target);
    if (this.sig && source.faction === "ally") bonus *= this.sig.allyBonus(source, target);
    // Black Coronation: while the field kneels, the army's blows land harder.
    if (this.crowns && source.faction === "ally") bonus *= this.crowns.allyMult();
    const block = this.blockFactor(target, blockFromX ?? source.pos.x, heavy);
    bonus *= block;
    const fx = this.loadout.mods.gearEffects;
    if (source.kind === "player" && fx.has("executioner") && target.hp / target.stats.maxHp < 0.3) bonus *= 1.4;
    // Warden's Presence: a bound Warden on the field shields every ally (warrior included) by 15%.
    if (target.faction === "ally" && source.faction === "enemy" && this.summonEntities().some((s) => s.defId === "hollow_warden" && !s.dead)) bonus *= 0.85;
    if (target.kind === "player" && fx.has("bulwark")) {
      bonus *= 0.85;
      if (heavy && this.rng.chance(0.35)) addStatus(target, { kind: "shield", remaining: 4, value: Math.round(target.stats.maxHp * 0.08), sourceId: target.id });
    }
    const res = computeDamage(
      { attack: source.stats.attack, power, critChance: source.stats.critChance, critDamage: source.stats.critDamage, targetDefense: target.stats.defense, bonusMultiplier: bonus, forceCrit: forceCrit || undefined },
      this.rng,
    );
    // Apex, Prismatic Edge: a share of the warrior's critical blows (abilities' too) turn
    // prismatic and hit PRISM_MULT times as hard. Stormcrown's bolt always is. No rank, no draw.
    let prismatic = false;
    if (res.crit && source === this.player) {
      const c = prismChance(this.loadout.apex);
      if (this.stormStrike || (c > 0 && (c >= 1 || this.rng.chance(c)))) {
        prismatic = true;
        res.amount = Math.max(1, Math.round(res.amount * PRISM_MULT));
      }
    }
    this.applyRawDamage(target, res.amount, element, source.id, res.crit, heavy, echo || prismatic ? { ...(echo ? { echo } : {}), ...(prismatic ? { prismatic } : {}) } : undefined);
    if (source.kind === "player" && res.crit) this.gainEnergy(3);
    // The Bastion's Bulwark: whoever strikes it is slowed.
    if (target.defId === "bastion" && target.kind === "summon" && source.faction === "enemy" && !source.dead) addStatus(source, { kind: "slow", remaining: 2, value: 0.25, sourceId: target.id });
    const affix = source.enemy?.elite;
    if (affix && ELITES[affix].lifesteal > 0 && !source.dead) {
      const heal = res.amount * ELITES[affix].lifesteal;
      source.hp = Math.min(source.stats.maxHp, source.hp + heal);
      this.events.push({ type: "heal", targetId: source.id, amount: Math.round(heal), pos: { ...source.pos } });
    }
    // Bloodbound depth: every foe drinks a share of the blows it lands.
    if (source.faction === "enemy" && !source.dead && res.amount > 0 && this.twist === "bloodbound") {
      const heal = res.amount * BLOODBOUND_LIFESTEAL;
      source.hp = Math.min(source.stats.maxHp, source.hp + heal);
      if (heal >= 1) this.events.push({ type: "heal", targetId: source.id, amount: Math.round(heal), pos: { ...source.pos } });
    }
    return res;
  }

  /**
   * Shieldbearers (and the player's Bastion) block most damage from the front.
   * Heavy blows break the guard and leave it open for a few seconds.
   */
  blockFactor(target: Combatant, fromX: number, heavy: boolean): number {
    const shielded = target.enemy?.archetype === "shieldbearer" || target.summon?.role === "sentinel";
    if (!shielded || target.dead || hasStatus(target, "opening") || target.state === "stagger") return 1;
    const fromFront = (fromX - target.pos.x) * target.facing > -4;
    if (!fromFront) return 1;
    if (heavy && target.faction === "enemy") {
      addStatus(target, { kind: "opening", remaining: 3.5, value: 0.25, sourceId: -1 });
      this.setState(target, "stagger", 0.6);
      this.events.push({ type: "guard_break", id: target.id, pos: { ...target.pos } });
      return 1.25;
    }
    this.events.push({ type: "blocked", id: target.id, pos: { ...target.pos } });
    return target.faction === "enemy" ? 0.2 : 0.4;
  }

  /** Living shades (a Rift Caller's Chorus counts them; Legion Awakening's soldiers are not shades). */
  shadeCount(): number {
    let n = 0;
    for (const e of this.entities.values()) if (e.summon?.temporary && !e.dead && !(this.sig && this.sig.isSoldier(e)) && e.summon.sovOwnerId === undefined) n++;
    return n;
  }

  applyRawDamage(target: Combatant, amount: number, element: Element, sourceId: number, crit: boolean, heavy = false, apexTag?: { echo?: 1 | 2; prismatic?: boolean }): void {
    if (target.dead || hasStatus(target, "submerged")) return;
    // A Sovereign's mirror or court spares it most of a blow (and the mirror flashes some back).
    if (target.boss?.sov && amount > 0) amount = Math.max(1, Math.round(sovereignIncoming(this, target, amount, sourceId)));
    // A fielded Mirror Knight shadow: its mirror lightens the warrior's wounds and flashes a share back.
    if (this.sovShadows.mirror_knight && target === this.player && amount > 0) amount = Math.max(1, Math.round(mirrorShadowIncoming(this, amount, sourceId)));
    // The Tyrant's clock starts when it does: no free score during its entrance.
    if (this.mode === "tyrant" && target.kind === "boss" && this.phase !== "boss") return;
    let remaining = amount;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
      const s = target.statuses.find((x) => x.kind === "shield");
      if (s) s.value = target.shield;
      if (target.shield <= 0) target.statuses = target.statuses.filter((x) => x.kind !== "shield");
    }
    // Warden's Vigil: a crowned Warden's oath takes the blow that would fell the warrior, once a fight.
    if (this.crowns && target === this.player && target.hp - remaining <= 0) {
      const keep = wardensVigil(this, remaining);
      if (keep !== null) {
        remaining = 0;
        target.hp = Math.max(target.hp, keep);
      }
    }
    target.hp -= remaining;
    if (target.kind === "player") this.cycleHurt += Math.max(0, remaining);
    target.hitFlash = 0.12;
    const sig = this.sig ? this.sig.tagFor(sourceId) : null;
    if (sig && this.sovShadows.mirror_knight && sourceId === this.player.id && amount >= 1) this.lastSigHit = { amount, at: this.time };
    if (amount >= 1 && sourceId !== -1) {
      this.events.push({ type: "hit", targetId: target.id, sourceId, amount: Math.round(amount), crit, pos: { x: target.pos.x, y: target.pos.y }, element, faction: target.faction, targetKind: target.kind, heavy, ...apexTag, ...(sig ? { sig } : {}) });
    }
    if (this.sig && amount > 0) this.sig.onDamage(target, amount, sourceId);
    if (target.kind === "player" && heavy && remaining > 0 && target.state !== "dodge" && target.state !== "cast") {
      this.setState(target, "hit", 0.22);
    }
    if (target.faction === "enemy" && heavy && target.kind !== "boss" && target.state !== "dead") {
      this.setState(target, "stagger", 0.35);
    }
    if (target.hp <= 0 && target.kind === "boss" && this.mode === "tyrant") this.tyrantBreak(target);
    if (target.hp <= 0) this.kill(target, sourceId);
  }

  kill(target: Combatant, killerId: number): void {
    if (target.dead) return;
    target.dead = true;
    target.hp = 0;
    target.deathTime = 0;
    target.state = "dead";
    target.vel.x = 0;
    target.vel.y = 0;
    const sig = this.sig ? this.sig.deathTag(target, killerId) : null;
    this.events.push({ type: "death", id: target.id, kind: target.kind, defId: target.defId, pos: { ...target.pos }, killerId, elite: !!target.enemy?.elite || undefined, ...(sig ? { sig } : {}) });
    if (target.enemy?.sovPart) {
      // A Sovereign's rod, courtier or image: worth nothing but the blow (no gold, loot or essence).
      if (!target.enemy.sovPart.dismissed && killerId >= 0) this.gainEnergy(killerId === this.player.id ? 6 : 3, true);
      onPartFell(this, target);
      return;
    }
    if (target.boss?.sov) dismissAllParts(this, target);
    if (target.faction === "enemy") {
      this.kills += 1;
      if (target.kind === "enemy" && !target.enemy?.minion && this.twist === "volatile") this.volatileBurst(target);
      this.onEnemyKilled(target, killerId);
      if (this.sig) this.sig.onKill(target, sig);
    }
  }

  private onEnemyKilled(e: Combatant, killerId: number): void {
    const def = enemyDef(e.defId);
    const scale = stageScale(this.scaleStage);
    const eliteMult = e.enemy?.elite ? ELITE_REWARD_MULT : 1;
    const minionMult = e.enemy?.minion ? 0.25 : 1;
    const gold = Math.round(def.gold * scale.reward * this.loadout.mods.goldFind * this.rng.range(0.85, 1.15) * eliteMult * minionMult * this.modeGoldMult);
    const xp = Math.round(def.xp * scale.reward * eliteMult * minionMult);
    this.events.push({ type: "gold", amount: gold, pos: { ...e.pos } });
    this.events.push({ type: "xp", amount: xp, pos: { ...e.pos } });
    this.gainEnergy(killerId === this.player.id ? 10 : 4, true);
    if (!e.enemy?.minion || this.chain > 0) {
      this.chain += 1;
      this.chainTimer = CHAIN_WINDOW;
      if (this.chain >= 5) this.gainEnergy(2, true);
      if (this.chain === 5 || this.chain === 10 || this.chain === 20 || (this.chain > 20 && this.chain % 10 === 0)) this.events.push({ type: "kill_streak", count: this.chain });
    }
    // Finishing blow: the last enemy of a wave (or the boss) falls in slow motion.
    const queueEmpty = !this.waveRunner || this.waveRunner.spawnQueue.length === 0;
    if (e.kind === "boss" || (queueEmpty && this.enemies().length === 0 && this.phase === "wave")) {
      this.timeScale = e.kind === "boss" ? 0.22 : 0.4;
      this.finisher = { timer: e.kind === "boss" ? 0.9 : 0.45 };
      this.events.push({ type: "finisher", pos: { ...e.pos }, boss: e.kind === "boss" });
    }
    if (this.loadout.mods.lifeOnKill > 0 && !this.player.dead) {
      const heal = this.player.stats.maxHp * this.loadout.mods.lifeOnKill;
      this.player.hp = Math.min(this.player.stats.maxHp, this.player.hp + heal);
      this.events.push({ type: "heal", targetId: this.player.id, amount: Math.round(heal), pos: { ...this.player.pos } });
    }
    const isBoss = e.kind === "boss";
    if (isBoss) {
      this.events.push({ type: "shake", strength: 18 });
      this.events.push({ type: "freeze", duration: 0.35 });
      // A Reckoning pays Crowns, nothing else.
      if (!this.reckoning) {
        const item = generateItem(this.rng, this.stage, rollRarity(this.rng, this.stage, true));
        this.pendingLoot.push({ item });
        this.events.push({ type: "loot", pos: { ...e.pos } });
      }
    } else if (this.mode === "crypt") {
      // The Crypt is about targeted gear: only elites drop, always for today's slot, a tier up.
      if (e.enemy?.elite) {
        const base = e.enemy.keeper ? rollRarity(this.rng, this.stage, true) : rollRarity(this.rng, this.stage, false);
        const rarity = e.enemy.keeper ? base : RARITY_ORDER[Math.min(RARITY_ORDER.length - 1, RARITY_ORDER.indexOf(base) + 1)]!;
        this.pendingLoot.push({ item: generateItem(this.rng, this.stage, rarity, this.cryptSlot) });
        this.events.push({ type: "loot", pos: { ...e.pos } });
      }
    } else if (this.rng.chance(e.enemy?.elite ? 0.45 : e.enemy?.minion ? 0.02 : 0.09)) {
      const item = generateItem(this.rng, this.stage, rollRarity(this.rng, this.stage, false));
      this.pendingLoot.push({ item });
      this.events.push({ type: "loot", pos: { ...e.pos } });
    }
    if (e.enemy?.eligible && def.essenceSummonId) {
      // A species already sworn does not need the ceremony again: ordinary kills become shards.
      if (!isBoss && !e.enemy.elite && this.loadout.owned.includes(def.essenceSummonId)) {
        this.events.push({ type: "shard_gain", summonId: def.essenceSummonId, amount: this.mode === "rift" ? 2 : 1, pos: { ...e.pos } });
        return;
      }
      const orb: EssenceOrb = { id: this.allocId(), summonId: def.essenceSummonId, enemyDefId: def.id, pos: { ...e.pos }, remaining: isBoss ? 30 : 14, total: isBoss ? 30 : 14, claimed: false, isBoss, elite: !!e.enemy?.elite, attempts: isBoss ? BOSS_ATTEMPTS : 1 };
      this.orbs.push(orb);
      this.events.push({ type: "essence_available", orbId: orb.id, summonId: orb.summonId, pos: { ...orb.pos }, isBoss });
    }
  }

  spawnProjectile(owner: Combatant, target: Vec2, speed: number, kind: Projectile["kind"], power: number, arc = 0): Projectile {
    const dx = target.x - owner.pos.x;
    const dy = target.y - owner.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    const res = computeDamage(
      { attack: owner.stats.attack, power, critChance: owner.stats.critChance, critDamage: owner.stats.critDamage, targetDefense: 0 },
      this.rng,
    );
    const start = { x: owner.pos.x + owner.facing * 14, y: owner.pos.y - 2 };
    const proj: Projectile = {
      id: this.allocId(),
      ownerId: owner.id,
      faction: owner.faction,
      pos: start,
      prevPos: { ...start },
      vel: { x: (dx / len) * speed, y: (dy / len) * speed },
      damage: res.amount,
      radius: 10,
      life: Math.min(3, len / speed + 0.3),
      kind,
      pierce: 0,
      hitIds: [],
      crit: res.crit,
      arc,
    };
    this.projectiles.push(proj);
    this.events.push({ type: "projectile_spawn", id: proj.id, kind, pos: { ...start } });
    return proj;
  }

  addTelegraph(pos: Vec2, radius: number, duration: number, shape: Telegraph["shape"] = "circle", dir: 1 | -1 = 1, length = 0, color = 0xff4d6d, hostile = true): Telegraph {
    const t: Telegraph = { id: this.allocId(), pos: { ...pos }, radius, remaining: duration, total: duration, shape, dir, length, color, hostile };
    this.telegraphs.push(t);
    this.events.push({ type: "telegraph", pos: { ...pos }, radius, duration });
    return t;
  }

  /**
   * The Tyrant's bar breaks: it rises again at once, carrying the overflow, and hits harder for the
   * rest of the fight. The score is the number of breaks.
   */
  private tyrantBreak(b: Combatant): void {
    this.tyrantBreaks += 1;
    const overflow = Math.min(b.stats.maxHp * 0.9, -b.hp);
    b.hp = b.stats.maxHp - overflow;
    b.stats.attack = Math.round(b.stats.attack * (1 + TYRANT_BREAK_FURY) * 10) / 10;
    this.events.push({ type: "tyrant_break", id: b.id, count: this.tyrantBreaks, pos: { ...b.pos } });
    this.events.push({ type: "shake", strength: 9 });
    this.events.push({ type: "freeze", duration: 0.08 });
    this.gainEnergy(12);
  }

  /** Volatile depth: a slain foe bursts after a fuse, shown as a ring the warrior can leave or dodge through. */
  private volatileBurst(e: Combatant): void {
    const at = { ...e.pos };
    const attack = e.stats.attack;
    this.addTelegraph(at, VOLATILE_RADIUS, VOLATILE_FUSE, "circle", 1, 0, TWISTS.volatile.tint);
    this.schedule(VOLATILE_FUSE, () => {
      if (this.phase === "victory" || this.phase === "defeat") return;
      this.events.push({ type: "hazard", pos: { ...at }, radius: VOLATILE_RADIUS, kind: "fire", duration: 0.35 });
      this.events.push({ type: "shake", strength: 2.5 });
      for (const o of this.entities.values()) {
        if (o.dead || o.faction !== "ally" || dist(o.pos, at) > VOLATILE_RADIUS) continue;
        if (hasStatus(o, "invuln") || hasStatus(o, "submerged")) continue;
        const res = computeDamage({ attack, power: VOLATILE_POWER, critChance: 0, critDamage: 1, targetDefense: o.stats.defense, bonusMultiplier: 1 }, this.rng);
        this.applyRawDamage(o, res.amount, "fire", e.id, false, false);
      }
    });
  }

  addHazard(pos: Vec2, radius: number, duration: number, dps: number, faction: Faction, sourceId: number, kind: GroundHazard["kind"]): void {
    this.hazards.push({ id: this.allocId(), pos: { ...pos }, radius, remaining: duration, dps, faction, sourceId, kind, tick: 0 });
    this.events.push({ type: "hazard", pos: { ...pos }, radius, kind, duration });
  }

  applyKnockback(target: Combatant, from: Vec2, strength: number): void {
    // Mid-flurry the warrior goes only where his blinks take him.
    if (target === this.player && this.ultimate.active) return;
    if (target.kind === "boss") strength *= 0.25;
    if (target.enemy?.elite && ELITES[target.enemy.elite].knockbackImmune) return;
    if (target.enemy?.archetype === "shieldbearer" && !hasStatus(target, "opening")) strength *= 0.3;
    const dx = target.pos.x - from.x;
    const dy = target.pos.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    target.knockback.x += (dx / len) * strength;
    target.knockback.y += (dy / len) * strength * 0.5;
  }

  // ---------------------------------------------------------------------
  // Integration & world objects
  // ---------------------------------------------------------------------

  private integrate(dt: number): void {
    const list = Array.from(this.entities.values()).filter((e) => !e.dead);
    for (const e of list) {
      const moving = e.state === "move" || e.state === "dodge";
      if (moving) {
        e.pos.x += e.vel.x * dt;
        e.pos.y += e.vel.y * dt;
      }
      e.pos.x += e.knockback.x * dt;
      e.pos.y += e.knockback.y * dt;
      e.knockback.x *= Math.pow(0.0005, dt);
      e.knockback.y *= Math.pow(0.0005, dt);
      if (Math.abs(e.knockback.x) < 1) e.knockback.x = 0;
      if (Math.abs(e.knockback.y) < 1) e.knockback.y = 0;
      const marginX = e.faction === "enemy" && e.stateTime < 1.5 && e.state === "move" ? 60 : 0;
      e.pos.x = clamp(e.pos.x, ARENA.minX - marginX, ARENA.maxX + marginX);
      e.pos.y = clamp(e.pos.y, ARENA.minY, ARENA.maxY);
    }
    // Soft separation so bodies don't stack.
    for (let i = 0; i < list.length; i++) {
      const a = list[i] as Combatant;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j] as Combatant;
        const minD = (a.radius + b.radius) * 0.9;
        const dx = b.pos.x - a.pos.x;
        const dy = (b.pos.y - a.pos.y) * 1.6;
        const d = Math.hypot(dx, dy);
        if (d < minD && d > 0.001) {
          const push = ((minD - d) / d) * 0.5;
          const wa = b.kind === "boss" ? 1 : a.kind === "boss" ? 0 : 0.5;
          a.pos.x -= dx * push * wa;
          a.pos.y -= (dy / 1.6) * push * wa;
          b.pos.x += dx * push * (1 - wa);
          b.pos.y += (dy / 1.6) * push * (1 - wa);
        }
      }
    }
    // Separation can nudge bodies past the edge; the arena bounds always win.
    for (const e of list) e.pos.y = clamp(e.pos.y, ARENA.minY, ARENA.maxY);
    // Mid-flurry a crowd at the wall must not shove the warrior out through it.
    if (this.ultimate.active) this.player.pos.x = clamp(this.player.pos.x, ARENA.minX, ARENA.maxX);
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i] as Projectile;
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.life -= dt;
      let consumed = false;
      for (const e of this.entities.values()) {
        if (e.dead || e.faction === p.faction || p.hitIds.includes(e.id)) continue;
        if (Math.abs(e.pos.x - p.pos.x) < e.radius + p.radius && Math.abs(e.pos.y - p.pos.y) < e.radius * 0.8 + p.radius) {
          p.hitIds.push(e.id);
          const owner = this.entities.get(p.ownerId);
          if (hasStatus(e, "invuln") || hasStatus(e, "submerged")) continue;
          const fromX = p.pos.x - Math.sign(p.vel.x || 1) * 30;
          const dmg = Math.max(1, Math.round(p.damage * Math.max(0.15, 30 / (30 + e.stats.defense)) * this.blockFactor(e, fromX, false)));
          this.applyRawDamage(e, dmg, p.kind === "ember" ? "fire" : p.kind === "warden_bolt" ? "void" : "physical", owner?.id ?? -1, p.crit, p.kind === "warden_bolt");
          if (p.kind === "ember") addStatus(e, { kind: "burn", remaining: 2.5, value: p.damage * 0.25, sourceId: p.ownerId });
          // Herald's Heat: the bound Herald's embers scorch whoever stands beside the target.
          if (owner?.defId === "ember_herald" && owner.kind === "summon") {
            for (const o of factionWithin(e.pos, e.faction, this.entities.values(), 56)) if (o.id !== e.id) this.applyRawDamage(o, Math.max(1, Math.round(dmg * 0.4)), "fire", owner.id, false);
          }
          this.events.push({ type: "projectile_hit", id: p.id, pos: { ...p.pos }, kind: p.kind });
          if (p.pierce <= 0) {
            consumed = true;
            break;
          }
          p.pierce -= 1;
        }
      }
      if (consumed || p.life <= 0 || p.pos.x < -60 || p.pos.x > ARENA.width + 60) this.projectiles.splice(i, 1);
    }
  }

  private updateHazards(dt: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i] as GroundHazard;
      h.remaining -= dt;
      h.tick -= dt;
      if (h.tick <= 0) {
        h.tick = 0.5;
        for (const e of this.entities.values()) {
          if (e.dead || e.faction === h.faction) continue;
          if (Math.abs(e.pos.x - h.pos.x) < h.radius && Math.abs(e.pos.y - h.pos.y) < h.radius * 0.6) {
            this.applyRawDamage(e, Math.max(1, Math.round(h.dps * 0.5)), h.kind === "fire" ? "fire" : "void", h.sourceId, false);
            if (h.kind === "fire") addStatus(e, { kind: "burn", remaining: 2, value: h.dps * 0.3, sourceId: h.sourceId });
            if (h.kind === "tide") addStatus(e, { kind: "slow", remaining: 0.8, value: 0.4, sourceId: h.sourceId });
          }
        }
      }
      if (h.remaining <= 0) this.hazards.splice(i, 1);
    }
  }

  private updateOrbs(rawDt: number): void {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i] as EssenceOrb;
      if (o.claimed) {
        this.orbs.splice(i, 1);
        continue;
      }
      // Essence waits while the player reads the moment; it fades only during normal fighting.
      // Before the first oath is sworn, nothing fades: the first one must never be missed.
      if (this.phase !== "victory" && this.loadout.hasSummons && !this.holdOrbs) o.remaining -= rawDt;
      if (o.remaining <= 0) {
        this.events.push({ type: "essence_expired", orbId: o.id });
        this.orbs.splice(i, 1);
      }
    }
  }

  private updateTelegraphs(dt: number): void {
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const t = this.telegraphs[i] as Telegraph;
      t.remaining -= dt;
      if (t.remaining <= 0) this.telegraphs.splice(i, 1);
    }
  }

  private cleanup(dt: number): void {
    for (const e of this.entities.values()) {
      if (e.summon?.temporary && !e.dead && this.time >= e.summon.expiresAt) this.kill(e, -1);
    }
    for (const [id, e] of this.entities) {
      if (!e.dead) continue;
      e.deathTime += dt;
      if (e.kind === "player") continue;
      if (e.kind === "summon") {
        if (e.summon?.temporary) {
          if (e.deathTime > 0.8) this.entities.delete(id);
          continue;
        }
        // Summons return after a short while, weakened but present. Companions are permanent.
        if (e.deathTime > 9) {
          e.dead = false;
          e.hp = Math.round(e.stats.maxHp * 0.5);
          e.pos = { x: this.player.pos.x - 50, y: this.player.pos.y };
          e.prevPos = { ...e.pos };
          this.setState(e, "emerge", 0.7);
          e.statuses = [];
          this.events.push({ type: "summon_deployed", id: e.id, defId: e.defId, pos: { ...e.pos } });
        }
        continue;
      }
      if (e.deathTime > 1.4) this.entities.delete(id);
    }
  }

  // ---------------------------------------------------------------------
  // Ultimate: time dilation and a blink-strike flurry
  // ---------------------------------------------------------------------

  /**
   * Ascendant Fury: time slows and the warrior blinks from foe to foe, cutting on each arrival.
   * Every strike still hits every enemy on the field (the blink only chooses where he lands), so
   * its damage is that of seven blows to all, whatever the positions.
   */
  beginUltimate(): void {
    const p = this.player;
    this.ultimate = { active: true, timer: 1.6, strikes: 0, nextStrike: FURY_FIRST, leadId: -1, next: 0, lo: 0, hi: 0, wantSide: 0, side: 0, originX: p.pos.x, originY: p.pos.y, originFacing: p.facing };
    this.furyStrikeCount = FURY_STRIKES;
    // Sovereign Awakening's aura crowns the ultimate: more strikes in the same flurry.
    if (this.sig) this.furyStrikeCount = this.sig.onUltimate();
    this.timeScale = 0.3;
    this.stopPlayerDrift();
    this.events.push({ type: "shake", strength: 6 });
    // The Sovereign shadows on the field cast their ultimates with it.
    if (this.sovShadows.any) onFury(this);
  }

  private stopPlayerDrift(): void {
    const p = this.player;
    p.vel.x = 0;
    p.vel.y = 0;
    p.knockback.x = 0;
    p.knockback.y = 0;
  }

  private updateUltimate(rawDt: number): void {
    const u = this.ultimate;
    if (!u.active) return;
    // The blinks alone move the warrior: nothing carries him between them.
    this.stopPlayerDrift();
    u.timer -= rawDt;
    u.nextStrike -= rawDt;
    if (u.nextStrike <= 0 && u.strikes < this.furyStrikeCount) {
      if (FURY_EARLY_END && u.strikes > 0 && this.enemies().length === 0) {
        // Nothing left to cut: the flurry ends here rather than slow time over an empty field.
        this.endUltimate(true);
        return;
      }
      u.strikes += 1;
      u.nextStrike = FURY_GAP;
      const final = u.strikes === this.furyStrikeCount;
      const p = this.player;
      const lead = this.furyLead(final);
      if (lead) {
        const from = { ...p.pos };
        if (FURY_BLINKS) this.furyBlink(lead);
        this.events.push({ type: "fury_step", id: p.id, from, to: { ...p.pos }, targetId: lead.id, targetPos: { ...lead.pos }, facing: p.facing, index: u.strikes, final });
        this.furyCut(lead, final);
      }
      const enemies = this.enemies();
      for (const e of enemies) {
        // Shields judge the blow from where the warrior began, as before the flurry moved him.
        this.dealDamage(p, e, ABILITIES.ascendant_fury.power * this.abilityPower("ascendant_fury"), "soul", final, 1, undefined, u.originX);
        // The finisher throws them away from where he (and his army) stood, as before the flurry.
        if (final) this.applyKnockback(e, { x: u.originX, y: u.originY }, 260);
      }
      // The Legion Strike: with a crowned shadow on the field, the whole army cuts with the last blow.
      if (final && this.crowns) legionStrike(this, lead);
      this.events.push({ type: "cast", id: p.id, ability: "ascendant_fury", pos: { ...p.pos }, facing: p.facing, targetPos: lead ? { ...lead.pos } : enemies[0] ? { ...enemies[0].pos } : null, strike: u.strikes });
      this.events.push({ type: "shake", strength: final ? 14 : 4 });
    }
    if (u.timer <= 0) this.endUltimate(false);
  }

  /**
   * The ultimate is over: the warrior blinks back to where he began (beside his army), facing the
   * nearest foe, with the usual short invulnerability, free to act at once. Ended early (the field
   * is clear), the remaining strikes are not thrown.
   */
  private endUltimate(early: boolean): void {
    const u = this.ultimate;
    const p = this.player;
    u.active = false;
    const from = { ...p.pos };
    const home = this.furyHome();
    p.pos.x = home.x;
    p.pos.y = home.y;
    p.prevPos.x = home.x;
    p.prevPos.y = home.y;
    this.stopPlayerDrift();
    const near = nearestHostile(p, this.entities.values());
    p.facing = near ? (near.pos.x >= p.pos.x ? 1 : -1) : u.originFacing;
    p.targetId = near ? near.id : -1;
    // The usual short invulnerability, exactly: the cast's own (its 1.6s cast time, in world time)
    // would otherwise outlive the slowed flurry by about a second while he fights on.
    p.statuses = p.statuses.filter((s) => s.kind !== "invuln");
    addStatus(p, { kind: "invuln", remaining: FURY_AFTER_INVULN, value: 1, sourceId: p.id });
    // The cast ends with the ultimate (its 1.6s cast time is world time, which would hold him idle
    // for about a second after the flurry): he is free the moment he returns.
    if (p.state === "cast" && p.pendingAbility === "ascendant_fury") this.setState(p, "idle");
    this.events.push({ type: "fury_end", id: p.id, early, strikes: u.strikes, from, to: { ...p.pos }, facing: p.facing });
  }

  /**
   * Where the return blink lands: the cast origin, clamped to the arena; if a foe's body now
   * stands on it (closer than the separation the integrator keeps), the nearest free spot,
   * searched in 10-unit steps along x (away from the nearest foe first), then along depth.
   */
  private furyHome(): Vec2 {
    const u = this.ultimate;
    const p = this.player;
    const ox = clamp(u.originX, ARENA.minX, ARENA.maxX);
    const oy = clamp(u.originY, ARENA.minY, ARENA.maxY);
    const foes = this.enemies();
    const free = (x: number, y: number) =>
      foes.every((e) => Math.hypot(e.pos.x - x, (e.pos.y - y) * 1.6) >= (p.radius + e.radius) * 0.9);
    if (free(ox, oy)) return { x: ox, y: oy };
    let nearest: Combatant | null = null;
    for (const e of foes) if (!nearest || Math.abs(e.pos.x - ox) + Math.abs(e.pos.y - oy) < Math.abs(nearest.pos.x - ox) + Math.abs(nearest.pos.y - oy)) nearest = e;
    const away = nearest && nearest.pos.x > ox ? -1 : 1;
    for (let k = 1; k <= 20; k++) {
      for (const s of [away, -away]) {
        const x = clamp(ox + s * k * 10, ARENA.minX, ARENA.maxX);
        if (free(x, oy)) return { x, y: oy };
      }
      for (const s of [1, -1]) {
        const y = clamp(oy + s * k * 6, ARENA.minY, ARENA.maxY);
        if (free(ox, y)) return { x: ox, y };
      }
    }
    return { x: ox, y: oy };
  }

  /** Strength of the Fury's sword cut for this world (FURY_CUT_POWER; 0 leaves it out, for tests). */
  furyCutPower = FURY_CUT_POWER;

  /** The sword cut on arrival: a swing and a basic blow on the lead, judged from where he now stands. */
  private furyCut(lead: Combatant, heavy: boolean): void {
    if (this.furyCutPower <= 0 || lead.dead) return;
    const p = this.player;
    this.events.push({ type: "attack_swing", id: p.id, kind: "player", heavy, pos: { ...p.pos }, facing: p.facing, cut: true });
    this.playerBasicHit(lead, this.furyCutPower, false);
  }

  /**
   * The enemy the next blink lands beside. The first goes to the focus target, else the boss,
   * else the nearest foe; the seventh to the boss, else the most dangerous foe. Those between take
   * the foes from the two ends of the field inward (leftmost, rightmost, second leftmost, ...),
   * starting with the end farther from him, so every blink crosses as much of the field as there
   * is; in a crowd he lands on the outer side of each, sweeping through the group. A lone foe is
   * crossed on alternate sides. Foes still walking in from beyond the edge are only chosen when
   * nothing else is left.
   */
  private furyLead(final: boolean): Combatant | null {
    const u = this.ultimate;
    const p = this.player;
    u.wantSide = 0;
    const all = this.enemies().filter((e) => !isHidden(e));
    if (all.length === 0) return null;
    const inside = all.filter((e) => e.pos.x >= ARENA.minX && e.pos.x <= ARENA.maxX);
    const living = inside.length > 0 ? inside : all;
    const boss = this.boss;
    const bossOk = boss && !isHidden(boss) ? boss : null;
    if (final) return bossOk ?? mostDangerous(p, living);
    if (u.leadId < 0) return this.focusTarget() ?? bossOk ?? nearestHostile(p, living);
    const n = living.length;
    if (n === 1) return living[0]!;
    living.sort((a, b) => a.pos.x - b.pos.x || a.id - b.id);
    if (u.lo + u.hi >= n) {
      // Every foe has been taken once: start again from the ends.
      u.lo = 0;
      u.hi = 0;
    }
    if (u.next === 0) u.next = Math.abs(p.pos.x - living[0]!.pos.x) >= Math.abs(p.pos.x - living[n - 1]!.pos.x) ? -1 : 1;
    const at = () => (u.next < 0 ? Math.min(u.lo, n - 1) : Math.max(n - 1 - u.hi, 0));
    if (living[at()]!.id === u.leadId) {
      // Never the foe he is already beside: take the next one in from that end.
      if (u.next < 0) u.lo += 1;
      else u.hi += 1;
    }
    const lead = living[at()]!;
    if (u.next < 0) u.lo += 1;
    else u.hi += 1;
    u.wantSide = u.next;
    u.next = -u.next;
    return lead;
  }

  /**
   * Teleport the warrior beside `lead`, on the side the lead choice asked for (the outer side in a
   * crowd), else opposite his last landing (so a lone boss is crossed on every strike), inside the
   * arena, facing it. Where the arena edge leaves no room on
   * that side (the clamp would put him on top of it or past it), he lands on the other; if that
   * is where he already stands, he steps across in depth beside it, so every blink visibly moves
   * him and he stays in reach of it.
   */
  private furyBlink(lead: Combatant): void {
    const u = this.ultimate;
    const p = this.player;
    // Melee reach (capped, so a long-reach build still lands at sword's length) plus its body.
    const offset = lead.radius + Math.max(p.radius + 8, Math.min(p.stats.range, 60) * 0.6);
    let side = u.wantSide !== 0 ? u.wantSide : u.side === 0 ? (p.pos.x <= lead.pos.x ? -1 : 1) : -u.side;
    const placeX = (s: number) => clamp(lead.pos.x + s * offset, ARENA.minX, ARENA.maxX);
    let x = placeX(side);
    if ((x - lead.pos.x) * side < lead.radius * 0.5) {
      side = -side;
      x = placeX(side);
    }
    let y = clamp(lead.pos.y, ARENA.minY, ARENA.maxY);
    if (u.side !== 0 && Math.abs(x - p.pos.x) < 10 && Math.abs(y - p.pos.y) < 10) {
      // The wall sent him back where he already stands: step across in depth instead, staying
      // within sword's reach of the foe (a step further out would leave his own blows short).
      const dir = y + FURY_DEPTH_STEP <= ARENA.maxY && (u.strikes % 2 === 0 || y - FURY_DEPTH_STEP < ARENA.minY) ? 1 : -1;
      y = clamp(y + dir * FURY_DEPTH_STEP, ARENA.minY, ARENA.maxY);
    }
    p.pos.x = x;
    p.pos.y = y;
    p.prevPos.x = p.pos.x;
    p.prevPos.y = p.pos.y;
    p.facing = side < 0 ? 1 : -1;
    p.targetId = lead.id;
    u.side = side;
    u.leadId = lead.id;
  }
}

function isRangedAttacker(e: Combatant): boolean {
  if (e.enemy) return e.enemy.archetype === "ranger" || e.enemy.archetype === "arcanist";
  if (e.summon) return e.summon.role === "ranger" || e.summon.role === "arcanist";
  return false;
}

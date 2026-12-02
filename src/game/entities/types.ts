import type { SovereignMechanic } from "../data/sovereigns";
import type { Vec2 } from "../engine/math";
import type { AbilityId, EliteAffix, EnemyArchetype, SummonCommand, SummonRole } from "../data/ids";

export type Faction = "ally" | "enemy";
export type EntityKind = "player" | "summon" | "enemy" | "boss";

export type ActionState = "idle" | "move" | "windup" | "attack" | "recover" | "hit" | "cast" | "dodge" | "dead" | "stagger" | "emerge" | "victory";

export interface CombatStats {
  maxHp: number;
  attack: number;
  /** attacks per second */
  attackSpeed: number;
  critChance: number;
  critDamage: number;
  defense: number;
  moveSpeed: number;
  range: number;
  hpRegen: number;
}

/**
 * `void_mark`, `shadow_mark`, `trapped`, `frozen` and `slowed` are signature skills' statuses on foes
 * (data/signatures.ts, `SignatureStatus`); `vanished` holds the warrior out of reach in Death Parade.
 */
export type StatusKind = "burn" | "slow" | "mark" | "shield" | "invuln" | "opening" | "taunt" | "stun" | "haste" | "submerged" | "rally" | "void_mark" | "shadow_mark" | "trapped" | "frozen" | "slowed" | "vanished";

export interface Status {
  kind: StatusKind;
  remaining: number;
  /** burn: damage per second; slow: fraction; shield: hp; mark: bonus damage fraction; haste: fraction */
  value: number;
  sourceId: number;
}

export interface SummonState {
  instanceId: string;
  defId: string;
  role: SummonRole;
  command: SummonCommand;
  abilityCooldown: number;
  hitCounter: number;
  lastTargetId: number;
  /** Support aura pulse timer. */
  pulse?: number;
  sameTargetTime: number;
  /** Shades called by a Rift Caller expire; permanent shadows have Infinity. */
  expiresAt: number;
  temporary: boolean;
  /** A body a Sovereign shadow raised (a Mirror image, a shadow courtier): its raiser's id. Never a shade. */
  sovOwnerId?: number;
  /** Sovereign shadows only (summons/sovereignShadows.ts): the kit's own clocks. */
  sov?: { cd1: number; cd2: number; ult: number; guardUntil: number; lastUlt: number; /** A crowned Sovereign's fourth ability. */ cd3?: number };
  /** Its crown, 1 to 3 (data/monarch.ts); absent when uncrowned. */
  crown?: number;
}

export interface EnemyState {
  defId: string;
  archetype: EnemyArchetype;
  eligible: boolean;
  tier: number;
  /** For ranged archetypes: time until repositioning. */
  repositionTimer: number;
  preferredDistance: number;
  chargeDir: 1 | -1;
  elite: EliteAffix | null;
  /** Summoned by another enemy: worth little and never extractable. */
  minion: boolean;
  ownerId: number;
  /** Seconds until a summoner may call again. */
  callTimer: number;
  /** Where a summoner's minions will rise (telegraphed during the call). */
  callPoints?: Vec2[];
  /** Ranged repositioning target. */
  dest?: Vec2;
  /** Relic Crypt keeper: tougher, drops boss-grade gear. */
  keeper?: boolean;
  /** Elite affix signature move: seconds until the next one. */
  eliteTimer?: number;
  /** Armored elites raise their guard once, when half broken. */
  eliteGuarded?: boolean;
  /** Lurker dive: hidden and gliding, then surfacing at a telegraphed spot. */
  dive?: { phase: "hidden" | "surfacing"; timer: number; at: Vec2 };
  /**
   * Rift Sovereigns: a body a Sovereign's mechanic raised (a storm rod, a kneeling courtier, a
   * mirror image). It is worth nothing (no gold, loot or essence) and `fixture` bodies never move.
   */
  sovPart?: { kind: "rod" | "courtier" | "image"; fixture: boolean; index: number; ownerId: number; dismissed?: boolean };
}

/** A Sovereign's own state through its fight (bosses/sovereigns.ts). */
export interface SovereignBossState {
  /** World time each mechanic was last used. */
  lastUsed: Partial<Record<SovereignMechanic, number>>;
  /** Mirror Guard: world time it falls (-1: down), reflects sent, and when each source last was. */
  guardUntil: number;
  /** A shattered mirror leaves the Knight exposed until this world time. */
  exposedUntil: number;
  guardReflects: number;
  reflectAt: Map<number, number>;
  /** Mirror Split: the images' ids while they stand. */
  images: number[];
  /** Storm Rods: the rods' ids while they charge. */
  rods: number[];
  /** Void Court: the courtiers' ids while they kneel. */
  court: number[];
  /** Void Well: the health thresholds already answered (0.66, 0.33). */
  wells: number;
  /** The mechanic in flight: its spot (an echo's or tide's lane, the chain's or eclipse's mark), reach and art. */
  spot: Vec2 | null;
  spotR: number;
  art: string | null;
  /** A part's telegraph (a rod's charge circle), withdrawn when the part falls first. */
  tele: Map<number, Telegraph>;
  /** Mechanics begun in this fight. */
  uses: number;
  /** Where the coming images or courtiers will rise (shown during the warning). */
  pending: Vec2[];
  /** Reckonings only: a rod of the latest planting has charged; the latest well's core caught someone. */
  rodCharged?: boolean;
  wellCaught?: boolean;
}

export interface BossState {
  phase: 1 | 2;
  patternTimer: number;
  pattern: "idle" | "swing" | "charge" | "slam" | "volley" | "undertow" | "riptide" | "blink" | "decree" | "sweep" | SovereignMechanic;
  patternStep: number;
  /** Charge: who has already been hit this charge. */
  chargeHit?: Set<number>;
  /** Volley and Riptide: seconds until the next shot or pool, and how many have gone out. */
  burstNext?: number;
  burstCount?: number;
  introTimer: number;
  enraged: boolean;
  /** Rift Sovereigns only. */
  sov?: SovereignBossState;
}

export interface Combatant {
  id: number;
  kind: EntityKind;
  faction: Faction;
  defId: string;
  name: string;
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  facing: 1 | -1;
  radius: number;
  scale: number;
  stats: CombatStats;
  hp: number;
  /** Shield hit points from statuses. */
  shield: number;
  attackCooldown: number;
  state: ActionState;
  stateTime: number;
  stateDuration: number;
  /** Set when a wind-up started: the enemy id the attack will land on. */
  pendingTargetId: number;
  pendingAbility: AbilityId | null;
  pendingHitLanded: boolean;
  /** The basic attack in progress: phase timings and an optional payload run at the strike. */
  attack?: { strike: number; recover: number; onHit?: () => void };
  targetId: number;
  statuses: Status[];
  knockback: Vec2;
  hitFlash: number;
  dead: boolean;
  deathTime: number;
  summon?: SummonState;
  enemy?: EnemyState;
  boss?: BossState;
  level: number;
  /** Visual-only seed so rigs animate out of phase. */
  seed: number;
}

export interface Projectile {
  id: number;
  ownerId: number;
  faction: Faction;
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  damage: number;
  radius: number;
  life: number;
  kind: "arrow" | "ember" | "shard" | "warden_bolt";
  pierce: number;
  hitIds: number[];
  crit: boolean;
  /** For lobbed projectiles: height arc. */
  arc: number;
}

export interface EssenceOrb {
  id: number;
  summonId: string;
  enemyDefId: string;
  pos: Vec2;
  remaining: number;
  total: number;
  claimed: boolean;
  isBoss: boolean;
  elite: boolean;
  /** Extraction attempts left. Bosses allow three. */
  attempts: number;
}

export interface Telegraph {
  id: number;
  pos: Vec2;
  radius: number;
  remaining: number;
  total: number;
  shape: "circle" | "line" | "arc";
  dir: 1 | -1;
  length: number;
  color: number;
  /** Enemy attacks (false for the army's own abilities, such as Pyre Rain). */
  hostile: boolean;
}

export interface GroundHazard {
  id: number;
  pos: Vec2;
  radius: number;
  remaining: number;
  dps: number;
  faction: Faction;
  sourceId: number;
  kind: "fire" | "void" | "tide";
  tick: number;
}

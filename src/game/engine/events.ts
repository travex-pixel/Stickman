import type { Vec2 } from "./math";
import type { AbilityId, Element } from "../data/ids";
import type { EntityKind, Faction } from "../entities/types";
import type { EvolutionId, MasteryTier, SignatureBeat, SignatureId, SignatureStatus, SynergyId } from "../data/signatures";
import type { MechanicStep, SovereignMechanic } from "../data/sovereigns";
import type { AwakenablePath, AwakeningRuleId, CrownAbilityId, ReckoningTier } from "../data/monarch";

export type GameEvent =
  | { type: "spawn"; id: number; kind: EntityKind; defId: string; pos: Vec2 }
  /**
   * Apex: `echo` marks the main hit of an echo blow (1 Double Strike's, 2 Triple Strike's);
   * `prismatic` a critical hit of the warrior's that turned prismatic (Prismatic Edge, Stormcrown).
   */
  | { type: "hit"; targetId: number; sourceId: number; amount: number; crit: boolean; pos: Vec2; element: Element; faction: Faction; targetKind: EntityKind; heavy: boolean; echo?: 1 | 2; prismatic?: boolean; sig?: SignatureId }
  | { type: "heal"; targetId: number; amount: number; pos: Vec2 }
  /** `sig`: the signature skill whose blow (or risen soldier) killed it; on a Legion soldier's own death, that it was one. */
  | { type: "death"; id: number; kind: EntityKind; defId: string; pos: Vec2; killerId: number; elite?: boolean; sig?: SignatureId }
  /** `cut`: the Ascendant Fury's sword cut (not a swing of his combo; its strikes stay an ability's). */
  | { type: "attack_swing"; id: number; kind: EntityKind; heavy: boolean; pos: Vec2; facing: 1 | -1; cut?: boolean }
  /** `strike`: Ascendant Fury sends one per strike (1 to 7); only the first starts a cast. */
  | { type: "cast"; id: number; ability: AbilityId; pos: Vec2; facing: 1 | -1; targetPos: Vec2 | null; strike?: number }
  /**
   * Ascendant Fury: one blink of the flurry. The warrior left `from` and now stands at `to`, beside
   * the lead target, facing it. `index` runs 1 to 7; `final` marks the seventh cut.
   */
  /**
   * Ascendant Fury is over (`early` when the field was cleared before all seven strikes, after
   * `strikes` of them). The warrior blinked back from `from` (his last landing) to `to`, where he
   * began the cast (or the nearest free spot), and now faces `facing`.
   */
  | { type: "fury_end"; id: number; early: boolean; strikes: number; from: Vec2; to: Vec2; facing: 1 | -1 }
  | { type: "fury_step"; id: number; from: Vec2; to: Vec2; targetId: number; targetPos: Vec2; facing: 1 | -1; index: number; final: boolean }
  | { type: "chain"; from: Vec2; to: Vec2; color: number }
  | { type: "dodge"; id: number; from: Vec2; to: Vec2 }
  | { type: "projectile_spawn"; id: number; kind: string; pos: Vec2 }
  | { type: "projectile_hit"; id: number; pos: Vec2; kind: string }
  | { type: "essence_available"; orbId: number; summonId: string; pos: Vec2; isBoss: boolean }
  | { type: "essence_expired"; orbId: number }
  | { type: "essence_claimed"; orbId: number; summonId: string; pos: Vec2; first: boolean; duplicate: boolean; isBoss: boolean }
  | { type: "wave_start"; wave: number; total: number; stage: number }
  | { type: "wave_cleared"; wave: number }
  | { type: "boss_intro"; id: number; defId: string }
  | { type: "boss_phase"; id: number; phase: number }
  | { type: "tyrant_break"; id: number; count: number; pos: Vec2 }
  | { type: "telegraph"; pos: Vec2; radius: number; duration: number }
  | { type: "stage_cleared"; stage: number; mode: string; wave: number; time: number }
  /** Campaign farming: every ordinary encounter of the stage is cleared (once per cycle). */
  | { type: "encounters_cleared"; stage: number; cycle: number; hurt: number }
  /** Campaign farming moved to another stage in place, without a new world. */
  | { type: "stage_advanced"; from: number; stage: number }
  | { type: "player_defeated"; stage: number; wave: number; mode: string }
  | { type: "xp"; amount: number; pos: Vec2 }
  | { type: "gold"; amount: number; pos: Vec2 }
  | { type: "loot"; pos: Vec2 }
  | { type: "summon_ability"; id: number; defId: string; ability: string; pos: Vec2 }
  | { type: "summon_deployed"; id: number; defId: string; pos: Vec2 }
  | { type: "summon_recalled"; instanceId: string }
  | { type: "command"; command: string }
  | { type: "shake"; strength: number }
  | { type: "freeze"; duration: number }
  | { type: "ultimate_ready" }
  | { type: "hazard"; pos: Vec2; radius: number; kind: "fire" | "void" | "tide"; duration: number }
  | { type: "shield"; id: number; pos: Vec2 }
  | { type: "blocked"; id: number; pos: Vec2 }
  | { type: "guard_break"; id: number; pos: Vec2 }
  | { type: "elite_spawn"; id: number; affix: string; defId: string; pos: Vec2 }
  | { type: "minion_called"; id: number; pos: Vec2 }
  | { type: "extract_fail"; orbId: number; pos: Vec2; attemptsLeft: number }
  | { type: "kill_streak"; count: number }
  | { type: "finisher"; pos: Vec2; boss: boolean }
  | { type: "shard_gain"; summonId: string; amount: number; pos: Vec2 }
  | { type: "perfect_dodge"; pos: Vec2 }
  /**
   * Apex: an echo blow lands (sent just before its hit). The warrior `id` at `pos` strikes again,
   * at `targetPos`; `index` 1 is Double Strike's echo, 2 Triple Strike's. `jumped` when the blow's
   * own target had fallen or left reach and the echo took the nearest foe in reach instead.
   */
  | { type: "echo_strike"; id: number; targetId: number; index: 1 | 2; pos: Vec2; targetPos: Vec2; facing: 1 | -1; jumped: boolean }
  /** Apex, Stormcrown: the warrior `id`'s bolt struck `targetPos`, then forked to each of `forks` (sent before its hits). */
  | { type: "storm_bolt"; id: number; targetPos: Vec2; forks: Vec2[] }
  /**
   * Signature skills (data/signatures.ts). A cast begins: everything the renderer needs to stage its
   * anticipation. `castId` ties its beats, statuses, hits (`hit.sig`) and end together. `center` and
   * `radius` are where it will land; `targetIds` the foes it means to strike (they may fall first).
   * `windup` is world seconds until its first impact, `length` until it is over (aftermath included).
   * `enhanced`: cast while Sovereign Awakening reigns (or, for an ultimate, its crowned form).
   */
  | { type: "sig_cast"; castId: number; sig: SignatureId; evo: EvolutionId | null; mastery: MasteryTier; rank: number; casterId: number; origin: Vec2; center: Vec2; radius: number; targetIds: number[]; windup: number; length: number; boss: boolean; enhanced: boolean }
  /**
   * One moment of a signature skill's sequence, sent at the world moment it happens (before the hits
   * it causes). `index` counts repeated beats (clone 1, 2, 3...). `from`/`to` frame its motion (a pass,
   * a blade, a clone's step); `radius` its reach; `duration` how long the beat itself lasts, if it lasts.
   */
  | { type: "sig_beat"; castId: number; sig: SignatureId; beat: SignatureBeat; index: number; from: Vec2; to: Vec2; targetIds: number[]; radius: number; duration: number }
  /** The cast is over (`interrupted`: the fight ended, the warrior fell, or its target was gone). */
  | { type: "sig_end"; castId: number; sig: SignatureId; interrupted: boolean }
  /** A signature status put on (`on`) or taken off a body. */
  | { type: "sig_status"; targetId: number; status: SignatureStatus; on: boolean; duration: number; pos: Vec2 }
  /** A combination fired (`first`: the first time this save has seen it). Sent before its hits. */
  | { type: "sig_synergy"; synergy: SynergyId; castId: number; pos: Vec2; targetIds: number[]; first: boolean }
  /**
   * Rift Sovereigns (data/sovereigns.ts): one moment of a Sovereign's mechanic, sent at the world
   * moment it happens (a `strike` before the hits it causes). `id` is the boss; `pos` where the
   * mechanic stands or begins, `to` where it reaches (a lane's far end, a pull's centre, the line an
   * echo flies); `radius` its reach; `duration` how long this step lasts (a warning's is the time
   * until its strike); `targetIds` the bodies it concerns (rods, images, courtiers, chained allies).
   * `index` counts repeats within one use (rod 1, 2, 3; image 1, 2).
   *
   * `id` may also be an ally: a Sovereign's bound shadow wields the same mechanics against the
   * warrior's foes, with the same ids and steps (tell the two apart by the entity's faction).
   * Mirror Guard sends a `strike` with index 0 when the mirror stands and one more for each blow it
   * flashes back (index 1, 2, ...; `to` is where the flash goes, `targetIds` whom it strikes).
   * Mirror Split also sends a `strike` with the image's index (1, 2) when an image is struck down.
   * Eclipse sends a second `warn` with index 1 when its strike's mark is set on the ground: `to` is
   * where the strike will fall, `duration` the time left until it does.
   * `countered`: on an `end`, the mechanic was answered (the mirror shattered by a dash through it,
   * a rod struck down before it charged, the court cut down, the images all shattered).
   */
  | { type: "boss_mechanic"; id: number; defId: string; mech: SovereignMechanic; step: MechanicStep; index: number; pos: Vec2; to: Vec2; radius: number; duration: number; targetIds: number[]; countered?: boolean }
  /**
   * The Monarch update (data/monarch.ts). None of these is ever sent to a player with nothing crowned,
   * no path awakened and no Reckoning under way.
   *
   * reckoning_start: a Reckoning begins against `defId` at `tier` (the boss's own boss_intro follows).
   * boss_stagger: a Sovereign in a Reckoning was answered (`mech` names the mechanic) and stands open
   * for `duration` seconds, taking RECKONING_STAGGER_MULT times the damage.
   * reckoning_end: it ended; `won`, its time in seconds, and the Crowns paid (0 on a loss).
   */
  | { type: "reckoning_start"; defId: string; tier: ReckoningTier }
  | { type: "boss_stagger"; id: number; defId: string; mech: SovereignMechanic; duration: number; pos: Vec2 }
  | { type: "reckoning_end"; defId: string; tier: ReckoningTier; won: boolean; seconds: number; crowns: number }
  /**
   * A crowned shadow's crowned ability, in the same three moments as a Sovereign's mechanic: `id` is
   * the shadow, `pos` where it stands or begins, `radius` its reach, `duration` the step's length,
   * `targetIds` the bodies it concerns, `index` repeats within one use (each bolt of the storm, each
   * mirror's blow). Standing rules (The King Returns, Warden's Vigil) send a single `strike` when they act.
   */
  | { type: "crown_cast"; id: number; defId: string; ability: CrownAbilityId; step: MechanicStep; index: number; pos: Vec2; radius: number; duration: number; targetIds: number[] }
  /**
   * The Legion Strike: as the Ascendant Fury ends, every deployed shadow (`ids`) cuts `targetId`
   * together; `crowned` lists those that are crowned. Sent once, before the hits it causes.
   */
  | { type: "legion_strike"; ids: number[]; crowned: number[]; targetId: number; pos: Vec2 }
  /**
   * An awakened path's rule acting (Thunderhead's sky bolt, Sunfire's eruption, Event Horizon's
   * singularity): `sourceId` the warrior, `pos` where it acts, `targetIds` whom it strikes, `stacks`
   * the build-up it fired at, `paired` whether its signature pairing was in play.
   */
  | { type: "path_proc"; path: AwakenablePath; rule: AwakeningRuleId; sourceId: number; pos: Vec2; radius: number; targetIds: number[]; stacks: number; paired: boolean };

/** Whether a `cast` event starts a cast (the ultimate's later strikes repeat its event). */
export function startsCast(e: Extract<GameEvent, { type: "cast" }>): boolean {
  return e.strike === undefined || e.strike <= 1;
}

export class EventQueue {
  private items: GameEvent[] = [];
  push(e: GameEvent): void {
    this.items.push(e);
  }
  drain(): GameEvent[] {
    const out = this.items;
    this.items = [];
    return out;
  }
  peek(): readonly GameEvent[] {
    return this.items;
  }
  get length(): number {
    return this.items.length;
  }
}

import { Store } from "@/lib/store";
import { World, FIXED_DT, type WorldSnapshot } from "./engine/World";
import { GameLoop } from "./engine/GameLoop";
import { startsCast, type GameEvent } from "./engine/events";
import { EventPill, type PillContext, type PillPriority } from "./eventPill";
import { AUTHORED_FREEZE_MAX } from "./render/hitStop";
import { Rng } from "./engine/rng";
import type { AbilityId, EquipSlot, PanelId, SummonCommand, UpgradeableStat, WeaponPath } from "./data/ids";
import { createDefaultProfile, type EquipmentItem, type Profile, type SummonInstance } from "./progression/profile";
import { buildLoadout } from "./progression/loadout";
import { applyXp } from "./progression/xp";
import { buyMaxStat as doBuyMaxStat, enhanceAll as doEnhanceAll, upgradeItemOnce, upgradeStat as doUpgradeStat, type BuyMaxResult, type EnhanceAllResult, type UpgradeAttempt } from "./progression/upgrades";
import { canUnlockSkill, unlockSkill as doUnlockSkill } from "./progression/skills";
import { SKILLS } from "./data/skills";
import { MASTERY_NAME, SIGNATURES, SYNERGIES, type EvolutionId, type MasteryTier, type SignatureId, type SynergyId, type VisualQuality } from "./data/signatures";
import {
  addMastery,
  buySignatureRank as doBuySignatureRank,
  checkDiscoveries,
  chooseEvolution as doChooseEvolution,
  equipSignature as doEquipSignature,
  markRevealed,
  pendingReveals,
  recordSynergy,
  signatureState,
  unequipSignature as doUnequipSignature,
} from "./progression/signatures";
import { APEX_NAME, anyApexReady, apexDoor, apexEffectText, apexOpen, apexRanks, apexVisible, buyApexRank } from "./progression/apex";
import { APEX_MAX, APEX_SKILLS, type ApexSkillId } from "./data/apex";
import { anyAbilityRankReady, rankAbility as doRankAbility } from "./progression/abilityRanks";
import { learnTechniques, setSlotForm } from "./progression/techniques";
import { autoPickPerks as doAutoPickPerks, boughtLine, offerPerks, takePerk as doTakePerk } from "./progression/perks";
import { claimQuest as doClaimQuest, currentQuest, isQuestComplete } from "./progression/quests";
import { evaluateAchievements, evaluateJournal } from "./progression/achievements";
import { computeModifiers, MILESTONE_EVERY, MILESTONE_MULT } from "./progression/stats";
import { equipBestPlan } from "./progression/power";
import { applyLineup, bestLineup, currentLineup, swapIn } from "./progression/army";
import { canUpgradeStat } from "./progression/upgrades";
import { claimEssence as doClaimEssence, setDeployed, type ClaimOutcome } from "./summons/recruitment";
import { CODEX_STAR_STEP, certainSovereignBind, extractionChance, ownedSpecies, resolveExtraction, speciesStars } from "./summons/extraction";
import { SLOT_LABEL, STAT_LABEL } from "./data/equipment";
import { bondCost, BOND_CAP, canStarUp, checkEvolution, evolveSummon, grantSummonXp, REFINE_SHARDS, refineShards as doRefineShards, starCost, starUp } from "./summons/progression";
import { ENEMIES, enemyDef } from "./data/enemies";
import { MODES, RIFT_ESSENCE_PER_KILL, cryptSlot, isKeyedMode, type ModeId } from "./data/modes";
import { RARITY_ORDER } from "./data/ids";
import { REPEAT_BOSS_CORE_CHANCE, perkPicksBetween, shadowXpShare, skillPointsBetween, stageClearGold, stageClearXp } from "./economy/rewards";
import { RANK_STEPS, nextRankStep, promote } from "./progression/ranks";
import { ELITES } from "./data/elites";
import { GEAR_EFFECTS } from "./data/gearEffects";
import { stageScale } from "./data/regions";
import { fuseItems, salvageValue } from "./economy/loot";
import { INVENTORY_CAP } from "./data/equipment";
import { IndexedDbSaveManager } from "@/persistence/SaveManager";
import { applyOfflineProgress, elapsedAway, OFFLINE_MIN_SECONDS, type OfflineSummary } from "./progression/offline";
import { AudioManager } from "./audio/AudioManager";
import { SoundCues } from "./audio/cues";
import type { PerkDef } from "./data/perks";
import { TUTORIAL_STEPS, type TutorialStep, type TutorialStepId } from "./tutorial";
import type { BattleRenderer } from "./render/BattleRenderer";
import { summonDef } from "./data/summons";
import { REDUCED_FADE, REVEAL_LENGTH, oathRate, selectReveal, type AriseCue, type RevealStaging } from "./render/cinematics/reveal";
import { WEAPON_PATHS } from "./progression/weaponPaths";
import { retireTip, takeTip, tipOpen, WEAPON_PATH_DOT } from "./progression/tips";
import { weaponPathWaiting } from "./progression/milestones";
import { awakenPath as awakenPathRule, awakeningDef, awakeningRank, canStartReckoning, crownShadow as crownShadowRule } from "./progression/monarch";
import { RECKONING_TIER_DEFS, crownAbilityFor, type CrownableId, type ReckoningTier } from "./data/monarch";
import { RECKONING_STAGE, type ReckoningSpec } from "./bosses/reckoning";
import { SOVEREIGNS, SOVEREIGN_IDS, isSovereign, type SovereignId } from "./data/sovereigns";
import { describeReward, verifyCode } from "./economy/codes";
import { generateItem } from "./economy/loot";
import { ABILITIES } from "./data/abilities";
import { bossForStage, isBossStage, regionForStage } from "./data/regions";
import { huntOpen, sovereignHuntShards } from "./progression/hunts";
import { TWISTS, depthForStage, romanDepth, twistForDepth, type TwistId } from "./data/depths";
import { TYRANT_TIERS, fmtBars, recordTyrant, syncTyrantWeek, tierReward, tyrantForWeek, tyrantStage, tyrantUnlocked } from "./progression/tyrant";
import { clampFarmStage, frontierStage, normalizeCampaign, resolveBossDefeat, resolveBossVictory, resolveCycle, resolveFarmingDefeat, surgeLeap } from "./progression/campaign";
import { bossFightStepper, openReadinessTips, summarizeForecast, FORECAST_SEEDS, type BossForecast, type FightResult, type ReadinessTip } from "./progression/readiness";
import { ascend as doAscend, buyNode as doBuyNode, romanAscension, type TreeNodeId } from "./progression/ascension";
import { claimObjective as doClaimObjective, objectiveDef, recordObjective, refreshObjectives, type ObjectiveCounter } from "./progression/objectives";
import { fmt } from "@/lib/format";

/** Per-run tallies for result screens and boss summaries. */
interface RunTally {
  gold: number;
  kills: number;
  raised: number;
  mode: ModeId;
  items: EquipmentItem[];
  casts: number;
  dodges: number;
  perfect: number;
  summonsLost: number;
  /** For a boss challenge: the stage farming returns to. */
  farmStage: number;
  /** When the run began (the Rift Tyrant's week is the one it started in). */
  startedAt: Date;
  /** The run's outcome has been paid out: never pay it twice. */
  resolved: boolean;
}

function newTally(mode: ModeId): RunTally {
  return { gold: 0, kills: 0, raised: 0, mode, items: [], casts: 0, dodges: 0, perfect: 0, summonsLost: 0, farmStage: 0, resolved: false, startedAt: new Date() };
}

export type Modal =
  | { kind: "summon_reveal"; outcome: ClaimOutcome; summonId: string; first: boolean; cinematicDone: boolean }
  | { kind: "perk_choice"; perks: PerkDef[] }
  /** `tips`: the readiness tips this showing may use (counted as shown when it opened). */
  | { kind: "boss_ready"; stage: number; tips?: string[] }
  | { kind: "boss_victory"; stage: number; defId: string; gold: number; xp: number; cores: number; items: EquipmentItem[]; nextStage: number; unlocks: string[]; seconds: number; firstWin: boolean; orbId?: number; hunt?: boolean }
  | { kind: "hunt_pick" }
  /** The Reckonings: each Sovereign, bound or not, and its three tiers. */
  | { kind: "reckoning_pick" }
  /** One Reckoning's card: its mechanics, what it pays, the key, and FIGHT (the only way one starts). */
  | { kind: "reckoning_ready"; sovereign: SovereignId; tier: ReckoningTier }
  /** A legendary shadow's crown: its crowned rule now and next, the cost, and a hold to crown. */
  | { kind: "crown"; instanceId: string }
  /** The chosen weapon path's awakening: its rule now and next, the pairing, the cost, a hold. */
  | { kind: "awakening" }
  | { kind: "tyrant" }
  | { kind: "boss_defeat"; stage: number; defId: string; bossHpLeft: number; bossPhase: number; seconds: number; casts: number; dodges: number; perfect: number; summonsLost: number; farmStage: number; tips: ReadinessTip[] }
  | { kind: "offline"; summary: OfflineSummary; levels: number }
  | { kind: "settings" }
  | { kind: "weapon_path" }
  | { kind: "journal" }
  | { kind: "objectives" }
  | { kind: "ascend" }
  | { kind: "power" }
  | { kind: "boss_intro"; defId: string }
  | { kind: "technique"; id: AbilityId }
  /** A signature skill found: its reveal (the full rite for legendary and mythic, a short one otherwise). */
  | { kind: "signature_reveal"; id: SignatureId }
  | { kind: "mode_result"; mode: ModeId; title: string; subtitle: string; lines: { label: string; value: string; tone?: "gold" | "jade" | "violet" }[]; success: boolean; record?: boolean; items?: EquipmentItem[]; tyrant?: { claimed: number; newTiers: number[]; score: number }; reckoning?: ReckoningResult }
  | { kind: "rank_up"; from: number; to: number; rewards: string[] };

/** A Reckoning's outcome, for its result card (mode_result's `reckoning`). */
export interface ReckoningResult {
  sovereign: SovereignId;
  tier: ReckoningTier;
  won: boolean;
  /** The fight proper, in seconds, and the tier's best (0 = never cleared). */
  seconds: number;
  best: number;
  newBest: boolean;
  /** Crowns paid (0 on a loss), and whether this clear spent a key (a repeat clear). */
  crowns: number;
  keySpent: boolean;
  /** The tier this win opened, if any. */
  unlocked: ReckoningTier | null;
}

export interface Toast {
  id: number;
  text: string;
  /** `synergy`: a signature combination seen for the first time ("Combination discovered: Gravity Feast"); the HUD draws it as a gilt banner. */
  tone: "info" | "gold" | "essence" | "warn" | "level" | "synergy";
  /** Routine news that yields to anything else. */
  low?: boolean;
  /** Raised this many times while on screen (shown as "x3"). */
  count?: number;
}

const AUTO_BIND_OFFER = "offer:autobind";

export interface UiState {
  panel: PanelId;
  modal: Modal | null;
  toasts: Toast[];
  guide: { target: string; label: string; gesture: "point" | "tap" | "hold" } | null;
  tutorialStep: TutorialStepId | null;
  booted: boolean;
  loadNote: string | null;
  newBadges: Partial<Record<PanelId, boolean>>;
  selectedSummon: string | null;
  selectedItem: string | null;
  paused: boolean;
  /** A boss gate was just reached at this stage (drives the milestone banner). */
  gateFlash: number;
  /** A request for the Skills panel to show this view when it opens (Apex, from the Power sheet or a toast). */
  skillsView: "apex" | "signatures" | null;
  /** The one-time offer of auto-bind is up (three essences or more were waiting). */
  autoBindOffer: boolean;
}

export interface ViewTransform {
  /** Legacy, best effort under the battle camera: screenX ~ offsetX + x * scale. Prefer `project`. */
  scale: number;
  offsetX: number;
  offsetY: number;
  depthScale: number;
  width: number;
  height: number;
  /** World point on the ground to canvas-local CSS pixels, through the camera. */
  project(worldX: number, worldY: number): { x: number; y: number };
  /** Viewport (client) coordinates to the world point on the ground under them. */
  unproject(clientX: number, clientY: number): { x: number; y: number };
}

interface ProfileWrap {
  profile: Profile;
  v: number;
}

/**
 * GameController owns the whole runtime: profile, world, loop, renderer, audio, persistence and UI state.
 * React talks to it through stores and methods; the simulation never imports React.
 */
/** Seconds of a calm screen (no card, no press) before a signature skill's reveal shows. */
const REVEAL_CALM = 3;

/** Cards that would interrupt a fight: they wait in the queue until the warrior is farming. */
const DEFERRED_IN_FIGHT = new Set<Modal["kind"]>(["technique", "perk_choice"]);

const ROMAN = ["", "I", "II", "III", "IV", "V"];

/**
 * The line for a boss's second phase. A Sovereign (at its gate or in a Reckoning) names itself and
 * the mechanic its second phase adds; a Warden remembers its oath.
 */
export function phaseTwoLine(defId: string | undefined): string {
  if (defId && isSovereign(defId)) {
    const late = SOVEREIGNS[defId].mechanics.find((m) => m.late);
    return `${ENEMIES[defId]?.name ?? "The Sovereign"} rises again. Phase two${late ? `: ${late.name}` : ""}.`;
  }
  return "The Warden remembers its oath. Phase two.";
}

export class GameController {
  readonly profileStore = new Store<ProfileWrap>({ profile: createDefaultProfile(), v: 0 });
  readonly hudStore = new Store<WorldSnapshot | null>(null);
  readonly uiStore = new Store<UiState>({
    panel: "hero",
    modal: null,
    toasts: [],
    guide: null,
    tutorialStep: null,
    booted: false,
    loadNote: null,
    newBadges: {},
    selectedSummon: null,
    selectedItem: null,
    paused: false,
    gateFlash: 0,
    skillsView: null,
    autoBindOffer: false,
  });
  /** Rendered rig portraits by key ("summon:husk_blade"), filled on demand once the renderer is up. */
  readonly portraitStore = new Store<Record<string, string>>({});
  private portraitQueue = new Set<string>();

  requestPortrait(defId: string, kind: "summon" | "enemy"): void {
    const key = `${kind}:${defId}`;
    if (this.portraitStore.get()[key] || this.portraitQueue.has(key)) return;
    this.portraitQueue.add(key);
    void this.drainPortraits();
  }

  private portraitBusy = false;
  private async drainPortraits(): Promise<void> {
    if (this.portraitBusy || !this.renderer) return;
    this.portraitBusy = true;
    try {
      while (this.portraitQueue.size > 0 && this.renderer) {
        const key = this.portraitQueue.values().next().value as string;
        const [kind, defId] = key.split(":") as ["summon" | "enemy", string];
        const url = await this.renderer?.portrait(defId, kind);
        this.portraitQueue.delete(key);
        if (url) this.portraitStore.update((m) => ({ ...m, [key]: url }));
      }
    } finally {
      this.portraitBusy = false;
    }
  }

  /** Diagnostics live in their own store so the HUD never re-renders for them. */
  /** `quality`: the visual quality drawn, "(auto)" when the renderer stepped it down for slow frames. */
  readonly diagStore = new Store<{ fps: number; particles: number; entities: number; renderer: string; frameMs: number; quality?: string }>({ fps: 0, particles: 0, entities: 0, renderer: "", frameMs: 0, quality: "full" });
  private diagAccum = 0;
  /** The frame-rate readout (Settings, "Show frame rate"): frames counted over the last second. */
  readonly fpsStore = new Store<{ fps: number; quality: VisualQuality | null }>({ fps: 0, quality: null });
  private fpsFrames = 0;
  private fpsTime = 0;
  readonly audio = new AudioManager();
  readonly save = new IndexedDbSaveManager();
  world: World | null = null;
  renderer: BattleRenderer | null = null;
  view: ViewTransform = { scale: 1, offsetX: 0, offsetY: 0, depthScale: 1, width: 0, height: 0, project: (x, y) => ({ x, y }), unproject: (x, y) => ({ x, y }) };
  private loop: GameLoop;
  private hudAccum = 0;
  /** The battle screen's one line of news: priorities, repeats counted, news held through a fight. */
  private readonly pill = new EventPill<Toast["tone"]>();
  private readonly pillCtx: PillContext = { fighting: false, blocked: false };
  /** When the player last pressed something: a line raised in answer to it is never made to wait. */
  private lastGestureAt = -Infinity;
  private wasWindingUp = false;
  /** The fight's sound rules (combo whooshes, hits, the Fury's figure); pure, see audio/cues.ts. */
  private readonly cues = new SoundCues();
  private modalQueue: Modal[] = [];
  private rankBadgeShown = false;
  private explainedBind = false;
  private tutorialElapsed = 0;
  private tutorialSubstep = 0;
  private enemyWindupNearPlayer = false;
  private disposed = false;
  private rng = new Rng(Date.now() >>> 0);
  private visibilityHandler = () => this.onVisibility();
  private pageHideHandler = () => {
    // Closing the tab mid-Tyrant still banks the try.
    this.bankTyrant();
    this.save.stashUnsaved();
    void this.save.flush();
  };
  private booted = false;
  private cinematicTimer: ReturnType<typeof setTimeout> | null = null;
  /** Repeatable tips already said this session (each also counts toward its limit in the save). */
  private tipsThisSession = new Set<string>();
  /** A short beat after a fall before the world changes (the body hits the ground first). */
  private pending: { left: number; fn: () => void } | null = null;
  /** The stage being farmed when a boss challenge began: where a loss returns to. */
  private challengeFrom = 1;
  private forecast: BossForecast | null = null;
  private forecastJob = 0;
  readonly forecastStore = new Store<{ forecast: BossForecast | null; running: boolean; stage: number } | null>(null);

  constructor() {
    this.loop = new GameLoop(FIXED_DT, (dt) => this.simulate(dt), (alpha, dtReal) => this.render(alpha, dtReal));
  }

  get profile(): Profile {
    return this.profileStore.get().profile;
  }

  // ---------------------------------------------------------------------
  // Boot / lifecycle
  // ---------------------------------------------------------------------

  async boot(): Promise<void> {
    if (this.booted) return;
    this.booted = true;
    const result = await this.save.load();
    if (this.disposed) return;
    const profile = result.profile;
    const now = Date.now();
    let note: string | null = null;
    if (result.repaired) note = "Your save was repaired.";
    if (result.migrated) note = "Your save was updated.";
    if (result.fromBackup) note = "Your save was restored from its backup.";
    if (result.readOnly) note = "Your save could not be read safely. It is untouched; progress this session will not be saved.";
    normalizeCampaign(profile);
    let offline: OfflineSummary | null = null;
    if (!result.fresh && !result.readOnly) {
      const away = elapsedAway(profile.lastActive, now);
      if (away !== null) offline = applyOfflineProgress(profile, away, now >>> 0);
    }
    refreshObjectives(profile, new Date(now));
    // Signature skills the save already qualifies for are found now; their reveals wait their turn.
    checkDiscoveries(profile);
    profile.lastActive = now;
    profile.progress.runs += 1;
    this.profileStore.set({ profile, v: 1 });
    this.refreshKeys();
    this.profileStore.set({ profile, v: 1 });
    this.audio.init();
    this.audio.setVolumes(profile.settings.music, profile.settings.sfx);
    this.audio.setReduced(this.reducedEffects());
    this.startRun(profile.progress.currentStage);
    this.uiStore.update((u) => ({ ...u, booted: true, loadNote: note }));
    if (offline) this.presentOffline(offline);
    if (profile.progress.bossGate) this.requestForecast(true);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.visibilityHandler);
      window.addEventListener("pagehide", this.pageHideHandler);
    }
    if (this.disposed) return;
    this.loop.start();
    this.flushModalQueue();
    if (note) setTimeout(() => this.toast(note as string, result.readOnly ? "warn" : "info"), 1200);
  }

  private attaching = false;
  private rendererHost: HTMLElement | null = null;

  async attachRenderer(host: HTMLElement): Promise<void> {
    this.rendererHost = host;
    if (this.renderer || this.disposed || this.attaching) return;
    this.attaching = true;
    try {
      const mod = await import("./render/BattleRenderer");
      if (this.disposed || this.rendererHost !== host) return;
      const renderer = new mod.BattleRenderer(this);
      await renderer.mount(host);
      if (this.disposed || this.rendererHost !== host) {
        renderer.unmount();
        return;
      }
      this.renderer = renderer;
      renderer.setReducedEffects(this.reducedEffects());
      renderer.setVisualQuality(this.profile.settings.visualQuality ?? "full");
      renderer.setDamageNumbers(this.profile.settings.damageNumbers ?? "all");
      if (this.world) renderer.setWorld(this.world);
      void this.drainPortraits();
    } catch (err) {
      console.error("[ASCEND] renderer failed to start", err);
      this.toast("Graphics could not start on this device.", "warn");
    } finally {
      this.attaching = false;
    }
  }

  detachRenderer(): void {
    this.pill.clear();
    this.rendererHost = null;
    this.renderer?.unmount();
    this.renderer = null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.loop.stop();
    this.detachRenderer();
    this.world?.dispose();
    this.world = null;
    this.audio.dispose();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      window.removeEventListener("pagehide", this.pageHideHandler);
    }
    void this.save.flush();
  }

  /** Any user gesture unlocks audio. */
  userGesture(): void {
    this.lastGestureAt = performance.now();
    this.audio.unlock();
  }

  private onVisibility(): void {
    if (typeof document === "undefined") return;
    if (document.hidden) {
      this.audio.suspend();
      this.hiddenAt = Date.now();
      this.profile.lastActive = Date.now();
      this.save.schedule(this.profile, 0);
      this.save.stashUnsaved();
      void this.save.flush();
      this.loop.stop();
    } else {
      this.resumeFromBackground();
      this.loop.resync();
      this.loop.start();
      this.audio.resume();
    }
  }

  private hiddenAt = 0;

  /**
   * Back from the background: the loop was stopped, so farming did not run. If the tab was away
   * long enough, the time is filled with the same offline simulation as a cold start. A boss
   * fight left in the background is simply paused, never resolved or started.
   */
  private resumeFromBackground(): void {
    const away = this.hiddenAt ? elapsedAway(this.hiddenAt, Date.now()) : null;
    this.hiddenAt = 0;
    const world = this.world;
    if (away === null || away < OFFLINE_MIN_SECONDS || !world?.farming || this.save.readOnly) return;
    this.toast("Catching up on your time away…", "info");
    // Let that toast paint before the (short) simulation runs.
    setTimeout(() => {
      if (this.disposed || this.world !== world || !world.farming) return;
      const p = this.profile;
      const summary = applyOfflineProgress(p, away, Date.now() >>> 0);
      p.lastActive = Date.now();
      if (!summary) return;
      if (p.progress.currentStage !== world.stage && !world.player.dead) world.moveToStage(p.progress.currentStage);
      this.presentOffline(summary);
    }, 60);
  }

  /** Offline rewards are already in the profile: apply XP, feed objectives, save, then show. */
  private presentOffline(summary: OfflineSummary): void {
    const p = this.profile;
    summary.xp = Math.round(summary.xp * computeModifiers(p).xpMult);
    const lv = applyXp(p.player.level, p.player.xp, summary.xp);
    p.player.level = lv.level;
    p.player.xp = lv.xp;
    if (lv.levelsGained > 0) this.onLevelUp(lv.levelsGained);
    // Objectives reward playing: time away counts toward kills only.
    this.objectiveEvent("kills", summary.kills);
    this.refreshLoadout();
    this.commit();
    void this.save.flush();
    this.enqueueModal({ kind: "offline", summary, levels: lv.levelsGained });
  }

  // ---------------------------------------------------------------------
  // Run management
  // ---------------------------------------------------------------------

  startRun(stage: number, mode: ModeId = "campaign"): void {
    // News still waiting its turn belongs to the fight being left.
    this.pill.clear();
    // Whatever replaces a Tyrant fight still in progress, the try it cost is scored and paid.
    this.bankTyrant();
    // Any new run supersedes a pending post-defeat beat: it must never overwrite this one.
    this.pending = null;
    this.world?.dispose();
    const loadout = buildLoadout(this.profile);
    const started = new Date();
    const reckoning = mode === "reckoning" ? (this.nextReckoning ?? undefined) : undefined;
    this.nextReckoning = null;
    this.reckoningEndSeconds = null;
    this.world = new World({ stage, loadout, mode, seed: (Date.now() ^ (stage * 2654435761)) >>> 0, cryptSlot: cryptSlot(), tyrant: mode === "tyrant" ? tyrantForWeek(started) : undefined, reckoning });
    this.cues.reset();
    this.run = newTally(mode);
    this.run.startedAt = started;
    if (mode !== "campaign") {
      // A card that would interrupt the fight goes back in line until farming resumes.
      const shown = this.uiStore.get().modal;
      if (shown && DEFERRED_IN_FIGHT.has(shown.kind)) {
        this.modalQueue.unshift(shown);
        this.uiStore.update((u) => ({ ...u, modal: null }));
      }
    }
    if (mode === "boss") this.run.farmStage = this.challengeFrom;
    if (mode === "reckoning") this.run.farmStage = this.challengeFrom;
    this.renderer?.setWorld(this.world);
    this.hudStore.set(this.world.snapshot());
    // Back to farming: anything held back during the fight can show now.
    if (mode === "campaign" && !this.uiStore.get().modal) this.flushModalQueue();
  }

  /** Per-run tallies for the result screens. */
  private run: RunTally = newTally("campaign");

  get mode(): ModeId {
    return this.world?.mode ?? "campaign";
  }

  /** Keys refill at local midnight. Missing a day never costs anything. */
  refreshKeys(now = new Date()): void {
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const m = this.profile.modes;
    if (m.keyDay !== day) {
      m.keyDay = day;
      m.keys = { vault: MODES.vault.dailyKeys ?? 3, rift: MODES.rift.dailyKeys ?? 3, crypt: MODES.crypt.dailyKeys ?? 3, hunt: MODES.hunt.dailyKeys ?? 3, tyrant: MODES.tyrant.dailyKeys ?? 2, reckoning: MODES.reckoning.dailyKeys ?? 3 };
      this.commit();
    }
  }

  modeAvailability(mode: ModeId): { ok: boolean; reason?: string } {
    const p = this.profile;
    const def = MODES[mode];
    // A Reckoning needs a bound Sovereign; its list (openReckonings) says which tiers are open, and
    // each starts only from its own card's FIGHT (startReckoning).
    if (mode === "reckoning") return SOVEREIGN_IDS.some((id) => p.summons.collection.some((s) => s.defId === id)) ? { ok: true } : { ok: false, reason: "Bind a Sovereign first" };
    if (mode === "trial") {
      const step = nextRankStep(p);
      if (!step) return { ok: false, reason: "S rank reached" };
      if (p.player.level < step.level) return { ok: false, reason: `Reach level ${step.level}` };
      return { ok: true };
    }
    if (mode === "tyrant") {
      if (!tyrantUnlocked(p)) return { ok: false, reason: `Clear stage ${def.unlockAfterStage}` };
    } else if (p.progress.bestStage < def.unlockAfterStage) return { ok: false, reason: `Clear stage ${def.unlockAfterStage}` };
    if (isKeyedMode(mode) && p.modes.keys[mode] <= 0) return { ok: false, reason: "Keys refill tomorrow" };
    return { ok: true };
  }

  startMode(mode: ModeId): boolean {
    this.userGesture();
    if (this.pending || this.world?.player.dead) {
      this.sfx("error", { volume: 0.4 });
      this.toast("Your warrior is regrouping", "warn");
      return false;
    }
    if (mode === "hunt" || mode === "reckoning") {
      // A hunt needs a chosen boss, a Reckoning a Sovereign and a tier: show the list instead.
      if (mode === "reckoning") this.openReckonings();
      else if (this.modeAvailability(mode).ok) this.openHunts();
      else this.toast(this.modeAvailability(mode).reason ?? "Locked", "warn");
      return false;
    }
    this.refreshKeys();
    const avail = this.modeAvailability(mode);
    if (!avail.ok) {
      this.sfx("error", { volume: 0.4 });
      this.toast(avail.reason ?? "Locked", "warn");
      return false;
    }
    const p = this.profile;
    if (isKeyedMode(mode)) p.modes.keys[mode] -= 1;
    const frontier = Math.max(1, p.progress.bestStage);
    const stage = mode === "trial" ? (nextRankStep(p)?.trialStage ?? frontier) : mode === "tyrant" ? tyrantStage(p) : frontier;
    this.closeModal();
    this.commit();
    this.startRun(stage, mode);
    this.sfx("boss_intro", { volume: 0.45, rate: 1.4 });
    this.toast(MODES[mode].name, "level");
    return true;
  }

  /** Leave a mode early or after its result and return to the campaign frontier. */
  returnToCampaign(): void {
    this.userGesture();
    const retreat = (this.world?.mode === "boss" || this.world?.mode === "hunt" || this.world?.mode === "reckoning") && this.world.phase !== "victory" && this.world.phase !== "defeat";
    const reckoning = this.world?.mode === "reckoning";
    this.closeModal();
    this.startRun(this.profile.progress.currentStage, "campaign");
    if (retreat) this.toast(reckoning ? "You withdrew. The Reckoning cost nothing." : "You withdrew. The boss waits for your return.", "info");
  }

  private commitTimer: ReturnType<typeof setTimeout> | null = null;

  /** Combat produces a stream of small changes; publish them to React at most every 150 ms. */
  private commitSoon(): void {
    if (this.commitTimer) return;
    this.commitTimer = setTimeout(() => {
      this.commitTimer = null;
      this.commit();
    }, 150);
  }

  private commit(): void {
    if (this.commitTimer) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    const p = this.profile;
    p.lastActive = Date.now();
    this.profileStore.set({ profile: p, v: this.profileStore.get().v + 1 });
    this.save.schedule(p);
  }

  /** Re-derive the player's loadout after any progression change and push it into the live world. */
  private refreshLoadout(): void {
    if (!this.world) return;
    this.world.setLoadout(buildLoadout(this.profile));
  }

  // ---------------------------------------------------------------------
  // Loop
  // ---------------------------------------------------------------------

  /**
   * The world keeps moving while the player reads or manages: only the summon cinematic stops
   * it. Outside the farming loop (a boss challenge, a mode) a modal does pause the fight.
   */
  private get paused(): boolean {
    const m = this.uiStore.get().modal;
    if (!m || m.kind === "boss_intro") return false;
    if (m.kind === "summon_reveal") return true;
    return !this.world?.farming;
  }

  /** 2x battle speed unlocks with the first lessons done (or stage 3 cleared); it never changes the simulation, only how many steps run per frame. */
  get battleSpeedUnlocked(): boolean {
    return this.profile.progress.bestStage >= 3 || this.profile.tutorial.finished;
  }

  private simulate(dt: number): void {
    const world = this.world;
    if (!world) return;
    const steps = this.battleSpeedUnlocked && this.profile.settings.battleSpeed === 2 && world.phase !== "defeat" && world.phase !== "victory" && world.phase !== "boss_intro" ? 2 : 1;
    const modal = this.uiStore.get().modal;
    world.holdOrbs = modal !== null && modal.kind !== "boss_intro";
    if (!this.paused) for (let i = 0; i < steps; i++) world.update(dt);
    // The swing is heard as the blade starts to move (the wind-up), a beat before the hit lands:
    // each swing of the three-swing combo has its own whoosh, the one the renderer is posing.
    const pl = world.player;
    const swinging = pl.state === "windup";
    this.cues.observe(swinging || pl.state === "attack" || pl.state === "recover", dt);
    if (swinging && !this.wasWindingUp) this.audio.playCue(this.cues.windup(this.renderer?.comboSwing(pl.id)));
    this.wasWindingUp = swinging;
    this.processEvents(world.drainEvents());
    this.autoBindStep(dt);
    if (this.pending) {
      this.pending.left -= dt;
      if (this.pending.left <= 0) {
        const fn = this.pending.fn;
        this.pending = null;
        fn();
      }
    }
    this.tutorialElapsed += dt;
    // A reveal waits for a calm screen: no card for REVEAL_CALM seconds and no press for as long.
    this.screenFree = this.uiStore.get().modal || this.modalQueue.length > 0 ? 0 : this.screenFree + dt;
    this.revealAccum += dt;
    if (this.revealAccum >= 0.5) {
      this.revealAccum = 0;
      this.maybeRevealSignature();
    }
    this.hudAccum += dt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      const snap = world.snapshot();
      this.hudStore.set(snap);
      this.updateTutorial(snap);
    }
  }

  private lastRenderErrorAt = -Infinity;

  private render(alpha: number, dtReal: number): void {
    const r = this.renderer;
    // The news line retires itself and brings on what was waiting (after the renderer has drawn,
    // so a Fury total that just closed frees the spot this frame).
    if (this.pill.current || this.pill.waiting > 0) {
      if (this.pill.tick(performance.now(), this.pillContext())) this.syncPill();
    }
    if (r) {
      try {
        r.render(alpha, dtReal, this.paused);
      } catch (err) {
        const now = performance.now();
        if (now - this.lastRenderErrorAt > 5000) {
          this.lastRenderErrorAt = now;
          console.error("[ASCEND] render error", err instanceof Error ? `${err.name}: ${err.message}\n${err.stack}` : err);
        }
        return;
      }
      this.diagAccum += dtReal;
      if (this.diagAccum >= 0.5 && this.profile.settings.diagnostics) {
        this.diagAccum = 0;
        this.diagStore.set({ fps: this.loop.fps, ...r.stats(), frameMs: Math.round(this.loop.frameMs * 10) / 10 });
      }
      if (this.profile.settings.showFps) {
        // The average over the last whole second, and the drawing tier the renderer's governor
        // uses now (read, never set: Settings' choice may have been stepped down for slow frames).
        this.fpsFrames += 1;
        this.fpsTime += dtReal;
        if (this.fpsTime >= 1) {
          this.fpsStore.set({ fps: Math.round(this.fpsFrames / this.fpsTime), quality: this.visualQualityDrawn()?.drawn ?? null });
          this.fpsFrames = 0;
          this.fpsTime = 0;
        }
      }
    }
  }

  // ---------------------------------------------------------------------
  // Event processing: simulation -> progression, audio, UI
  // ---------------------------------------------------------------------

  private processEvents(events: GameEvent[]): void {
    if (events.length === 0) return;
    const p = this.profile;
    let dirty = false;
    let gold = 0;
    let xp = 0;
    let kills = 0;
    let cleared: Extract<GameEvent, { type: "stage_cleared" }> | null = null;
    this.renderer?.handleEvents(events);
    for (const c of this.cues.events(events, this.world?.player.id, this.allyOf)) this.audio.playCue(c);
    this.signatureDucks(events);
    for (const e of events) {
      switch (e.type) {
        case "death":
          // A Sovereign's rod, courtier or image is no foe of its own: it counts for nothing.
          if ((e.kind === "enemy" || e.kind === "boss") && !ENEMIES[e.defId]?.part) {
            kills += 1;
            if (e.elite) this.objectiveEvent("elites", 1);
            this.countForSignatures(e);
            p.progress.killsByEnemy[e.defId] = (p.progress.killsByEnemy[e.defId] ?? 0) + 1;
            if (e.kind === "boss") {
              p.progress.bossKills += 1;
              // First clears pay a core at the stage-clear screen; repeat kills have a chance here.
              const repeat = (this.world?.stage ?? 1) <= p.progress.bestStage;
              // A Reckoning pays Crowns only.
              if (repeat && this.world?.mode !== "reckoning" && this.rng.chance(REPEAT_BOSS_CORE_CHANCE)) {
                p.player.riftCores += 1;
                this.toast("Rift Core recovered", "essence");
              }
            }
            // The whole army learns from every kill: deployed shadows fully, the bench at 40%.
            const def = enemyDef(e.defId);
            const xpMult = computeModifiers(p).summonXpMult;
            for (const s of p.summons.collection) {
              const before = s.level;
              grantSummonXp(s, shadowXpShare(def.xp, this.world?.scaleStage ?? 1, s.deployed, xpMult));
              if (s.level > before && s.deployed) this.toast(`${summonDef(s.defId).name} reached level ${s.level}`, "level", true);
            }
            dirty = true;
          } else if (e.kind === "summon" && !e.sig && this.world?.entities.get(e.id)?.summon?.sovOwnerId === undefined) {
            // (A Legion soldier's end is not a shadow lost, nor that of an image or courtier a
            // Sovereign shadow raised for a few seconds.)
            this.run.summonsLost += 1;
            if (this.run.summonsLost === 1) this.tip("shadow_fallen", "A shadow has fallen. It will return.", "warn", true);
          }
          break;
        case "gold":
          gold += e.amount;
          break;
        case "xp":
          xp += e.amount;
          break;
        case "cast":
          if (e.id === this.world?.player.id) {
            // One ultimate is one cast, though each of its seven strikes repeats the event.
            if (startsCast(e)) {
              this.run.casts += 1;
              this.objectiveEvent("casts", 1);
              p.progress.abilityCasts += 1;
              if (e.ability !== "shadow_dash") this.completeTutorialIf("ability");
              dirty = true;
            }
            // Ascendant Fury's light is the renderer's (one flash on the seventh cut, none with
            // reduced effects); its strikes are notes of a figure (audio/cues.ts).
          }
          break;
        case "dodge":
          if (e.id === this.world?.player.id) {
            this.run.dodges += 1;
            this.completeTutorialIf("dodge");
          }
          break;
        case "essence_available":
          // The BIND pill itself is the call to act: the line explains it once, and for a boss's essence.
          if (e.isBoss) this.tip("boss_essence", "The Warden's essence lingers. Claim it.", "essence", 2);
          else this.tip("essence_lingers", "Essence lingers. Claim it before it fades.", "essence");
          this.offerAutoBind();
          break;
        case "command":
          break;
        case "wave_start":
          if (e.wave === 1 && this.world?.stage === 1 && !p.tutorial.finished) this.toast("The Ashen Verge. Hold the line.", "info");
          break;
        case "boss_intro":
          // The renderer's entrance owns the camera and the impact beat (render/cinematics/boss.ts).
          break;
        case "boss_phase":
          this.toast(this.world?.mode === "tyrant" ? "The Tyrant rages. Phase two." : phaseTwoLine(this.world?.boss?.defId), "warn", 2);
          break;
        case "reckoning_end":
          // The time the World sent: the result card is resolved after the batch, by when a second
          // step of a 2x frame may have run on.
          this.reckoningEndSeconds = e.seconds;
          break;
        case "tyrant_break":
          this.renderer?.flash(0xe9c97a, 0.35);
          if (TYRANT_TIERS.includes(e.count)) this.toast(`${e.count} bar${e.count === 1 ? "" : "s"} broken: a reward tier`, "gold", true);
          break;
        case "encounters_cleared":
          if (this.world?.farming) this.onEncountersCleared(e.stage, e.hurt);
          dirty = true;
          break;
        case "stage_advanced":
          this.onStageAdvanced(e.from, e.stage);
          break;
        case "stage_cleared":
          // Resolved after this batch's gold, XP and loot are counted, so result cards are complete.
          cleared = e;
          dirty = true;
          break;
        case "player_defeated":
          if (e.mode === "endless") this.onEndlessOver(e.wave);
          else if (e.mode === "campaign") this.onFarmingDefeat(e.stage);
          else if (e.mode === "boss") this.onBossDefeat(e.stage);
          else if (e.mode === "tyrant") this.onTyrantEnd(true);
          else if (e.mode === "reckoning") this.onReckoningEnd(false);
          else this.enqueueModal({ kind: "mode_result", mode: e.mode as ModeId, title: "You fell", subtitle: MODES[e.mode as ModeId].name, lines: [{ label: "Kills", value: `${this.run.kills}` }, { label: "Gold kept", value: `${this.run.gold}` }], success: false });
          break;
        case "elite_spawn": {
          const d = ELITES[e.affix as keyof typeof ELITES];
          if (!d) break;
          const name = `${d.name} ${enemyDef(e.defId).name}`;
          this.tip(`elite:${e.affix}`, `Elite: ${name}. ${d.blurb}`, "warn", 2);
          break;
        }
        case "shard_gain": {
          const inst = p.summons.collection.find((x) => x.defId === e.summonId || summonDef(x.defId).evolvedFrom === e.summonId);
          if (inst) {
            inst.shards += e.amount;
            p.player.essence += 3 * e.amount;
            dirty = true;
          }
          break;
        }
        case "perfect_dodge":
          this.run.perfect += 1;
          this.tip("perfect_dodge", "Perfect dodge: your next strike is a guaranteed critical.", "level", 2);
          break;
        case "ultimate_ready":
          // With AUTO on he casts it himself: the line is for a player holding the button.
          if (!this.profile.player.autoCast) this.toast("Ascendant Fury is ready", "level", 2);
          break;
        case "shake":
          this.renderer?.shake(e.strength);
          break;
        case "kill_streak": {
          const pr = signatureState(p).progress;
          if (e.count > pr.bestChain && p.player.signatures) p.player.signatures.progress.bestChain = e.count;
          break;
        }
        case "sig_cast":
          this.sigUse(e.sig, 1, 0);
          dirty = true;
          break;
        case "sig_synergy":
          if (recordSynergy(p, e.synergy)) {
            const def = SYNERGIES.find((d) => d.id === e.synergy);
            if (def) this.toast(`Combination discovered: ${def.name}`, "synergy", 2);
            dirty = true;
          }
          break;
        case "freeze":
          // A stop of the world is a beat, not a pause: at most about six frames, none with reduced effects.
          if (!this.reducedEffects()) this.loop.addFreeze(Math.min(e.duration, AUTHORED_FREEZE_MAX));
          break;
        default:
          break;
      }
    }
    if (gold > 0) {
      p.player.gold += gold;
      this.run.gold += gold;
      dirty = true;
    }
    if (kills > 0) {
      this.objectiveEvent("kills", kills);
      p.progress.totalKills += kills;
      this.run.kills += kills;
      if (this.mode === "rift") {
        p.player.essence += kills * RIFT_ESSENCE_PER_KILL;
      }
      dirty = true;
    }
    if (xp > 0) {
      const res = applyXp(p.player.level, p.player.xp, Math.round(xp * (this.world?.loadout.mods.xpMult ?? 1)));
      p.player.level = res.level;
      p.player.xp = res.xp;
      if (res.levelsGained > 0) this.onLevelUp(res.levelsGained);
      dirty = true;
    }
    const loot = this.world?.takeLoot() ?? [];
    if (loot.length > 0) {
      for (const l of loot) {
        this.addItem(l.item);
        if (this.run.mode === "crypt" || this.run.mode === "boss" || this.run.mode === "hunt") this.run.items.push(l.item);
      }
      dirty = true;
    }
    if (cleared) {
      if (cleared.mode === "boss") this.onBossVictory(cleared.stage);
      else if (cleared.mode === "hunt") this.onHuntVictory(cleared.stage);
      else if (cleared.mode === "tyrant") this.onTyrantEnd(false);
      else if (cleared.mode === "reckoning") this.onReckoningEnd(true);
      else this.onModeCleared(cleared.mode as ModeId, cleared.wave, cleared.time);
    }
    if (dirty) {
      this.afterProgression();
      this.commitSoon();
    }
  }

  private afterProgression(): void {
    const p = this.profile;
    const ui = this.uiStore.get();
    if (ui.panel !== "hero" && !ui.newBadges.hero) {
      const affordable = (["attack", "maxHp", "defense", "attackSpeed", "critChance", "critDamage"] as const).some((st) => canUpgradeStat(p, st).ok);
      if (affordable) this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, hero: true } }));
    }
    // The plaque's readiness follows the build: re-forecast when something that matters changed.
    if (p.progress.bossGate && this.world?.farming) this.requestForecast(false);
    // New techniques are revealed with a card: never in the middle of a boss fight or a mode.
    if (this.world?.farming) this.revealTechniques(learnTechniques(p));
    if (ui.panel !== "skills" && !this.rankBadgeShown && anyAbilityRankReady(p)) {
      this.rankBadgeShown = true;
      this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
    }
    this.watchApexDoors();
    this.checkSignatureDiscoveries();
    const newAch = evaluateAchievements(p);
    // Several earned at once are one line, not a queue of them.
    if (newAch.length === 1) this.toast(`Achievement: ${newAch[0]!.replace(/_/g, " ")}`, "level");
    else if (newAch.length > 1) this.toast(`${newAch.length} achievements earned`, "level");
    const newJournal = evaluateJournal(p);
    if (newJournal.length > 0) this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, rift: true } }));
    const q = currentQuest(p);
    if (q && isQuestComplete(p, q) && !p.progress.quest.complete) {
      p.progress.quest.complete = true;
      this.sfx("quest", { volume: 0.7 });
    }
  }

  private onLevelUp(levels: number): void {
    const p = this.profile;
    const from = p.player.level - levels;
    const points = skillPointsBetween(from, p.player.level);
    const picks = perkPicksBetween(from, p.player.level);
    p.player.skillPoints += points;
    p.player.pendingPerkChoices += picks;
    // Past 150 a level pays a skill point (for Apex) instead of a perk; once nothing is left to
    // buy it is only chatter, so a long-finished warrior is not told of every level.
    const ready = anyApexReady(p);
    this.sfx("level_up", { volume: picks > 0 || ready ? 0.9 : 0.45 });
    // One toast: a second would replace this one before it could be read.
    if (picks > 0) this.toast(`Level ${p.player.level}! ${picks > 1 ? `${picks} perks` : "A perk"} to choose`, "level");
    else this.toast(`Level ${p.player.level}! +${points} skill point${points === 1 ? "" : "s"}${ready ? ": an Apex rank is ready" : ""}`, "level", ready ? 1 : true);
    this.renderer?.levelUpBurst();
    if (this.world && !this.world.player.dead) {
      this.world.player.hp = Math.min(this.world.player.stats.maxHp, this.world.player.hp + this.world.player.stats.maxHp * 0.3);
    }
    for (const id of Object.keys(ABILITIES) as AbilityId[]) {
      if (ABILITIES[id].unlockLevel === p.player.level) this.toast(`Level ${p.player.level}! New ability: ${ABILITIES[id].name}`, "level");
    }
    // The Skills dot says something can be bought there now: never just "points are banked".
    if (this.uiStore.get().panel !== "skills" && (SKILLS.some((s) => canUnlockSkill(p, s.id).ok) || anyApexReady(p))) this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
    this.refreshLoadout();
    // Perks wait for the player: a chip pulses in the HUD instead of a modal freezing the fight.
  }

  /** Whether Apex was open, and which of its doors, at the last look (null before the first). */
  private apexDoorsSeen: string | null = null;

  /**
   * Says when Apex opens (the stage-39 boss falls) and when attack speed or crit rate reaching its
   * ceiling opens Double Strike or Prismatic Edge. A door a purchase opens needs no line: the
   * purchase has its own.
   */
  private watchApexDoors(): void {
    const p = this.profile;
    if (!apexVisible(p)) return;
    const isOpen = apexOpen(p);
    const doors = APEX_SKILLS.filter((id) => apexDoor(p, id).kind === "open");
    const sig = `${isOpen ? "A" : "-"}|${doors.join(",")}`;
    const before = this.apexDoorsSeen;
    this.apexDoorsSeen = sig;
    if (before === null || before === sig || !isOpen) return;
    const ready = doors.filter((id) => apexRanks(p)[id] < APEX_MAX[id]);
    let line: string | null = null;
    if (!before.startsWith("A")) line = ready.length ? `Apex is open: ${APEX_NAME[ready[0]!]} waits in Skills` : "Apex is open in Skills";
    else {
      const was = before.slice(2).split(",");
      // Only for a skill with ranks left to buy (after an ascension the ceiling is reached again).
      if (ready.includes("double") && !was.includes("double")) line = "Attack speed is at its ceiling: Double Strike is open";
      else if (ready.includes("prism") && !was.includes("prism")) line = "Crit rate is at its ceiling: Prismatic Edge is open";
    }
    if (!line) return;
    this.toast(line, "level", 2);
    if (this.uiStore.get().panel !== "skills") this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
  }

  /** Spend skill points on one Apex rank: a moment on the field, and a line saying what it does now. */
  buyApex(id: ApexSkillId): boolean {
    this.userGesture();
    const rank = buyApexRank(this.profile, id);
    if (rank === null) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    const maxed = rank >= APEX_MAX[id];
    this.toast(maxed ? `${APEX_NAME[id]} mastered: ${apexEffectText(id, rank)}` : `${APEX_NAME[id]} ${rank}/${APEX_MAX[id]}: ${apexEffectText(id, rank)}`, "level", 2);
    // The renderer's moment for it (the warrior's form, a flourish) plays the purchase's one sound;
    // with no warrior on screen to play it on, the stinger sounds alone.
    if (!this.renderer?.apexRankUp(id, rank, maxed)) this.apexCue(maxed || rank <= 1 ? "max" : "rank", id, rank);
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return true;
  }

  /** Opens Skills on its Apex view. */
  openApex(): void {
    this.uiStore.update((u) => ({ ...u, skillsView: "apex" }));
    this.setPanel("skills");
  }

  /** Open Skills on the signature skills' view (from the Power sheet). */
  openSignatures(): void {
    this.uiStore.update((u) => ({ ...u, skillsView: "signatures" }));
    this.setPanel("skills");
  }

  /** The Skills panel took its requested view. */
  clearSkillsView(): void {
    if (this.uiStore.get().skillsView) this.uiStore.update((u) => ({ ...u, skillsView: null }));
  }

  /** Many perks waiting (a long absence): spend every one, balanced across tones, in one tap. */
  autoPickPerks(): void {
    this.userGesture();
    const p = this.profile;
    const bought = doAutoPickPerks(p, this.rng);
    const n = Object.values(bought).reduce((a, b) => a + b, 0);
    this.closeModal();
    this.refreshLoadout();
    this.toast(`${n} perk${n === 1 ? "" : "s"}: ${boughtLine(bought)}`, "level");
    this.sfx("level_up", { volume: 0.6 });
    this.commit();
  }

  /** Opens the perk choice when the player taps the HUD chip. */
  openPerkChoice(): void {
    this.userGesture();
    this.offerPerkChoice();
  }

  private offerPerkChoice(): void {
    if (this.profile.player.pendingPerkChoices <= 0) return;
    // One perk card at a time, and never in the middle of a fight.
    if (this.uiStore.get().modal?.kind === "perk_choice" || this.modalQueue.some((m) => m.kind === "perk_choice")) return;
    if (this.inFight()) {
      this.toast("Choose your perk once the fight is over", "info");
      return;
    }
    this.enqueueModal({ kind: "perk_choice", perks: offerPerks(this.profile, this.rng) });
  }

  // ---------------------------------------------------------------------
  // Campaign: farming cycles, the boss gate, and deliberate boss challenges
  // ---------------------------------------------------------------------

  /** Every ordinary encounter of the farmed stage is down: pay the cycle, then move on or hold. */
  private onEncountersCleared(stage: number, hurt = 1): void {
    const p = this.profile;
    const mods = computeModifiers(p);
    const res = resolveCycle(p, stage, mods.goldFind, surgeLeap(p, stage, hurt));
    p.player.gold += res.gold;
    this.run.gold += res.gold;
    const lv = applyXp(p.player.level, p.player.xp, Math.round(res.xp * mods.xpMult));
    p.player.level = lv.level;
    p.player.xp = lv.xp;
    if (lv.levelsGained > 0) this.onLevelUp(lv.levelsGained);
    this.objectiveEvent("cycles", 1);
    if (res.gateReached) {
      this.sfx("boss_intro", { volume: 0.7, rate: 0.85 });
      this.renderer?.flash(0xc4453f, 0.18);
      this.uiStore.update((u) => ({ ...u, gateFlash: stage }));
      this.requestForecast(true);
    } else if (res.leapt > 1) {
      // Rift Memory: remembered ground falls away under a warrior this strong.
      this.sfx("level_up", { volume: 0.55, rate: 1.4 });
      this.renderer?.flash(0x9fd3ff, 0.14);
      this.toast(`Surge! Stages ${stage}–${stage + res.leapt - 1} · +${fmt(res.gold)} gold`, "level");
    } else if (res.stageCleared) {
      this.sfx("quest", { volume: 0.6 });
      this.toast(res.rememberedGate ? `Rift Memory: the gate at stage ${stage} opens · +${fmt(res.gold)} gold` : `Stage ${stage} cleared · +${fmt(res.gold)} gold`, "gold");
    } else {
      this.toast(`Stage ${stage} · +${fmt(res.gold)} gold`, "gold", true);
    }
    if (res.next !== stage) this.world?.queueStage(res.next);
    this.commitSoon();
  }

  private onStageAdvanced(from: number, stage: number): void {
    this.renderer?.onStageChanged();
    const depth = depthForStage(stage);
    if (depth !== depthForStage(from) && twistForDepth(depth)) {
      const t = TWISTS[twistForDepth(depth) as TwistId];
      this.sfx("boss_intro", { volume: 0.6, rate: 0.9 });
      this.renderer?.flash(t.tint, 0.4);
      this.toast(`Rift Depth ${romanDepth(depth)} · ${t.name}`, "level");
      this.tip(`depth:${t.id}`, `${t.blurb} ${t.counter}`, "info");
    } else if (regionForStage(stage).id !== regionForStage(from).id) {
      this.sfx("boss_intro", { volume: 0.5, rate: 1.2 });
      this.toast(depth > 1 ? `${regionForStage(stage).name} · Depth ${romanDepth(depth)}` : `${regionForStage(stage).name}`, "level");
    }
  }

  /** Falling while farming is never a dead end: step back a stage, hold, and get stronger. */
  private onFarmingDefeat(stage: number): void {
    if (this.run.resolved) return;
    this.run.resolved = true;
    this.coachUpgrade = true;
    this.pending = {
      left: 2.2,
      fn: () => {
        const p = this.profile;
        const fallback = resolveFarmingDefeat(p, stage);
        this.commit();
        this.startRun(fallback, "campaign");
        this.toast(fallback < stage ? `Fallen at stage ${stage}. Regrouping at stage ${fallback}: upgrade, then push on.` : "Fallen. Back on your feet: spend your gold.", "warn", 2);
      },
    };
  }

  private forecastTimer: ReturnType<typeof setTimeout> | null = null;
  private forecastKey = "";
  private pendingForecastKey = "";

  /** What the forecast depends on: if none of it changed, the old forecast still stands. */
  private forecastSignature(): string {
    const p = this.profile;
    const eq = Object.values(p.equipment.equipped).map((uid) => {
      const it = p.equipment.inventory.find((i) => i.uid === uid);
      return it ? `${it.uid}:${it.level}` : "";
    });
    const army = p.summons.collection.filter((s) => s.deployed).map((s) => `${s.defId}:${s.level}:${s.stars ?? 0}:${s.bond}`);
    return JSON.stringify([p.progress.bossGate, Math.min(p.player.level, 150), p.player.rank, p.player.statLevels, eq, army, p.skills.unlocked, p.player.abilityRanks, p.player.artForms, p.player.perks, p.player.weaponPath, p.player.apex]);
  }

  /**
   * Re-runs the boss forecast when something that matters changed. Fights run one per tick so
   * the frame never hitches; a newer request cancels an older one.
   */
  requestForecast(force: boolean): void {
    const gate = this.profile.progress.bossGate;
    if (!gate) {
      this.forecastStore.set(null);
      return;
    }
    const key = this.forecastSignature();
    if (!force && key === this.forecastKey && this.forecast?.stage === gate) return;
    // Already scheduled for this exact build: let it run rather than pushing it back again.
    if (!force && this.forecastTimer && key === this.pendingForecastKey) return;
    if (this.forecastTimer) clearTimeout(this.forecastTimer);
    this.pendingForecastKey = key;
    this.forecastTimer = setTimeout(() => this.runForecast(gate, key), force ? 0 : 900);
  }

  /** Runs the forecast fights in slices of a few milliseconds so frames keep flowing. */
  private runForecast(stage: number, key: string): void {
    this.forecastTimer = null;
    const job = ++this.forecastJob;
    const snapshot: Profile = JSON.parse(JSON.stringify(this.profile));
    const results: FightResult[] = [];
    let fight = 0;
    let stepper = bossFightStepper(snapshot, stage, FORECAST_SEEDS[0] as number);
    this.forecastStore.set({ forecast: this.forecast?.stage === stage ? this.forecast : null, running: true, stage });
    const slice = () => {
      if (job !== this.forecastJob || this.disposed) return;
      const until = performance.now() + 6;
      while (performance.now() < until) {
        const r = stepper.step(30);
        if (!r) continue;
        results.push(r);
        fight += 1;
        if (fight >= FORECAST_SEEDS.length) {
          this.forecast = summarizeForecast(stage, results);
          this.forecastKey = key;
          this.forecastStore.set({ forecast: this.forecast, running: false, stage });
          return;
        }
        stepper = bossFightStepper(snapshot, stage, FORECAST_SEEDS[fight] as number);
      }
      setTimeout(slice, 0);
    };
    slice();
  }

  /** Feeds daily and weekly objectives; announces any that just completed. */
  private objectiveEvent(counter: ObjectiveCounter, amount: number): void {
    const p = this.profile;
    refreshObjectives(p);
    const done = recordObjective(p, counter, amount);
    for (const d of done) {
      this.toast(`Objective complete: ${d.text}`, "level");
      this.sfx("quest", { volume: 0.5 });
      this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, rift: true } }));
    }
  }

  claimObjective(id: string): boolean {
    this.userGesture();
    const pay = doClaimObjective(this.profile, id);
    if (!pay) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    const parts = [pay.gold ? `+${fmt(pay.gold)} gold` : "", pay.essence ? `+${pay.essence} essence` : "", pay.cores ? `+${pay.cores} Rift Core${pay.cores > 1 ? "s" : ""}` : ""].filter(Boolean);
    this.toast(`${objectiveDef(id)?.text ?? "Objective"}: ${parts.join(", ")}`, "gold");
    this.sfx("gold", { volume: 0.7 });
    this.afterProgression();
    this.commit();
    return true;
  }

  /** The player chose to fight. Opens the readiness sheet first; the fight starts from there. */
  openBossChallenge(): void {
    this.userGesture();
    const gate = this.profile.progress.bossGate;
    if (!gate || !this.world?.farming) {
      this.sfx("error", { volume: 0.3 });
      return;
    }
    this.sfx("ui_tap", { volume: 0.6, rate: 0.8 });
    this.enqueueModal({ kind: "boss_ready", stage: gate, tips: this.takeReadinessTips(gate, 3).map((t) => t.id) });
    this.requestForecast(false);
  }

  /**
   * The only way into a boss fight. Called from the player's press on FIGHT; never from a
   * timer, an event, offline progress or a defeat. Returns false if nothing was started.
   */
  challengeBoss(): boolean {
    this.userGesture();
    const p = this.profile;
    const gate = p.progress.bossGate;
    const world = this.world;
    if (!gate || !world || !world.farming || world.player.dead || this.pending) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.challengeFrom = world.stage;
    this.closeModal();
    this.completeTutorialIf("boss");
    this.startRun(gate, "boss");
    this.sfx("boss_intro", { volume: 0.8, rate: 0.9 });
    this.renderer?.flash(0x1a0d0b, 0.45);
    return true;
  }

  private onBossVictory(stage: number): void {
    if (this.run.resolved) return;
    this.run.resolved = true;
    const p = this.profile;
    this.recordBossTime();
    const res = resolveBossVictory(p, stage, computeModifiers(p).goldFind);
    p.player.gold += res.gold;
    p.player.riftCores += res.cores;
    const lv = applyXp(p.player.level, p.player.xp, Math.round(res.xp * computeModifiers(p).xpMult));
    p.player.level = lv.level;
    p.player.xp = lv.xp;
    const late = (this.world?.takeLoot() ?? []).map((l) => l.item);
    for (const it of late) this.addItem(it);
    const items = [...this.run.items, ...late];
    this.objectiveEvent("bossWins", 1);
    const bossOrb = this.world?.orbs.find((o) => o.isBoss && !o.claimed);
    this.forecast = null;
    this.forecastStore.set(null);
    this.sfx("level_up", { volume: 1, rate: 0.8 });
    this.renderer?.flash(0xe9c97a, 0.4);
    this.renderer?.levelUpBurst();
    this.enqueueModal({ kind: "boss_victory", stage, defId: bossForStage(stage), gold: res.gold + this.run.gold, xp: res.xp, cores: res.cores, items, nextStage: res.next, unlocks: res.unlocks, seconds: Math.round(this.world?.time ?? 0), firstWin: res.firstWin, orbId: bossOrb?.id });
    if (lv.levelsGained > 0) this.onLevelUp(lv.levelsGained);
    this.afterProgression();
    this.commit();
  }

  private onBossDefeat(stage: number): void {
    if (this.run.resolved) return;
    this.run.resolved = true;
    const p = this.profile;
    const world = this.world;
    const boss = world ? Array.from(world.entities.values()).find((e) => e.kind === "boss") : undefined;
    const summary = {
      stage,
      defId: bossForStage(stage),
      bossHpLeft: boss ? Math.max(0, boss.hp / boss.stats.maxHp) : 1,
      bossPhase: boss?.boss?.phase ?? 1,
      seconds: Math.round(world?.time ?? 0),
      casts: this.run.casts,
      dodges: this.run.dodges,
      perfect: this.run.perfect,
      summonsLost: this.run.summonsLost,
    };
    const farmStage = resolveBossDefeat(p, this.run.farmStage || stage);
    this.coachUpgrade = true;
    this.commit();
    this.pending = {
      left: 1.8,
      fn: () => {
        this.startRun(farmStage, "campaign");
        this.enqueueModal({ kind: "boss_defeat", ...summary, farmStage, tips: this.takeReadinessTips(stage, 2) });
        this.requestForecast(true);
      },
    };
  }

  /**
   * BIND the fallen boss's essence from the victory card. The card steps aside for the attempt
   * (and the reveal, on success) and comes back afterwards with the attempts left.
   */
  bindBossEssence(orbId: number): void {
    this.userGesture();
    this.bindBossOrb(orbId);
  }

  private bindBossOrb(orbId: number): void {
    const ui = this.uiStore.get();
    const victory = ui.modal?.kind === "boss_victory" ? ui.modal : null;
    this.uiStore.update((u) => ({ ...u, modal: null }));
    this.bindOrb(orbId);
    if (!victory) return;
    const still = this.world?.peekOrb(orbId) ? orbId : undefined;
    const next: Modal = { ...victory, orbId: still };
    if (this.uiStore.get().modal) this.modalQueue.unshift(next);
    else this.uiStore.update((u) => ({ ...u, modal: next }));
  }

  /** The Boss Hunt list: cleared bosses to rematch. */
  openHunts(): void {
    this.userGesture();
    this.refreshKeys();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "hunt_pick" } }));
  }

  /** The Reckonings: each Sovereign and its tiers. A Reckoning starts only from its card's FIGHT. */
  openReckonings(): void {
    this.userGesture();
    this.refreshKeys();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "reckoning_pick" } }));
  }

  /** One Reckoning's card (from the list): its mechanics, its reward, the key, and FIGHT. */
  openReckoning(sovereign: SovereignId, tier: ReckoningTier): void {
    this.userGesture();
    this.refreshKeys();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "reckoning_ready", sovereign, tier } }));
  }

  /** A legendary shadow's crown card. */
  openCrown(instanceId: string): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "crown", instanceId } }));
  }

  /** The chosen path's awakening card. */
  openAwakening(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "awakening" } }));
  }

  /** The Rift Tyrant sheet: this week's boss, its twist, the tiers and the tries left. */
  openTyrant(): void {
    this.userGesture();
    this.refreshKeys();
    syncTyrantWeek(this.profile, new Date());
    this.uiStore.update((u) => ({ ...u, modal: { kind: "tyrant" } }));
  }

  /** A Tyrant try still in progress (left, replaced, or the tab closed) is scored as it stands. */
  private bankTyrant(): void {
    if (this.world?.mode === "tyrant" && !this.run.resolved && this.world.phase !== "victory" && this.world.phase !== "defeat") this.onTyrantEnd(false);
  }

  /** The minute is up, or the warrior fell: the score stands either way. */
  private onTyrantEnd(fell: boolean): void {
    if (this.run.resolved) return;
    this.run.resolved = true;
    const p = this.profile;
    // The week the fight began in, even if midnight on Sunday passed during it.
    const now = this.run.startedAt;
    const week = tyrantForWeek(now);
    const stage = this.world?.stage ?? tyrantStage(p);
    syncTyrantWeek(p, now);
    const bestBefore = p.tyrant.best;
    const res = recordTyrant(p, this.world?.tyrantScore ?? 0, now);
    let gold = 0;
    let essence = 0;
    let cores = 0;
    const items: EquipmentItem[] = [];
    for (const t of res.newTiers) {
      const r = tierReward(stage, t);
      gold += r.gold;
      essence += r.essence;
      cores += r.cores;
      if (r.gear) {
        const item = generateItem(this.rng, stage, t >= 6 ? "legendary" : "epic");
        this.addItem(item);
        items.push(item);
      }
    }
    p.player.gold += gold;
    p.player.essence += essence;
    p.player.riftCores += cores;
    this.objectiveEvent("modeRuns", 1);
    if (res.newTiers.length > 0) {
      this.sfx("level_up", { volume: 0.9, rate: 0.95 });
      this.renderer?.flash(0xe9c97a, 0.3);
    } else this.sfx("quest", { volume: 0.6 });
    const boss = ENEMIES[week.bossId]?.name ?? "The Tyrant";
    const lines: { label: string; value: string; tone?: "gold" | "jade" | "violet" }[] = [
      { label: "Bars broken", value: fmtBars(res.score), tone: "gold" },
      { label: "Week best", value: fmtBars(p.tyrant.best) },
      { label: "Tiers", value: `${p.tyrant.claimed}/${TYRANT_TIERS.length}` },
    ];
    if (gold > 0) lines.push({ label: "Gold", value: `+${fmt(gold)}`, tone: "gold" });
    if (essence > 0) lines.push({ label: "Essence", value: `+${fmt(essence)}`, tone: "violet" });
    if (cores > 0) lines.push({ label: "Cores", value: `+${cores}`, tone: "jade" });
    this.enqueueModal({ kind: "mode_result", mode: "tyrant", title: fell ? "The Tyrant stands" : "Time!", subtitle: `${boss} · ${TWISTS[week.twist].name}`, lines, success: !fell || res.score > 0, record: res.newBest && bestBefore > 0, items, tyrant: { claimed: p.tyrant.claimed, newTiers: res.newTiers, score: res.score } });
    this.afterProgression();
    this.commit();
  }

  /** Rematch a cleared boss. Spends a hunt key; never changes campaign progress. */
  startHunt(stage: number): boolean {
    this.userGesture();
    const p = this.profile;
    this.refreshKeys();
    const world = this.world;
    const ok = isBossStage(stage) && huntOpen(p, stage) && stage <= p.progress.bestStage && p.progress.bestStage >= MODES.hunt.unlockAfterStage && p.modes.keys.hunt > 0 && !!world?.farming && !world.player.dead && !this.pending;
    if (!ok) {
      this.sfx("error", { volume: 0.4 });
      this.toast(p.modes.keys.hunt <= 0 ? "Hunts refill tomorrow" : "Not available right now", "warn");
      return false;
    }
    p.modes.keys.hunt -= 1;
    this.closeModal();
    this.commit();
    this.startRun(stage, "hunt");
    this.sfx("boss_intro", { volume: 0.7, rate: 1.1 });
    return true;
  }

  private onHuntVictory(stage: number): void {
    if (this.run.resolved) return;
    this.run.resolved = true;
    const p = this.profile;
    this.recordBossTime();
    const goldFind = computeModifiers(p).goldFind;
    const gold = Math.round(stageClearGold(stage, goldFind) * 0.5);
    const xp = Math.round(stageClearXp(stage) * 0.5 * computeModifiers(p).xpMult);
    p.player.gold += gold;
    const lv = applyXp(p.player.level, p.player.xp, xp);
    p.player.level = lv.level;
    p.player.xp = lv.xp;
    const late = (this.world?.takeLoot() ?? []).map((l) => l.item);
    for (const it of late) this.addItem(it);
    this.objectiveEvent("bossWins", 1);
    const bossOrb = this.world?.orbs.find((o) => o.isBoss && !o.claimed);
    // A bound Sovereign's shadow grows from each Hunt of its gate won.
    const shards = sovereignHuntShards(p, stage);
    if (shards) this.toast(`+${shards.shards} shards for ${ENEMIES[shards.defId]?.name ?? "your Sovereign"}`, "essence", 2);
    this.sfx("level_up", { volume: 0.9, rate: 0.9 });
    this.renderer?.flash(0xe9c97a, 0.3);
    this.enqueueModal({ kind: "boss_victory", stage, defId: bossForStage(stage), gold: gold + this.run.gold, xp, cores: 0, items: [...this.run.items, ...late], nextStage: p.progress.currentStage, unlocks: [], seconds: Math.round(this.world?.time ?? 0), firstWin: false, orbId: bossOrb?.id, hunt: true });
    if (lv.levelsGained > 0) this.onLevelUp(lv.levelsGained);
    this.afterProgression();
    this.commit();
  }

  /** After the victory card: farming resumes at the next stage. */
  continueAfterVictory(): void {
    this.userGesture();
    const ui = this.uiStore.get();
    const next = ui.modal?.kind === "boss_victory" ? ui.modal.nextStage : clampFarmStage(this.profile, this.profile.progress.currentStage);
    this.closeModal();
    this.startRun(next, "campaign");
  }

  /** Farming was holding below the frontier: move up a stage now and keep pushing. */
  pushStage(): void {
    this.userGesture();
    const p = this.profile;
    const world = this.world;
    if (this.pending || world?.player.dead) {
      // The fall beat decides first; pushing then would be silently undone.
      this.toast("Your warrior is regrouping", "warn");
      return;
    }
    p.progress.autoPush = true;
    const next = clampFarmStage(p, (world?.farming ? world.stage : p.progress.currentStage) + 1);
    if (world?.farming && next !== world.stage) {
      p.progress.currentStage = next;
      world.moveToStage(next);
      this.toast(`Pushing to stage ${next}`, "level");
    }
    this.sfx("ui_tap", { volume: 0.6 });
    this.commit();
  }

  private onModeCleared(mode: ModeId, wave: number, time: number): void {
    const p = this.profile;
    if (mode === "trial") this.objectiveEvent("bossWins", 1);
    else this.objectiveEvent("modeRuns", 1);
    // A Crypt Keeper is boss-grade: it counts for the weekly boss objective too.
    if (mode === "crypt") this.objectiveEvent("bossWins", 1);
    this.sfx("level_up", { volume: 0.9, rate: 0.9 });
    if (mode === "trial") {
      const from = p.player.rank;
      const to = promote(p);
      this.refreshLoadout();
      this.renderer?.flash(0xe9c97a, 0.5);
      this.renderer?.levelUpBurst();
      this.enqueueModal({ kind: "rank_up", from, to, rewards: RANK_STEPS.find((r) => r.to === to)?.rewards ?? [] });
      return;
    }
    if (mode === "vault") {
      const best = p.modes.vaultBest;
      p.modes.vaultBest = Math.max(best, this.run.gold);
      this.enqueueModal({ kind: "mode_result", mode, title: "Vault emptied", subtitle: `${Math.round(time)} seconds`, lines: [{ label: "Gold", value: `+${this.run.gold}`, tone: "gold" }, { label: "Kills", value: `${this.run.kills}` }, { label: "Best haul", value: `${p.modes.vaultBest}` }], success: true, record: this.run.gold > best });
      return;
    }
    if (mode === "crypt") {
      const items = [...this.run.items].sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity));
      const best = items[0]?.rarity ?? "none";
      this.revealTechniques(learnTechniques(p, { keeperDefeated: true }));
      this.enqueueModal({ kind: "mode_result", mode, title: "Crypt plundered", subtitle: `${SLOT_LABEL[this.world?.cryptSlot ?? "weapon"]} relics`, lines: [{ label: "Relics", value: `${items.length}`, tone: "gold" }, { label: "Best", value: best }, { label: "Gold", value: `+${this.run.gold}`, tone: "gold" }], success: true, items });
      return;
    }
    if (mode === "rift") {
      this.enqueueModal({ kind: "mode_result", mode, title: "Rift sealed", subtitle: `${wave} waves`, lines: [{ label: "Essence", value: `+${this.run.kills * RIFT_ESSENCE_PER_KILL}`, tone: "jade" }, { label: "Oaths bound", value: `${this.run.raised}` }, { label: "Gold", value: `+${this.run.gold}`, tone: "gold" }], success: true });
    }
  }

  private onEndlessOver(wave: number): void {
    this.objectiveEvent("modeRuns", 1);
    const p = this.profile;
    const reached = Math.max(0, wave - 1);
    const best = p.modes.endlessBest;
    const scale = stageScale(Math.max(1, p.progress.bestStage)).reward;
    const gold = Math.round(reached * 45 * scale);
    const essence = reached * 6;
    p.player.gold += gold;
    p.player.essence += essence;
    p.modes.endlessBest = Math.max(best, reached);
    this.enqueueModal({ kind: "mode_result", mode: "endless", title: reached > best ? "New record" : "The climb ends", subtitle: `Wave ${reached} cleared`, lines: [{ label: "Gold", value: `+${gold + this.run.gold}`, tone: "gold" }, { label: "Essence", value: `+${essence}`, tone: "jade" }, { label: "Best", value: `Wave ${p.modes.endlessBest}` }], success: true, record: reached > best });
    this.afterProgression();
    this.commit();
  }

  private addItem(item: EquipmentItem): void {
    const p = this.profile;
    if (p.equipment.inventory.length >= INVENTORY_CAP) {
      this.objectiveEvent("gear", 1);
      p.player.gold += salvageValue(item);
      // A full bag in the late game salvages most drops: chatter, not news that queues over the fight.
      this.toast("Inventory full. Item salvaged for gold.", "warn", true);
      return;
    }
    p.equipment.inventory.push(item);
    this.objectiveEvent("gear", 1);
    // An empty slot is never a decision: once the gear lesson is learned, fill it straight away.
    const gearLearned = p.tutorial.finished || p.tutorial.completed.includes("gear");
    if (gearLearned && !p.equipment.equipped[item.slot]) {
      p.equipment.equipped[item.slot] = item.uid;
      this.refreshLoadout();
      this.toast(`Equipped: ${itemName(item)}`, "gold");
      this.sfx("equip", { volume: 0.5 });
      return;
    }
    // Loot announces itself in proportion to its worth.
    if (item.effect) {
      this.toast(`${item.rarity === "legendary" ? "Legendary" : "Epic"}: ${itemName(item)} ✦ ${GEAR_EFFECTS[item.effect].name}`, "gold");
      this.sfx("level_up", { volume: 0.7, rate: 1.15 });
      this.renderer?.flash(item.rarity === "legendary" ? 0xe9c56f : 0xb595e6, 0.18);
    } else this.toast(`Found: ${itemName(item)}`, "gold", true);
    this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, gear: true } }));
  }

  // ---------------------------------------------------------------------
  // Player actions
  // ---------------------------------------------------------------------

  castAbility(id: AbilityId): boolean {
    this.userGesture();
    const ok = this.world?.castAbility(id) ?? false;
    if (!ok) this.sfx("error", { volume: 0.25, minInterval: 200 });
    return ok;
  }

  /** A hit-stop granted by the renderer's impact policy (already capped and cooled down). */
  hitStop(seconds: number): void {
    this.loop.addFreeze(seconds);
  }

  /** Tap on the battlefield: an enemy under the finger becomes the focus target (tap again to clear). */
  focusAt(clientX: number, clientY: number): void {
    // A tap during a boss's entrance skips it (the fight itself starts on its own clock).
    if (this.renderer?.skipBossEntrance()) return;
    const world = this.world;
    const id = this.renderer?.pickEnemy(clientX, clientY) ?? null;
    if (!world || id === null) return;
    if (world.focusId === id) {
      world.setFocus(-1);
      this.sfx("ui_tap", { volume: 0.3, rate: 0.8 });
      return;
    }
    if (world.setFocus(id)) {
      this.sfx("ui_tap", { volume: 0.5, rate: 1.3 });
      this.tip("focus", "Focus: your warrior and army strike this foe first. Tap it again to release.", "info");
    }
  }


  /** Whether a body fights for the warrior (a Sovereign's shadow casting its mechanic sounds softer). */
  private readonly allyOf = (id: number): boolean => this.world?.entities.get(id)?.faction === "ally";

  dodge(): boolean {
    this.userGesture();
    const ok = this.world?.dodge() ?? false;
    if (!ok) this.sfx("error", { volume: 0.25, minInterval: 200 });
    return ok;
  }

  toggleAutoCast(): void {
    this.userGesture();
    const p = this.profile;
    p.player.autoCast = !p.player.autoCast;
    this.world?.setAutoCast(p.player.autoCast);
    this.sfx("ui_tap");
    this.toast(p.player.autoCast ? "Auto abilities on" : "Auto abilities off", "info");
    this.commit();
  }

  setCommand(cmd: SummonCommand): void {
    this.userGesture();
    const p = this.profile;
    p.summons.command = cmd;
    this.world?.setCommand(cmd);
    this.completeTutorialIf("command");
    this.commit();
  }

  /**
   * BIND. Rolls against the chance shown on the button. The very first extraction always
   * succeeds so every new player gets their first shadow; after that, pity softens bad luck.
   */
  claimEssence(orbId: number): void {
    this.userGesture();
    this.bindOrb(orbId);
  }

  /** A BIND with its full staging (a tap, or auto-bind on a species' first bind). */
  private bindOrb(orbId: number): void {
    const world = this.world;
    if (!world) return;
    const peek = world.peekOrb(orbId);
    if (!peek) return;
    const p = this.profile;
    const first = !p.summons.firstSummonSeen;
    // A Sovereign's essence swears true the first time: its first BIND (until it is bound) is certain.
    const sovereignOath = certainSovereignBind(p, peek.summonId, peek.isBoss);
    p.summons.totalAttempts += 1;
    this.objectiveEvent("binds", 1);
    const roll = first || sovereignOath ? 0 : this.rng.next();
    const result = resolveExtraction(p, peek.summonId, roll, { elite: peek.elite, bonus: computeModifiers(p).extractionBonus });
    if (!result.success) {
      const left = world.failExtraction(orbId);
      // The dry crack plays on the collapse (renderer cue); without a renderer, play it now.
      if (!this.renderer) this.sfx("bind_fail", { volume: 0.9 });
      this.renderer?.playExtractionFail(peek.pos);
      const pity = p.summons.pity[peek.summonId] ?? 0;
      const firstRefusal = p.summons.totalAttempts <= 6 && !this.explainedBind;
      this.explainedBind = true;
      if (firstRefusal) this.toast("BIND is a chance. Every refusal raises the next one until the oath must be kept.", "info", 2);
      else if (left > 0) this.toast(`The oath is refused. ${left} attempt${left > 1 ? "s" : ""} left.`, "warn", 2);
      else if (peek.isBoss) {
        // A boss gives three attempts a kill. The way to more is a rematch, and the chance it has
        // climbed to is kept: say so, with the number.
        const next = Math.round(extractionChance(p, peek.summonId, { bonus: computeModifiers(p).extractionBonus }) * 100);
        this.toast(`The oath is refused. Hunt it again from the Rift tab: its chance is now ${next}%.`, "warn", 2);
      } else this.toast(`The oath is refused. +${result.essenceOnFail} essence, next attempt +${Math.round(pity * 12)}%`, "warn", 2);
      this.afterProgression();
      this.commit();
      return;
    }
    const orb = world.claimEssence(orbId);
    if (!orb) return;
    const outcome = doClaimEssence(p, orb.summonId);
    if (outcome.kind === "new") p.summons.firstSummonSeen = true;
    this.run.raised += 1;
    // The first shadow joins the fight at once: the player should see their army before learning menus.
    if (first && outcome.kind === "new" && outcome.instance) {
      setDeployed(p, outcome.instance.instanceId, true, computeModifiers(p).deploySlots);
      this.refreshLoadout();
      this.completeTutorialIf("deploy");
    }
    const modal: Modal = { kind: "summon_reveal", outcome, summonId: orb.summonId, first: first && outcome.kind === "new", cinematicDone: false };
    // BIND / ARISE, staged by rarity in the scene. The renderer reports the naming beat
    // (revealNamed); the timer below only covers a missing or stalled renderer.
    const duplicate = outcome.kind !== "new";
    const reveal = { rarity: summonDef(orb.summonId).rarity, first: first && outcome.kind === "new", duplicate, owned: duplicate, quickReveals: p.settings.quickReveals, boss: orb.isBoss };
    const staged = this.renderer?.playArise({ summonId: orb.summonId, pos: orb.pos, first: reveal.first, duplicate, owned: duplicate, quickReveals: reveal.quickReveals, boss: orb.isBoss }) ?? null;
    this.revealStaging = staged?.staging ?? selectReveal(reveal);
    this.uiStore.update((u) => ({ ...u, modal, newBadges: { ...u.newBadges, summons: true }, selectedSummon: outcome.instance?.instanceId ?? u.selectedSummon }));
    if (this.cinematicTimer) clearTimeout(this.cinematicTimer);
    const length = staged ? staged.length : this.profile.settings.reducedEffects ? REDUCED_FADE : REVEAL_LENGTH[this.revealStaging];
    this.cinematicTimer = setTimeout(() => this.revealNamed(), Math.round(length * 1000) + (staged ? 1500 : 0));
    if (outcome.kind === "duplicate") this.toast(`+${outcome.essenceGained} Essence, +1 shard`, "essence");
    this.completeTutorialIf("summon");
    this.afterProgression();
    this.commit();
  }

  private revealStaging: RevealStaging = "common";

  // ---------------------------------------------------------------------
  // Auto-bind (Settings): essences bind on their own, at a tap's chance and by a tap's rules.
  // A species' first bind (a Sovereign's included) is staged in full, as a tap would; a repeat is
  // quiet, summed up in one line at most every AUTO_BIND_SUMMARY seconds. Off, nothing here runs.
  // ---------------------------------------------------------------------

  /** How long an essence shows before auto-bind reaches for it, and the beat between attempts. */
  static readonly AUTO_BIND_DELAY = 0.8;
  static readonly AUTO_BIND_GAP = 0.45;
  /** A boss's essence binds from its victory card, once the card has been read. */
  static readonly AUTO_BIND_CARD_DELAY = 1.6;
  static readonly AUTO_BIND_SUMMARY = 4;
  /** A summary waits this long after its first bind, so a burst is said as one line. */
  static readonly AUTO_BIND_GATHER = 1.5;

  private autoBindClock = 0;
  private autoBindNext = 0;
  /** When each waiting essence was first seen (auto-bind's clock). */
  private readonly autoBindSeen = new Map<number, number>();
  private autoBindTally = { bound: 0, refused: 0, essence: 0, shards: 0 };
  private autoBindSaidAt = -Infinity;
  private autoBindTallyFrom = 0;
  private autoBindRetryAt = 0;

  private autoBindStep(dt: number): void {
    const world = this.world;
    if (!world) return;
    const p = this.profile;
    const ui = this.uiStore.get();
    if (ui.autoBindOffer && (p.settings.autoBind || !world.orbs.some((o) => !o.claimed))) this.uiStore.update((u) => ({ ...u, autoBindOffer: false }));
    if (!p.settings.autoBind) {
      this.autoBindSeen.clear();
      this.sayAutoBind(true);
      return;
    }
    this.autoBindClock += dt;
    this.sayAutoBind(false);
    const modal = ui.modal;
    // A reveal on screen stops everything (the next waits for it); the victory card does not.
    if (modal?.kind === "summon_reveal") return;
    for (const id of this.autoBindSeen.keys()) if (!world.peekOrb(id)) this.autoBindSeen.delete(id);
    let pick: (typeof world.orbs)[number] | null = null;
    for (const o of world.orbs) {
      if (o.claimed) continue;
      let seen = this.autoBindSeen.get(o.id);
      if (seen === undefined) {
        seen = this.autoBindClock;
        this.autoBindSeen.set(o.id, seen);
      }
      // A boss's essence binds from its victory card; any other card holds the field's essences.
      const ready = o.isBoss ? modal?.kind === "boss_victory" && modal.orbId === o.id : modal === null;
      if (!pick && ready && this.autoBindClock - seen >= (o.isBoss ? GameController.AUTO_BIND_CARD_DELAY : GameController.AUTO_BIND_DELAY)) pick = o;
    }
    if (!pick || this.autoBindClock < this.autoBindNext) return;
    this.autoBindNext = this.autoBindClock + (pick.isBoss ? GameController.AUTO_BIND_CARD_DELAY : GameController.AUTO_BIND_GAP);
    // A species' first bind keeps its scene (and its rules: the very first and a Sovereign's are certain).
    const first = !p.summons.firstSummonSeen || !ownedSpecies(p).includes(pick.summonId);
    if (first) {
      if (pick.isBoss) this.bindBossOrb(pick.id);
      else this.bindOrb(pick.id);
      return;
    }
    this.quietBind(pick.id);
  }

  /** A repeat bind, without its scene: the same roll, pity and rewards as a tap. */
  private quietBind(orbId: number): void {
    const world = this.world;
    const peek = world?.peekOrb(orbId);
    if (!world || !peek) return;
    const p = this.profile;
    p.summons.totalAttempts += 1;
    this.objectiveEvent("binds", 1);
    const result = resolveExtraction(p, peek.summonId, this.rng.next(), { elite: peek.elite, bonus: computeModifiers(p).extractionBonus });
    const t = this.autoBindTally;
    if (t.bound + t.refused === 0) this.autoBindTallyFrom = this.autoBindClock;
    if (!result.success) {
      world.failExtraction(orbId);
      t.refused += 1;
      t.essence += result.essenceOnFail;
    } else {
      world.claimEssence(orbId);
      const outcome = doClaimEssence(p, peek.summonId);
      this.run.raised += 1;
      t.bound += 1;
      t.essence += outcome.essenceGained;
      t.shards += outcome.shardsGained;
      this.sfx("summon_claim", { volume: 0.22, rate: 1.25, minInterval: 400 });
    }
    this.afterProgression();
    this.commitSoon();
  }

  /**
   * The summary line: at most one every AUTO_BIND_SUMMARY seconds (`now`: whatever is waiting). It is
   * low-weight news, which the event pill drops while another line holds the spot (a fall, an
   * objective, a skill's moment); the tally is kept until the line is actually shown, so no bind goes
   * unsaid. A refused try is made again a little later, not every frame.
   */
  private sayAutoBind(now: boolean): void {
    const t = this.autoBindTally;
    if (t.bound + t.refused === 0) return;
    if (!now && (this.autoBindClock - this.autoBindSaidAt < GameController.AUTO_BIND_SUMMARY || this.autoBindClock - this.autoBindTallyFrom < GameController.AUTO_BIND_GATHER)) return;
    const at = performance.now();
    if (at < this.autoBindRetryAt) return;
    const what = [t.bound ? `${t.bound} bound` : "", t.refused ? `${t.refused} refused` : ""].filter(Boolean).join(", ");
    const gain = [t.essence ? `+${fmt(t.essence)} essence` : "", t.shards ? `+${t.shards} shard${t.shards === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
    if (!this.toast(`Auto-bind: ${what}${gain ? ` · ${gain}` : ""}`, "essence", true)) {
      this.autoBindRetryAt = at + 500;
      return;
    }
    this.autoBindSaidAt = this.autoBindClock;
    this.autoBindTally = { bound: 0, refused: 0, essence: 0, shards: 0 };
  }

  /** Three essences or more waiting with auto-bind off: offer it, once ever. */
  private offerAutoBind(): void {
    const world = this.world;
    const p = this.profile;
    if (!world || p.settings.autoBind || !p.summons.firstSummonSeen || !p.tutorial.finished || this.uiStore.get().autoBindOffer) return;
    if (world.orbs.filter((o) => !o.claimed && !o.isBoss).length < 3 || !tipOpen(p, AUTO_BIND_OFFER, 1)) return;
    this.takeTip(AUTO_BIND_OFFER, 1);
    this.uiStore.update((u) => ({ ...u, autoBindOffer: true }));
  }

  /** The offer's switch: auto-bind on (Settings turns it off). */
  acceptAutoBind(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, autoBindOffer: false }));
    this.updateSettings({ autoBind: true });
    this.toast("Auto-bind is on. Settings turns it off.", "essence");
  }

  /** The reveal reached its naming beat: the interface may show the name (cinematicDone). */
  revealNamed(): void {
    if (this.cinematicTimer) clearTimeout(this.cinematicTimer);
    this.cinematicTimer = null;
    this.uiStore.update((u) => (u.modal?.kind === "summon_reveal" && !u.modal.cinematicDone ? { ...u, modal: { ...u.modal, cinematicDone: true } } : u));
  }

  /**
   * A tap on the reveal: skips the sequence to its naming beat (from 0.4s on) and shows the name.
   * A tap in the first 0.4s is ignored.
   */
  skipReveal(): void {
    if (this.uiStore.get().modal?.kind !== "summon_reveal") return;
    const r = this.renderer;
    if (!r || r.skipCinematic()) this.revealNamed();
  }

  /** Sound for a beat of a boss sequence: the entrance's impact, the death's shattering. */
  bossCue(name: "impact" | "shatter"): void {
    if (name === "impact") this.sfx("boss_impact", { volume: 0.95 });
    else this.sfx("bind_oath", { volume: 0.7, rate: 0.55 });
  }

  /** The stinger of a bought Apex rank (the renderer cues it with its flourish). */
  // ---------------------------------------------------------------------
  // Signature skills (CONTRACT: names and shapes are fixed; the simulation side fills the bodies,
  // the renderer side fills preview). Each returns whether it took.
  // ---------------------------------------------------------------------

  /** Equip a found signature skill in a slot (moving it if it sits in another). Not in a boss or mode fight. */
  equipSignature(id: SignatureId, slot: number): boolean {
    this.userGesture();
    if (this.inFight()) {
      this.toast("Change signature skills once the fight is over", "info");
      return false;
    }
    if (!doEquipSignature(this.profile, id, slot)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.signatureChanged();
    return true;
  }

  /** Empty a signature slot. Not in a boss or mode fight. */
  unequipSignature(slot: number): boolean {
    this.userGesture();
    if (this.inFight()) {
      this.toast("Change signature skills once the fight is over", "info");
      return false;
    }
    if (!doUnequipSignature(this.profile, slot)) return false;
    this.signatureChanged();
    return true;
  }

  /** Buy the next rank of a signature skill with skill points (any time, as Apex ranks). */
  buySignatureRank(id: SignatureId): boolean {
    this.userGesture();
    const rank = doBuySignatureRank(this.profile, id);
    if (rank === null) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.toast(`${SIGNATURES[id].name} rank ${rank}`, "level");
    this.signatureChanged();
    return true;
  }

  /** Choose (or change) a signature skill's evolution. Not in a boss or mode fight. */
  chooseEvolution(id: SignatureId, evo: EvolutionId): boolean {
    this.userGesture();
    if (this.inFight()) {
      this.toast("Change evolutions once the fight is over", "info");
      return false;
    }
    if (!doChooseEvolution(this.profile, id, evo)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.signatureChanged();
    return true;
  }

  private signatureChanged(): void {
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
  }

  /** Mastery from the fight: a cast or a kill of skill `id` (tier-ups are said once, the evolution choice pointed to). */
  private sigUse(id: SignatureId, casts: number, kills: number): void {
    const tier = addMastery(this.profile, id, casts, kills);
    if (tier === null) return;
    this.announceMastery(id, tier);
    this.refreshLoadout();
  }

  private announceMastery(id: SignatureId, tier: MasteryTier): void {
    const name = SIGNATURES[id].name;
    if (tier === 1 && SIGNATURES[id].evolutions.length > 0) this.toast(`${name}: Adept. Choose its evolution in Skills`, "level", 2);
    else this.toast(`${name}: ${MASTERY_NAME[tier]}`, "level", 2);
    if (this.uiStore.get().panel !== "skills") this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
  }

  /** A foe fell: the counters signature discovery keeps (elites, bosses by kind) and mastery kills. */
  private countForSignatures(e: Extract<GameEvent, { type: "death" }>): void {
    const s = this.profile.player.signatures;
    if (!s) return;
    if (e.elite) s.progress.elites += 1;
    if (e.kind === "boss") s.progress.bossKills[e.defId] = (s.progress.bossKills[e.defId] ?? 0) + 1;
    if (e.sig) this.sigUse(e.sig, 0, 1);
  }

  /**
   * A boss fight won (a gate challenge or a Boss Hunt; a Rank Trial is a test, not a boss fight):
   * how long it took from its entrance's end, for Time Fracture's discovery. A boss that falls
   * before its entrance is over counts as a tenth of a second.
   */
  private recordBossTime(): void {
    const w = this.world;
    const s = this.profile.player.signatures;
    if (!w || !s || w.bossEngagedAt < 0) return;
    const sec = Math.max(0.1, Math.round((w.time - w.bossEngagedAt) * 10) / 10);
    if (s.progress.fastestBoss <= 0 || sec < s.progress.fastestBoss) s.progress.fastestBoss = sec;
  }

  private revealAccum = 0;
  /** Seconds the screen has had no card up or waiting. */
  private screenFree = 0;

  /** New signature skills found: they wait in line for their reveal. */
  private checkSignatureDiscoveries(): void {
    const found = checkDiscoveries(this.profile);
    if (found.length === 0) return;
    if (this.uiStore.get().panel !== "skills") this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
  }

  /**
   * One reveal at a time, only while the warrior is farming and the screen has been calm a moment
   * (no card up or waiting, no press, for REVEAL_CALM seconds): never in a boss or mode fight, never
   * over another card, never from offline progress. The rest wait their turn.
   */
  private maybeRevealSignature(): void {
    const w = this.world;
    if (!w || !w.farming || w.player.dead || this.pending || this.uiStore.get().modal || this.modalQueue.length > 0) return;
    if (this.screenFree < REVEAL_CALM || performance.now() - this.lastGestureAt < REVEAL_CALM * 1000) return;
    const next = pendingReveals(this.profile)[0];
    if (!next) return;
    this.uiStore.update((u) => ({ ...u, modal: { kind: "signature_reveal", id: next } }));
  }

  /**
   * Play a signature skill's sequence on the battlefield as a preview: the same animation as the
   * real cast, on stand-in figures, dealing nothing and touching nothing in the fight. `hold`: it
   * stays up, playing again, until `stopSignaturePreview` (the reveal); `band`: the page's px from
   * its top within which it must play (a sheet covers the rest).
   */
  previewSignature(id: SignatureId, evo: EvolutionId | null = null, opts: { mastery?: MasteryTier; synergy?: SynergyId; hold?: boolean; band?: number } = {}): boolean {
    // A boss or mode fight is not dimmed under stand-ins: its telegraphs are the player's to read.
    if (this.inFight()) return false;
    return this.renderer?.previewSignature(id, evo, opts) ?? false;
  }

  /**
   * The visual quality the battlefield is drawing now, against the one chosen in Settings: the
   * renderer steps down on its own when frames stay slow (null without a renderer).
   */
  visualQualityDrawn(): { chosen: VisualQuality; drawn: VisualQuality } | null {
    const r = this.renderer;
    if (!r) return null;
    const st = r.signatureStats();
    return { chosen: st.chosen, drawn: st.quality };
  }

  /** Close the preview (it fades out). */
  stopSignaturePreview(): void {
    this.renderer?.stopPreview();
  }

  /**
   * The battlefield half of a signature skill's reveal (the sheet is the interface's): returns when
   * the name and the details may show and how long the moment runs, or null when there is no canvas
   * (show the sheet at once). Close it with `endSignatureReveal`.
   */
  playSignatureReveal(id: SignatureId): { nameAt: number; detailsAt: number; length: number; full: boolean } | null {
    return this.renderer?.playSignatureReveal(id) ?? null;
  }

  /** A tap on the reveal: skip to its details. True once the name may show. */
  skipSignatureReveal(): boolean {
    return this.renderer?.skipSignatureReveal() ?? true;
  }

  endSignatureReveal(): void {
    this.renderer?.endSignatureReveal();
  }

  /**
   * Sounds of signature events that did not come through the simulation (the preview's stand-ins,
   * development casts): the same cues as a real cast.
   */
  signatureSound(events: GameEvent[]): void {
    for (const c of this.cues.events(events, this.world?.player.id, this.allyOf)) this.audio.playCue(c);
    this.signatureDucks(events);
  }

  /** King's Judgement's hush dips the whole mix for a moment. */
  private signatureDucks(events: GameEvent[]): void {
    for (const e of events) if (e.type === "sig_beat" && e.beat === "hush") this.audio.dip(0.45, 900);
  }

  /** The player has seen a signature skill's reveal (the next one may show, a moment later). */
  signatureRevealed(id: SignatureId): void {
    if (markRevealed(this.profile, id)) this.commit();
    const m = this.uiStore.get().modal;
    if (m?.kind === "signature_reveal" && m.id === id) this.closeModal();
    this.screenFree = 0;
  }

  apexCue(kind: "rank" | "max", _skill: string, rank: number): void {
    void _skill;
    this.audio.playCue(this.cues.apexRank(kind === "max", rank));
  }

  /** Sound for a beat of the BIND sequence (the renderer cues it on the beat). */
  ariseCue(name: AriseCue, staging: RevealStaging, rarity: string): void {
    switch (name) {
      case "duck":
        this.audio.duck(200);
        break;
      case "claim":
        this.sfx("summon_claim", { volume: staging === "quick" ? 0.45 : 0.6, rate: 1.25 });
        break;
      case "drone":
        this.sfx(staging === "legendary" ? "bind_drone_xl" : staging === "epic" ? "bind_drone_l" : staging === "rare" ? "bind_drone_m" : "bind_drone_s", { volume: 0.9 });
        break;
      case "oath":
        this.sfx("bind_oath", { volume: staging === "quick" ? 0.6 : 0.95, rate: oathRate(rarity) });
        break;
      case "pad":
        this.sfx("bind_pad", { volume: 0.8 });
        this.sfx("summon_first", { volume: 0.5 });
        break;
      case "vibrate":
        try {
          if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(20);
        } catch {
          /* not supported */
        }
        break;
      case "fail":
        this.sfx("bind_fail", { volume: 0.9 });
        break;
    }
  }

  /** Called when the player closes the reveal. New summons auto-deploy when the tutorial is behind us and a slot is free. */
  finishSummonReveal(): void {
    const ui = this.uiStore.get();
    if (ui.modal?.kind !== "summon_reveal") return;
    const outcome = ui.modal.outcome;
    const p = this.profile;
    if (outcome.kind === "new" && outcome.instance && p.tutorial.completed.includes("deploy")) {
      const slots = computeModifiers(p).deploySlots;
      if (setDeployed(p, outcome.instance.instanceId, true, slots)) {
        this.toast(`${summonDef(outcome.instance.defId).name} deployed`, "essence");
        this.refreshLoadout();
      }
    }
    this.closeModal();
    this.commit();
  }

  /**
   * Buy max: as many levels of `stat` as gold allows, in one tap (the hold's own purchase, repeated:
   * the same prices and levels). One sound and one line; a milestone crossed still says so.
   */
  buyMaxStat(stat: UpgradeableStat): BuyMaxResult {
    this.userGesture();
    const p = this.profile;
    const before = p.player.statLevels[stat];
    const res = doBuyMaxStat(p, stat);
    if (res.levels === 0) {
      this.sfx("error", { volume: 0.3 });
      return res;
    }
    this.objectiveEvent("upgrades", res.levels);
    this.coachUpgrade = false;
    const after = p.player.statLevels[stat];
    const milestones = (stat === "attack" || stat === "maxHp") ? Math.floor(after / MILESTONE_EVERY) - Math.floor(before / MILESTONE_EVERY) : 0;
    if (milestones > 0) {
      this.sfx("level_up", { volume: 0.8, rate: 1.1 });
      this.renderer?.flash(0xe9c97a, 0.25);
      this.renderer?.levelUpBurst();
    }
    this.toast(`${STAT_LABEL[stat]} +${res.levels} level${res.levels === 1 ? "" : "s"} for ${fmt(res.cost)} gold${milestones > 0 ? ` · milestone ×${MILESTONE_MULT}${milestones > 1 ? ` (${milestones})` : ""}` : ""}`, "level");
    if (this.uiStore.get().guide?.target.startsWith("upgrade-")) this.uiStore.update((u) => ({ ...u, guide: null }));
    this.sfx("upgrade", { volume: 0.6, rate: 1.05 });
    this.refreshLoadout();
    this.completeTutorialIf("upgrade");
    this.afterProgression();
    this.commit();
    return res;
  }

  /** Enhance all: every worn item as far as gold allows, the cheapest level first; one line for it all. */
  enhanceAll(): EnhanceAllResult {
    this.userGesture();
    const res = doEnhanceAll(this.profile);
    if (res.levels === 0) {
      this.sfx("error", { volume: 0.3 });
      this.toast(this.profile.equipment.inventory.length ? "Nothing worn can be enhanced with the gold you have" : "Nothing worn to enhance", "info");
      return res;
    }
    this.objectiveEvent("upgrades", res.levels);
    this.toast(`Enhanced ${res.items.length} item${res.items.length === 1 ? "" : "s"}: +${res.levels} level${res.levels === 1 ? "" : "s"} for ${fmt(res.cost)} gold`, "level");
    this.sfx("upgrade", { volume: 0.6 });
    this.sfx("equip", { volume: 0.5, rate: 1.1 });
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return res;
  }

  upgradeStat(stat: UpgradeableStat): UpgradeAttempt {
    const res = doUpgradeStat(this.profile, stat);
    if (res.ok) {
      this.objectiveEvent("upgrades", 1);
      this.coachUpgrade = false;
      const lvNow = this.profile.player.statLevels[stat];
      if ((stat === "attack" || stat === "maxHp") && lvNow % MILESTONE_EVERY === 0) {
        this.toast(`${STAT_LABEL[stat]} milestone: ×${MILESTONE_MULT}`, "level");
        this.sfx("level_up", { volume: 0.8, rate: 1.1 });
        this.renderer?.flash(0xe9c97a, 0.25);
        this.renderer?.levelUpBurst();
      }
      if (this.uiStore.get().guide?.target.startsWith("upgrade-")) this.uiStore.update((u) => ({ ...u, guide: null }));
      this.sfx("upgrade", { volume: 0.5, minInterval: 30, rate: 0.95 + Math.random() * 0.15 });
      this.refreshLoadout();
      this.completeTutorialIf("upgrade");
      this.afterProgression();
      this.commit();
    }
    return res;
  }

  equipItem(uid: string): boolean {
    this.userGesture();
    const p = this.profile;
    const item = p.equipment.inventory.find((i) => i.uid === uid);
    if (!item) return false;
    p.equipment.equipped[item.slot] = uid;
    this.sfx("equip", { volume: 0.7 });
    this.refreshLoadout();
    this.completeTutorialIf("gear");
    this.afterProgression();
    this.commit();
    return true;
  }

  unequipSlot(slot: EquipSlot): void {
    this.userGesture();
    delete this.profile.equipment.equipped[slot];
    this.refreshLoadout();
    this.commit();
  }

  upgradeItem(uid: string): boolean {
    if (upgradeItemOnce(this.profile, uid) === null) return false;
    this.objectiveEvent("upgrades", 1);
    this.sfx("upgrade", { volume: 0.5, minInterval: 30 });
    this.refreshLoadout();
    this.commit();
    return true;
  }

  /** Forge three of a rarity into one of the next rarity, in the chosen item's slot. */
  fuseItem(uid: string): boolean {
    this.userGesture();
    const p = this.profile;
    const out = fuseItems(p, uid, this.rng, Math.max(1, p.progress.bestStage));
    if (!out) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    const rare = out.rarity === "epic" || out.rarity === "legendary";
    this.sfx("equip", { volume: 0.6, rate: 0.8 });
    this.sfx(rare ? "quest" : "upgrade", { volume: 0.5 });
    this.renderer?.flash(rare ? 0xe9c97a : 0xd9cdb2, rare ? 0.3 : 0.15);
    this.toast(`Forged: ${itemName(out)} · ${out.rarity}${out.effect ? ` ✦ ${GEAR_EFFECTS[out.effect].name}` : ""}`, rare ? "gold" : "level");
    this.uiStore.update((u) => ({ ...u, selectedItem: out.uid }));
    this.afterProgression();
    this.commit();
    return true;
  }

  salvageItem(uid: string): void {
    this.userGesture();
    const p = this.profile;
    const idx = p.equipment.inventory.findIndex((i) => i.uid === uid);
    if (idx < 0) return;
    const item = p.equipment.inventory[idx] as EquipmentItem;
    for (const slot of Object.keys(p.equipment.equipped) as EquipSlot[]) if (p.equipment.equipped[slot] === uid) delete p.equipment.equipped[slot];
    p.equipment.inventory.splice(idx, 1);
    p.player.gold += salvageValue(item);
    this.sfx("gold", { volume: 0.5 });
    this.uiStore.update((u) => ({ ...u, selectedItem: null }));
    this.refreshLoadout();
    this.commit();
  }

  deploySummon(instanceId: string, deployed: boolean): boolean {
    this.userGesture();
    const slots = computeModifiers(this.profile).deploySlots;
    const ok = setDeployed(this.profile, instanceId, deployed, slots);
    if (!ok) {
      this.sfx("error", { volume: 0.3 });
      this.toast(`All ${slots} deployment slots are in use`, "warn");
      return false;
    }
    this.sfx(deployed ? "summon_claim" : "ui_tap", { volume: deployed ? 0.7 : 0.5 });
    this.refreshLoadout();
    if (deployed) this.completeTutorialIf("deploy");
    this.afterProgression();
    this.commit();
    return true;
  }

  /** Deploy best: field the strongest line-up for the slots there are, and say what changed. */
  deployBest(): number {
    this.userGesture();
    const p = this.profile;
    const best = bestLineup(p);
    if (!best.bring.length && best.lineup.length === currentLineup(p).length) {
      this.toast("Your army is already the strongest you can field", "info");
      return 0;
    }
    applyLineup(p, best.lineup);
    this.sfx("summon_claim", { volume: 0.6 });
    this.refreshLoadout();
    this.completeTutorialIf("deploy");
    this.afterProgression();
    this.commit();
    // One short line: the gain, and who came in (two names at most, then a count).
    const names = (xs: { defId: string }[]) => (xs.length <= 2 ? xs.map((x) => summonDef(x.defId).name).join(" and ") : `${summonDef(xs[0]!.defId).name} and ${xs.length - 1} more`);
    const gain = best.now > 0 ? best.strength / best.now - 1 : 0;
    this.toast(`${best.now > 0 ? `Army +${Math.max(0, Math.round(gain * 100))}%: ` : ""}${names(best.bring)} ${best.bench.length ? "swapped in" : "fielded"}`, "gold");
    return gain;
  }

  /**
   * Monarch update (data/monarch.ts, progression/monarch.ts). Contract: these signatures are frozen.
   * startReckoning is the simulation's to wire (until then it refuses); crowning and awakening are
   * plain purchases.
   */
  startReckoning(sovereign: SovereignId, tier: ReckoningTier): boolean {
    this.userGesture();
    this.refreshKeys();
    const p = this.profile;
    const can = canStartReckoning(p, sovereign, tier);
    const world = this.world;
    // From farming, or from a Reckoning's own result card (Again, Next tier): a player's tap either way.
    const fromResult = world?.mode === "reckoning" && (world.phase === "victory" || world.phase === "defeat");
    if (!can.ok || !world || (!fromResult && (!world.farming || world.player.dead)) || this.pending) {
      this.sfx("error", { volume: 0.4 });
      this.toast(!can.ok ? can.reason : world && !world.farming && !world.player.dead ? "Finish this fight first" : "Your warrior is regrouping", "warn");
      return false;
    }
    // A first clear pays its reward; a cleared tier pays the repeat reward and spends a key on the win.
    const def = RECKONING_TIER_DEFS[tier];
    const first = tier > p.modes.reckoning[sovereign].cleared;
    this.nextReckoning = { sovereign, tier, crowns: first ? def.firstClearCrowns : def.repeatCrowns };
    if (!fromResult) this.challengeFrom = world.stage;
    this.closeModal();
    this.commit();
    this.startRun(RECKONING_STAGE[sovereign], "reckoning");
    this.sfx("boss_intro", { volume: 0.8, rate: 0.85 });
    this.renderer?.flash(0x1a0d0b, 0.45);
    return true;
  }

  /** Set by startReckoning for the run it starts. */
  private nextReckoning: ReckoningSpec | null = null;

  /** The fight's time as its `reckoning_end` said it (cleared as each run starts). */
  private reckoningEndSeconds: number | null = null;

  /** A Reckoning ended: Crowns, best time and the next tier on a win; nothing lost on a loss. Never retried. */
  private onReckoningEnd(won: boolean): void {
    if (this.run.resolved) return;
    const world = this.world;
    const r = world?.reckoning;
    if (!world || !r) return;
    this.run.resolved = true;
    const p = this.profile;
    const rec = p.modes.reckoning[r.sovereign];
    const seconds = this.reckoningEndSeconds ?? world.reckoningSeconds;
    const before = rec.best[r.tier - 1] ?? 0;
    let keySpent = false;
    let unlocked: ReckoningTier | null = null;
    let newBest = false;
    if (won) {
      const first = r.tier > rec.cleared;
      if (!first) {
        keySpent = true;
        p.modes.keys.reckoning = Math.max(0, p.modes.keys.reckoning - 1);
      }
      p.player.crowns += r.crowns;
      if (first) {
        rec.cleared = r.tier;
        if (r.tier < 3) unlocked = (r.tier + 1) as ReckoningTier;
      }
      newBest = before <= 0 || seconds < before;
      if (newBest) rec.best[r.tier - 1] = seconds;
      this.objectiveEvent("bossWins", 1);
      this.sfx("level_up", { volume: 1, rate: 0.8 });
      this.renderer?.flash(0xe9c97a, 0.4);
    } else this.sfx("quest", { volume: 0.6 });
    const result: ReckoningResult = { sovereign: r.sovereign, tier: r.tier, won, seconds, best: rec.best[r.tier - 1] ?? 0, newBest, crowns: won ? r.crowns : 0, keySpent, unlocked };
    const name = ENEMIES[r.sovereign]?.name ?? "The Sovereign";
    const tierName = RECKONING_TIER_DEFS[r.tier].name;
    const lines: { label: string; value: string; tone?: "gold" | "jade" | "violet" }[] = [
      { label: "Crowns", value: won ? `+${r.crowns}` : "0", tone: "gold" },
      { label: "Time", value: `${seconds.toFixed(1)} s` },
      { label: "Best", value: result.best > 0 ? `${result.best.toFixed(1)} s` : "None" },
    ];
    // The tier alone: the card's three columns are narrow at 320px, and its line below names it whole.
    if (unlocked) lines.push({ label: "Opened", value: `Tier ${ROMAN[unlocked]}`, tone: "violet" });
    this.enqueueModal({ kind: "mode_result", mode: "reckoning", title: won ? `${name} reckoned` : `${name} stands`, subtitle: tierName, lines, success: won, record: won && newBest && before > 0, reckoning: result });
    this.afterProgression();
    this.commit();
  }

  crownShadow(instanceId: string): boolean {
    this.userGesture();
    if (!crownShadowRule(this.profile, instanceId)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    // A short moment of its own (the battlefield's crowned form is the renderer's).
    const inst = this.profile.summons.collection.find((x) => x.instanceId === instanceId);
    const crown = inst?.crown ?? 0;
    if (inst) this.toast(crown === 1 ? `${summonDef(inst.defId).name} is crowned: ${crownAbilityFor(inst.defId as CrownableId).name}` : `${summonDef(inst.defId).name}: crown ${ROMAN[crown] ?? crown}`, "gold", 2);
    this.sfx("summon_claim", { volume: 0.7 });
    this.sfx("level_up", { volume: 0.8, rate: 0.9 });
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return true;
  }

  awakenPath(): boolean {
    this.userGesture();
    if (!awakenPathRule(this.profile)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    const rank = awakeningRank(this.profile);
    const def = awakeningDef(this.profile);
    if (def) this.toast(rank === 1 ? `${def.name}: ${def.ruleName}` : `${def.ruleName}: rank ${ROMAN[rank] ?? rank}`, "gold", 2);
    this.sfx("summon_claim", { volume: 0.7 });
    this.sfx("level_up", { volume: 0.8, rate: 1.05 });
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return true;
  }

  /** One swap: a benched shadow takes a fielded one's place. */
  swapSummon(incomingId: string, outId: string): boolean {
    this.userGesture();
    if (!swapIn(this.profile, incomingId, outId)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.sfx("summon_claim", { volume: 0.7 });
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return true;
  }

  upgradeBond(instanceId: string): boolean {
    const p = this.profile;
    const inst = p.summons.collection.find((s) => s.instanceId === instanceId);
    if (!inst || inst.bond >= BOND_CAP) return false;
    const cost = bondCost(inst.bond);
    if (p.player.essence < cost) return false;
    p.player.essence -= cost;
    inst.bond += 1;
    this.objectiveEvent("shadowUps", 1);
    this.sfx("upgrade", { volume: 0.5, minInterval: 30, rate: 1.1 });
    this.refreshLoadout();
    this.commit();
    return true;
  }

  evolve(instanceId: string): boolean {
    this.userGesture();
    const p = this.profile;
    const inst = p.summons.collection.find((s) => s.instanceId === instanceId);
    if (!inst) return false;
    const check = checkEvolution(inst, p.player.riftCores);
    if (!check.possible || !check.def) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    const cores = summonDef(inst.defId).evolution?.requiredRiftCores ?? 0;
    p.player.riftCores -= cores;
    evolveSummon(inst);
    p.progress.evolutions += 1;
    this.objectiveEvent("shadowUps", 1);
    this.sfx("summon_first", { volume: 0.9, rate: 1.3 });
    this.toast(`${check.def.name} has awakened`, "level");
    this.renderer?.flash(check.def.palette.glow, 0.5);
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return true;
  }

  private revealTechniques(ids: AbilityId[]): void {
    for (const id of ids) {
      this.sfx("quest", { volume: 0.6 });
      this.enqueueModal({ kind: "technique", id });
      this.uiStore.update((u) => ({ ...u, newBadges: { ...u.newBadges, skills: true } }));
    }
    if (ids.length) {
      this.refreshLoadout();
      this.commitSoon();
    }
  }

  /** From a result card: walk the player to their upgrades. */
  spendGoldNow(): void {
    this.userGesture();
    this.coachUpgrade = true;
    this.setPanel("hero");
    // A result card can pause the loop that normally refreshes guidance, so point now.
    const guide = this.contextualGuide("hero");
    if (guide) this.uiStore.update((u) => ({ ...u, guide }));
  }

  /** Swap a slot between its base ability and a learned technique. */
  setArtForm(slot: AbilityId, form: AbilityId): boolean {
    this.userGesture();
    const ok = setSlotForm(this.profile, slot, form);
    if (!ok) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.sfx("equip", { volume: 0.5 });
    this.refreshLoadout();
    this.commit();
    return true;
  }

  /** Spend gold to raise an ability one rank. */
  rankAbility(id: AbilityId): boolean {
    this.userGesture();
    const ok = doRankAbility(this.profile, id);
    if (ok) {
      this.sfx("upgrade", { volume: 0.6, rate: 0.9 });
      this.sfx("level_up", { volume: 0.35, rate: 1.4 });
      this.rankBadgeShown = false;
      this.refreshLoadout();
      this.afterProgression();
      this.commit();
    } else this.sfx("error", { volume: 0.3 });
    return ok;
  }

  unlockSkill(id: string): boolean {
    this.userGesture();
    const ok = doUnlockSkill(this.profile, id);
    if (ok) {
      this.sfx("level_up", { volume: 0.6, rate: 1.2 });
      this.refreshLoadout();
      this.afterProgression();
      this.commit();
    } else this.sfx("error", { volume: 0.3 });
    return ok;
  }

  chooseWeaponPath(path: WeaponPath): boolean {
    this.userGesture();
    const p = this.profile;
    if (!computeModifiers(p).weaponPathUnlocked || p.player.weaponPath !== "none") return false;
    if (!WEAPON_PATHS.some((w) => w.id === path)) return false;
    p.player.weaponPath = path;
    this.sfx("ultimate", { volume: 0.8 });
    this.renderer?.flash(WEAPON_PATHS.find((w) => w.id === path)?.colorHex ?? 0xffffff, 0.4);
    this.refreshLoadout();
    this.closeModal();
    this.commit();
    return true;
  }

  takePerk(id: string): void {
    this.userGesture();
    if (doTakePerk(this.profile, id)) {
      this.sfx("level_up", { volume: 0.5, rate: 1.3 });
      this.refreshLoadout();
      this.closeModal();
      this.commit();
      if (this.profile.player.pendingPerkChoices > 0) this.offerPerkChoice();
    }
  }

  claimQuest(): void {
    this.userGesture();
    const reward = doClaimQuest(this.profile);
    if (!reward) return;
    this.sfx("quest", { volume: 0.9 });
    const parts: string[] = [];
    if (reward.gold) parts.push(`+${reward.gold} gold`);
    if (reward.essence) parts.push(`+${reward.essence} essence`);
    if (reward.riftCores) parts.push(`+${reward.riftCores} Rift Core`);
    this.toast(parts.join(", "), "gold");
    this.afterProgression();
    this.commit();
  }

  /** Redeem a gift code. Each code works once per save. */
  async redeemCode(input: string): Promise<{ ok: boolean; message: string }> {
    this.userGesture();
    const check = await verifyCode(input);
    if (!check.ok) {
      this.sfx("error", { volume: 0.4 });
      const message =
        check.reason === "signature" ? "That code is not valid." : check.reason === "format" ? "Codes look like ASC-G500-XXXXXX." : check.reason === "disabled" ? "Friend codes are not enabled on this build yet." : "Unknown code.";
      return { ok: false, message };
    }
    const p = this.profile;
    if (p.progress.redeemedCodes.includes(check.key)) {
      this.sfx("error", { volume: 0.4 });
      return { ok: false, message: "You have already used that code." };
    }
    const r = check.reward;
    p.player.gold += r.gold ?? 0;
    p.player.essence += r.essence ?? 0;
    p.player.riftCores += r.riftCores ?? 0;
    if (r.item) this.addItem(generateItem(this.rng, Math.max(1, p.progress.bestStage), r.item.rarity, r.item.slot));
    if (r.summonId) {
      const outcome = doClaimEssence(p, r.summonId);
      if (outcome.kind === "new") p.summons.firstSummonSeen = true;
      const first = outcome.kind === "new" && p.summons.collection.length === 1;
      this.uiStore.update((u) => ({ ...u, modal: { kind: "summon_reveal", outcome, summonId: r.summonId as string, first, cinematicDone: true }, newBadges: { ...u.newBadges, summons: true } }));
    }
    p.progress.redeemedCodes.push(check.key);
    this.sfx("quest", { volume: 0.9 });
    this.toast(`Gift received: ${describeReward(r)}`, "gold");
    this.refreshLoadout();
    this.afterProgression();
    this.commit();
    return { ok: true, message: `Received ${describeReward(r)}.` };
  }

  starUp(instanceId: string): boolean {
    this.userGesture();
    const p = this.profile;
    const inst = p.summons.collection.find((s) => s.instanceId === instanceId);
    if (!inst || !canStarUp(inst, p.player.riftCores)) {
      this.sfx("error", { volume: 0.3 });
      const c = inst ? starCost(inst) : null;
      if (c) this.toast(`Needs ${c.shards} shards${c.cores ? ` and ${c.cores} Rift Core${c.cores > 1 ? "s" : ""}` : ""}`, "warn");
      return false;
    }
    const bestBefore = speciesStars(p).get(inst.defId) ?? 0;
    p.player.riftCores -= starUp(inst);
    this.objectiveEvent("shadowUps", 1);
    this.sfx("level_up", { volume: 0.8, rate: 1.25 });
    const def = summonDef(inst.defId);
    const gained = Math.max(0, (inst.stars ?? 0) - bestBefore);
    const pct = Math.round(def.owned.pct * CODEX_STAR_STEP * gained * 1000) / 10;
    this.toast(`${def.name} reached ★${inst.stars}${pct > 0 ? ` · Codex +${pct}% ${STAT_LABEL[def.owned.stat]}` : ""}`, "level");
    this.renderer?.flash(0xe9c97a, 0.2);
    this.refreshLoadout();
    this.commit();
    return true;
  }

  /** Turn a shadow's surplus shards into a Rift Core. */
  refineShards(instanceId: string): boolean {
    this.userGesture();
    const p = this.profile;
    const inst = p.summons.collection.find((s) => s.instanceId === instanceId);
    const gained = inst ? doRefineShards(inst) : 0;
    if (!gained) {
      this.sfx("error", { volume: 0.3 });
      this.toast(`Refining needs ${REFINE_SHARDS} spare shards`, "warn");
      return false;
    }
    p.player.riftCores += gained;
    this.sfx("level_up", { volume: 0.5, rate: 1.4 });
    this.toast(`Refined ${REFINE_SHARDS} shards into a Rift Core`, "essence");
    this.commit();
    return true;
  }

  toggleBattleSpeed(): void {
    this.userGesture();
    if (!this.battleSpeedUnlocked) {
      this.toast("Finish the first lessons to unlock 2x speed", "info");
      return;
    }
    this.profile.settings.battleSpeed = this.profile.settings.battleSpeed === 2 ? 1 : 2;
    this.sfx("ui_tap");
    this.commit();
  }

  /** Farm a chosen stage (from the Rift panel). Choosing below the frontier holds there. */
  selectStage(stage: number): void {
    this.userGesture();
    if (this.pending || this.world?.player.dead) {
      this.toast("Your warrior is regrouping", "warn");
      return;
    }
    const p = this.profile;
    const s = clampFarmStage(p, stage);
    p.progress.currentStage = s;
    p.progress.autoPush = s >= frontierStage(p);
    this.commit();
    if (this.world?.farming && !this.world.player.dead) this.world.moveToStage(s);
    else this.startRun(s);
    this.toast(s >= frontierStage(p) ? `Stage ${s}` : `Farming stage ${s}`, "info");
  }

  setPanel(panel: PanelId): void {
    this.userGesture();
    this.sfx("ui_tap", { volume: 0.4 });
    this.uiStore.update((u) => ({ ...u, panel, newBadges: { ...u.newBadges, [panel]: false } }));
    // The Skills tab's dot for an unchosen weapon path is news once: opening Skills reads it (the
    // card there stays until the path is chosen).
    if (panel === "skills" && weaponPathWaiting(this.profile) && tipOpen(this.profile, WEAPON_PATH_DOT, 1)) {
      retireTip(this.profile, WEAPON_PATH_DOT, 1);
      this.commitSoon();
    }
  }

  selectSummon(id: string | null): void {
    this.uiStore.update((u) => ({ ...u, selectedSummon: id }));
  }

  selectItem(uid: string | null): void {
    this.uiStore.update((u) => ({ ...u, selectedItem: uid }));
  }

  openSettings(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "settings" } }));
  }

  /** Where Power comes from, and the best next step. */
  openPower(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "power" } }));
  }

  /**
   * Equip best: wear whatever raises Power, keeping worn special effects and four-piece sets.
   * Says what it did. Returns the Power gained (0 when nothing was stronger).
   */
  equipBest(): number {
    this.userGesture();
    const p = this.profile;
    const plan = equipBestPlan(p);
    if (!plan.changes.length) {
      this.toast(plan.kept.length ? "Your gear is the strongest that keeps your special effects" : "You already wear your strongest gear", "info");
      return 0;
    }
    p.equipment.equipped = plan.equipped;
    this.sfx("equip", { volume: 0.7 });
    this.uiStore.update((u) => ({ ...u, selectedItem: null }));
    this.refreshLoadout();
    this.completeTutorialIf("gear");
    this.afterProgression();
    this.commit();
    const names = plan.changes.map((ch) => itemName(p.equipment.inventory.find((i) => i.uid === ch.to)!));
    this.toast(`Equipped ${names.length === 1 ? names[0] : `${names.length} items`}: +${fmt(plan.gain)} Power`, "gold");
    return plan.gain;
  }

  openAscension(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "ascend" } }));
  }

  /**
   * Ascend: the climb starts over for permanent Aether. Only from farming, never mid-fight or
   * while the warrior is down. Saved at once.
   */
  confirmAscend(): boolean {
    this.userGesture();
    const world = this.world;
    if (!world?.farming || world.player.dead || this.pending) {
      this.toast("Ascend from the campaign, between fights", "warn");
      return false;
    }
    const res = doAscend(this.profile);
    if (!res) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.forecast = null;
    this.forecastStore.set(null);
    this.closeModal();
    this.startRun(1, "campaign");
    this.sfx("summon_first", { volume: 0.9, rate: 0.9 });
    this.renderer?.flash(0xe9c97a, 0.55);
    this.renderer?.levelUpBurst();
    this.toast(`Ascension ${romanAscension(res.count)}: +${fmt(res.gained)} Aether. Your power carries into every climb.`, "level");
    this.refreshLoadout();
    this.commit();
    void this.save.flush();
    return true;
  }

  /** Spend Aether on a node of the Ascension tree. */
  buyAscensionNode(id: TreeNodeId): boolean {
    this.userGesture();
    if (!doBuyNode(this.profile, id)) {
      this.sfx("error", { volume: 0.3 });
      return false;
    }
    this.sfx("upgrade", { volume: 0.7, rate: 0.85 });
    this.renderer?.flash(0xe9c97a, 0.15);
    this.refreshLoadout();
    this.commit();
    return true;
  }

  openObjectives(): void {
    this.userGesture();
    if (refreshObjectives(this.profile)) this.commit();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "objectives" }, newBadges: { ...u.newBadges, rift: false } }));
  }

  openJournal(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "journal" }, newBadges: { ...u.newBadges, rift: false } }));
  }

  openWeaponPath(): void {
    this.userGesture();
    this.uiStore.update((u) => ({ ...u, modal: { kind: "weapon_path" } }));
  }

  updateSettings(patch: Partial<Profile["settings"]>): void {
    const p = this.profile;
    p.settings = { ...p.settings, ...patch };
    this.audio.setVolumes(p.settings.music, p.settings.sfx);
    this.renderer?.setReducedEffects(this.reducedEffects());
    if (patch.visualQuality) this.renderer?.setVisualQuality(patch.visualQuality);
    if (patch.damageNumbers) this.renderer?.setDamageNumbers(patch.damageNumbers);
    this.audio.setReduced(this.reducedEffects());
    this.commit();
  }

  async resetSave(): Promise<void> {
    await this.save.reset();
    const fresh = createDefaultProfile();
    this.profileStore.set({ profile: fresh, v: this.profileStore.get().v + 1 });
    this.tutorialSubstep = 0;
    this.tutorialElapsed = 0;
    this.uiStore.update((u) => ({ ...u, modal: null, panel: "hero", guide: null, tutorialStep: null, selectedItem: null, selectedSummon: null }));
    this.modalQueue = [];
    this.startRun(1);
    await this.save.save(fresh);
  }

  replayTutorial(): void {
    const p = this.profile;
    p.tutorial = { completed: [], finished: false, tipsSeen: p.tutorial.tipsSeen };
    this.tutorialSubstep = 0;
    this.tutorialElapsed = 0;
    this.closeModal();
    this.commit();
    this.toast("Guidance reset", "info");
  }

  closeModal(): void {
    if (this.uiStore.get().modal?.kind === "summon_reveal") this.renderer?.endCinematic();
    this.uiStore.update((u) => ({ ...u, modal: null }));
    this.flushModalQueue();
  }

  /** The offline card only reports: everything was credited (and saved) before it opened. */
  dismissOffline(): void {
    this.userGesture();
    if (this.uiStore.get().modal?.kind === "offline") this.sfx("gold", { volume: 0.7 });
    this.closeModal();
  }

  private enqueueModal(modal: Modal): void {
    const ui = this.uiStore.get();
    if ((ui.modal === null || ui.modal.kind === "boss_intro") && !(this.inFight() && DEFERRED_IN_FIGHT.has(modal.kind))) this.uiStore.set({ ...ui, modal });
    else this.modalQueue.push(modal);
  }

  /** Reduced effects: the game's own setting, or the device asking for less motion. */
  private reducedEffects(): boolean {
    if (this.profile.settings.reducedEffects) return true;
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** A boss, a Tyrant or a mode run still being fought (not farming, not over). */
  private inFight(): boolean {
    const w = this.world;
    return !!w && !w.farming && w.phase !== "victory" && w.phase !== "defeat";
  }

  /** Shows the next queued card. Cards that would interrupt a fight wait for farming. */
  private flushModalQueue(): void {
    // A perk card with no perk left to choose could never be closed: drop it.
    if (this.profile.player.pendingPerkChoices <= 0) this.modalQueue = this.modalQueue.filter((m) => m.kind !== "perk_choice");
    const idx = this.inFight() ? this.modalQueue.findIndex((m) => !DEFERRED_IN_FIGHT.has(m.kind)) : 0;
    if (idx < 0 || idx >= this.modalQueue.length) return;
    const [next] = this.modalQueue.splice(idx, 1);
    if (next) this.uiStore.update((u) => ({ ...u, modal: next }));
  }

  /**
   * One line of news over the battlefield. `weight`: true for chatter (shown only when nothing
   * else wants the spot), 2 for something the player must see now; ordinary news otherwise.
   */
  /**
   * A repeatable tip (progression/tips.ts): said at most once a session, and only while it has
   * shown fewer than TIP_SEEN_LIMIT times. Returns whether it was said.
   */
  private tip(id: string, text: string, tone: Toast["tone"] = "info", weight: boolean | PillPriority = 1): boolean {
    if (this.tipsThisSession.has(id)) return false;
    this.tipsThisSession.add(id);
    if (!this.takeTip(id)) return false;
    this.toast(text, tone, weight);
    return true;
  }

  /** Counts one showing of tip `id` (the HUD's boss counter line, a card's tips); false once it is spent. */
  takeTip(id: string, limit?: number): boolean {
    if (!takeTip(this.profile, id, limit)) return false;
    this.commitSoon();
    return true;
  }

  /** The readiness tips a card shows now (at most `max`), each counted as shown. */
  takeReadinessTips(stage: number, max: number): ReadinessTip[] {
    const tips = openReadinessTips(this.profile, stage, max);
    for (const t of tips) takeTip(this.profile, t.id);
    if (tips.length) this.commitSoon();
    return tips;
  }

  /** Raise a line in the event pill. Returns whether it is on screen now (low-weight news can be dropped). */
  toast(text: string, tone: Toast["tone"] = "info", weight: boolean | PillPriority = 1): boolean {
    const now = performance.now();
    let priority: PillPriority = weight === true ? 0 : weight === false ? 1 : weight;
    // An answer to the player's own press is never made to wait.
    if (now - this.lastGestureAt < 30) priority = 2;
    if (!this.pill.push(text, tone, priority, now, this.pillContext())) return false;
    this.syncPill();
    return true;
  }

  private pillContext(): PillContext {
    this.pillCtx.fighting = this.inFight();
    // The Fury's running total, or a signature skill's key beat (under a second or two), owns the
    // top of the battlefield: news waits, chatter is dropped.
    this.pillCtx.blocked = (this.renderer?.furyTotalShowing ?? false) || (this.renderer?.signatureMoment ?? false);
    return this.pillCtx;
  }

  private syncPill(): void {
    const cur = this.pill.current;
    this.uiStore.update((u) => ({ ...u, toasts: cur ? [{ id: cur.id, text: cur.text, tone: cur.tone, low: cur.priority === 0, count: cur.count }] : [] }));
  }

  /** UI-side reward cues (count-ups, card reveals). Throttled so a fast count never turns into noise. */
  rewardCue(kind: "tick" | "card" | "rare"): void {
    if (kind === "tick") this.sfx("gold", { volume: 0.18, minInterval: 70, rate: 1.1 + Math.random() * 0.15 });
    else if (kind === "card") this.sfx("equip", { volume: 0.3, rate: 1.1 });
    else this.sfx("quest", { volume: 0.4 });
  }

  private sfx(name: Parameters<AudioManager["play"]>[0], opts?: Parameters<AudioManager["play"]>[1]): void {
    this.audio.play(name, opts);
  }

  // ---------------------------------------------------------------------
  // Tutorial director
  // ---------------------------------------------------------------------

  /** Set after a campaign defeat: guide the player to spend gold on Health until they do. */
  private coachUpgrade = false;
  private dodgeSlowUntil = 0;

  /**
   * The tutorial director. Steps complete whenever the player performs the action, in any order.
   * Each tick it shows the first step that is ready (a waiting BIND always wins), otherwise a
   * contextual hint: a claimable reward, or after a defeat, where to spend gold.
   */
  private updateTutorial(snap: WorldSnapshot): void {
    const p = this.profile;
    const ui = this.uiStore.get();
    const world = this.world;
    if (!world) return;
    this.enemyWindupNearPlayer = false;
    for (const e of world.enemies()) {
      if (e.state === "windup" && e.pendingTargetId === world.player.id) this.enemyWindupNearPlayer = true;
    }
    // The dodge lesson slows the fight so the player can read the wind-up and react.
    world.tutorialSlow = performance.now() < this.dodgeSlowUntil;
    const setGuide = (guide: UiState["guide"], stepId: TutorialStepId | null) => {
      if ((guide?.target ?? null) !== (ui.guide?.target ?? null) || (guide?.label ?? null) !== (ui.guide?.label ?? null) || ui.tutorialStep !== stepId) {
        this.uiStore.update((u) => ({ ...u, guide, tutorialStep: stepId }));
      }
    };
    if (ui.modal !== null) {
      // Only the boss lesson points into a card (at FIGHT); everything else waits for it to close.
      const bossStep = TUTORIAL_STEPS.find((st) => st.id === "boss");
      if (ui.modal.kind === "boss_ready" && bossStep && !p.tutorial.finished && !p.tutorial.completed.includes("boss")) setGuide(this.guideFor(bossStep, 1), "boss");
      else if (ui.guide) setGuide(null, ui.tutorialStep);
      return;
    }
    const ctx = { profile: p, snapshot: snap, elapsed: this.tutorialElapsed, panel: ui.panel, enemyWindupNearPlayer: this.enemyWindupNearPlayer };
    if (!p.tutorial.finished) {
      const remaining = TUTORIAL_STEPS.filter((st) => !p.tutorial.completed.includes(st.id));
      if (remaining.length === 0) {
        this.finishTutorial();
        setGuide(null, null);
        this.commit();
        return;
      }
      const current = remaining.find((st) => st.id === ui.tutorialStep);
      const summon = remaining.find((st) => st.id === "summon" && st.ready(ctx));
      // Keep the active step on screen briefly even if its trigger passes (a wind-up ends, say).
      const holdActive = current && (current.ready(ctx) || this.tutorialElapsed < (current.id === "dodge" ? 2.5 : 0.5));
      const step = summon ?? (holdActive ? current : remaining.find((st) => st.ready(ctx)));
      if (step) {
        if (step.id !== ui.tutorialStep) {
          this.tutorialElapsed = 0;
          this.tutorialSubstep = 0;
          if (step.id === "dodge") this.dodgeSlowUntil = performance.now() + 2500;
        }
        if (step.autoComplete && step.autoComplete(ctx)) {
          this.completeTutorialIf(step.id);
          return;
        }
        const sub = step.targets[this.tutorialSubstep];
        if (sub?.panel && ui.panel === sub.panel && this.tutorialSubstep < step.targets.length - 1) this.tutorialSubstep += 1;
        else if (sub?.panel && ui.panel !== sub.panel && this.tutorialSubstep > 0) this.tutorialSubstep = 0;
        if (step.id === "boss") this.tutorialSubstep = 0;
        setGuide(this.guideFor(step, this.tutorialSubstep), step.id);
        return;
      }
    }
    // Contextual hints wait while a card is open or a boss fight is on: one thing at a time.
    if (ui.modal !== null || !world.farming) {
      setGuide(null, null);
      return;
    }
    setGuide(this.contextualGuide(ui.panel), null);
  }

  /** Hints outside the scripted steps: rewards to collect, and gold to spend after a loss. */
  private contextualGuide(panel: string): UiState["guide"] {
    const p = this.profile;
    const q = currentQuest(p);
    // The hand teaches claiming once; after the first lessons the gold "Claim" pill speaks for itself.
    if (q && isQuestComplete(p, q) && !p.tutorial.finished) return { target: "quest-claim", label: "Claim reward", gesture: "tap" };
    if (this.coachUpgrade) {
      const stat = canUpgradeStat(p, "maxHp").ok ? "maxHp" : canUpgradeStat(p, "attack").ok ? "attack" : null;
      if (!stat) return null;
      if (panel !== "hero") return { target: "tab-hero", label: "Spend your gold", gesture: "tap" };
      return { target: `upgrade-${stat}`, label: stat === "maxHp" ? "Hold to raise Health" : "Hold to raise Attack", gesture: "hold" };
    }
    return null;
  }

  private guideFor(step: TutorialStep, sub: number): UiState["guide"] {
    const t = step.targets[Math.min(sub, step.targets.length - 1)];
    if (!t) return null;
    return { target: t.target, label: t.label, gesture: t.gesture };
  }

  /** Marks a lesson learned the moment the player does the thing, whether or not it was being taught. */
  private completeTutorialIf(id: TutorialStepId): void {
    const p = this.profile;
    if (p.tutorial.finished || p.tutorial.completed.includes(id)) return;
    p.tutorial.completed.push(id);
    if (id === "dodge") this.dodgeSlowUntil = 0;
    this.tutorialSubstep = 0;
    this.tutorialElapsed = 0;
    this.sfx("quest", { volume: 0.5, rate: 1.2 });
    this.uiStore.update((u) => ({ ...u, tutorialStep: null, guide: null }));
    if (TUTORIAL_STEPS.every((s) => p.tutorial.completed.includes(s.id))) this.finishTutorial();
    this.commit();
  }

  /** The lessons are over: the warrior fights on their own from here, abilities included. */
  private finishTutorial(): void {
    const p = this.profile;
    if (p.tutorial.finished) return;
    p.tutorial.finished = true;
    if (!p.player.autoCast) {
      p.player.autoCast = true;
      this.refreshLoadout();
    }
    this.toast("You know the way. AUTO is on: tap it to take the abilities yourself.", "level");
  }
}

export function itemName(item: EquipmentItem): string {
  return item.templateId
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export type { SummonInstance };

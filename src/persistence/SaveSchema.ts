import { createDefaultProfile, PROFILE_VERSION, type Profile } from "@/game/progression/profile";
import { SUMMONS } from "@/game/data/summons";
import { EQUIP_SLOTS, type AbilityId, type StatKey } from "@/game/data/ids";
import { ABILITIES, TECHNIQUES } from "@/game/data/abilities";
import { LIMIT_BREAK_MAX, LIMIT_BREAK_STEP, TREE } from "@/game/progression/ascension";
import { STAT_UPGRADE_CAP } from "@/game/progression/stats";
import { PLAYER_LEVEL_CAP, SUMMON_LEVEL_CAP } from "@/game/progression/xp";

/** The largest currency value a save keeps (far beyond anything reachable, well short of Infinity). */
const BIG_MAX = 1e300;
import { ABILITY_RANK_MAX } from "@/game/progression/abilityRanks";
import { EQUIPMENT_TEMPLATES, STAT_LABEL } from "@/game/data/equipment";
import { SKILLS } from "@/game/data/skills";
import { GEAR_EFFECTS, type GearEffectId } from "@/game/data/gearEffects";
import { APEX_MAX, APEX_SKILLS, noApex, type ApexRanks } from "@/game/data/apex";
import { AWAKENABLE_PATHS, AWAKENING_MAX, CROWN_MAX, DAMAGE_NUMBER_MODES, RECKONING_DAILY_KEYS, emptyAwakeningState, emptyReckoningState, isCrownable, type AwakeningState, type DamageNumbersMode, type ReckoningState } from "@/game/data/monarch";
import { SOVEREIGN_IDS } from "@/game/data/sovereigns";
import { SIGNATURE_IDS, SIGNATURE_RANK_MAX, SIGNATURE_SLOTS, SIGNATURES, SYNERGIES, emptySignatureState, type EvolutionId, type SignatureId, type SignatureState, type SynergyId, type VisualQuality } from "@/game/data/signatures";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Validates and repairs a loaded profile. Unknown or corrupt fields fall back to defaults field by field,
 * so a single bad value never wipes the player's progress.
 */
export function sanitizeProfile(raw: unknown): { profile: Profile; repaired: boolean } {
  const def = createDefaultProfile();
  let repaired = false;
  if (!isObj(raw)) return { profile: def, repaired: true };
  const fix = <T>(v: unknown, guard: (x: unknown) => x is T, fallback: T): T => {
    if (guard(v)) return v;
    repaired = true;
    return fallback;
  };
  const num = (v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => Math.min(max, Math.max(min, Math.floor(fix(v, isNum, fallback))));
  const numF = (v: unknown, fallback: number, min = 0, max = 1) => Math.min(max, Math.max(min, fix(v, isNum, fallback)));
  /**
   * Currencies of the deep game: gold and Aether grow exponentially and pass 2^53 within a few
   * days of play. They are kept as plain doubles (exact enough for prices of the same size), so
   * they must not be clamped to the safe-integer range.
   */
  const big = (v: unknown, fallback: number) => Math.min(BIG_MAX, Math.max(0, Math.floor(fix(v, isNum, fallback))));

  const p = isObj(raw.player) ? raw.player : (repaired = true, {});
  const statLevels = isObj(p.statLevels) ? p.statLevels : {};
  const perks: Record<string, number> = {};
  if (isObj(p.perks)) for (const [k, v] of Object.entries(p.perks)) if (isNum(v) && v > 0) perks[k] = Math.floor(v);

  // Strength folded in by the forge (v13): known stats only, finite and not negative.
  const keptOf = (v: unknown): { kept?: Partial<Record<StatKey, number>> } => {
    if (!isObj(v)) return {};
    const out: Partial<Record<StatKey, number>> = {};
    for (const [k, x] of Object.entries(v)) if (k in STAT_LABEL && isNum(x) && x > 0) out[k as StatKey] = Math.min(1e12, x);
    return Object.keys(out).length ? { kept: out } : {};
  };
  const eq = isObj(raw.equipment) ? raw.equipment : {};
  const inventory: Profile["equipment"]["inventory"] = [];
  if (Array.isArray(eq.inventory)) {
    for (const it of eq.inventory) {
      if (!isObj(it) || !isStr(it.uid) || !isStr(it.templateId) || !EQUIPMENT_TEMPLATES.some((t) => t.id === it.templateId)) {
        repaired = true;
        continue;
      }
      const template = EQUIPMENT_TEMPLATES.find((t) => t.id === it.templateId)!;
      inventory.push({
        uid: it.uid,
        templateId: it.templateId,
        slot: template.slot,
        rarity: (["common", "uncommon", "rare", "epic", "legendary"] as const).includes(it.rarity as never) ? (it.rarity as Profile["equipment"]["inventory"][number]["rarity"]) : "common",
        level: num(it.level, 1, 1, 30),
        mainStat: template.mainStat,
        mainValue: numF(it.mainValue, 1, 0, 1e6),
        ...(isStr(it.effect) && it.effect in GEAR_EFFECTS ? { effect: it.effect as GearEffectId } : {}),
        substats: Array.isArray(it.substats) ? it.substats.filter((s): s is { stat: Profile["equipment"]["inventory"][number]["mainStat"]; value: number } => isObj(s) && isStr(s.stat) && isNum(s.value)).slice(0, 3) : [],
        ...keptOf(it.kept),
      });
    }
  }
  const equipped: Profile["equipment"]["equipped"] = {};
  if (isObj(eq.equipped)) {
    for (const slot of EQUIP_SLOTS) {
      const uid = eq.equipped[slot];
      if (isStr(uid) && inventory.some((i) => i.uid === uid && i.slot === slot)) equipped[slot] = uid;
      else if (uid !== undefined) repaired = true;
    }
  }

  const sm = isObj(raw.summons) ? raw.summons : {};
  const collection: Profile["summons"]["collection"] = [];
  if (Array.isArray(sm.collection)) {
    for (const s of sm.collection) {
      if (!isObj(s) || !isStr(s.instanceId) || !isStr(s.defId) || !SUMMONS[s.defId]) {
        repaired = true;
        continue;
      }
      collection.push({
        instanceId: s.instanceId,
        defId: s.defId,
        level: num(s.level, 1, 1, SUMMON_LEVEL_CAP),
        xp: big(s.xp, 0),
        bond: num(s.bond, 1, 1, 50),
        shards: num(s.shards, 0),
        stars: num(s.stars, 0, 0, 5),
        deployed: s.deployed === true,
        recruitedAt: num(s.recruitedAt, Date.now()),
        ...(isCrownable(s.defId) && isNum(s.crown) && s.crown >= 1 ? { crown: num(s.crown, 0, 0, CROWN_MAX) } : {}),
      });
    }
  }
  const pr = isObj(raw.progress) ? raw.progress : {};
  const quest = isObj(pr.quest) ? pr.quest : {};
  const tut = isObj(raw.tutorial) ? raw.tutorial : {};
  const md = isObj(raw.modes) ? raw.modes : {};
  const mk = isObj(md.keys) ? md.keys : {};
  const st = isObj(raw.settings) ? raw.settings : {};
  const sk = isObj(raw.skills) ? raw.skills : {};
  const command = sm.command === "aggressive" || sm.command === "guard" || sm.command === "follow" ? sm.command : "follow";
  const weaponPath = p.weaponPath === "stormblade" || p.weaponPath === "infernal" || p.weaponPath === "voidfang" ? p.weaponPath : "none";

  const profile: Profile = {
    version: PROFILE_VERSION,
    createdAt: num(raw.createdAt, def.createdAt),
    lastActive: num(raw.lastActive, def.lastActive),
    player: {
      level: num(p.level, 1, 1, PLAYER_LEVEL_CAP),
      xp: big(p.xp, 0),
      gold: big(p.gold, 0),
      essence: big(p.essence, 0),
      riftCores: num(p.riftCores, 0),
      skillPoints: num(p.skillPoints, 0),
      statLevels: {
        attack: num(statLevels.attack, 1, 1, STAT_UPGRADE_CAP.attack + LIMIT_BREAK_STEP * LIMIT_BREAK_MAX),
        maxHp: num(statLevels.maxHp, 1, 1, STAT_UPGRADE_CAP.maxHp + LIMIT_BREAK_STEP * LIMIT_BREAK_MAX),
        attackSpeed: num(statLevels.attackSpeed, 1, 1, 120),
        critChance: num(statLevels.critChance, 1, 1, 150),
        critDamage: num(statLevels.critDamage, 1, 1, 300),
        defense: num(statLevels.defense, 1, 1, STAT_UPGRADE_CAP.defense + LIMIT_BREAK_STEP * LIMIT_BREAK_MAX),
      },
      weaponPath,
      perks,
      pendingPerkChoices: num(p.pendingPerkChoices, 0, 0, 10),
      autoCast: p.autoCast === true,
      rank: num(p.rank, 0, 0, 5),
      abilityRanks: sanitizeAbilityRanks(p.abilityRanks),
      ...sanitizeTechniques(p.techniques, p.artForms),
      apex: sanitizeApex(p.apex),
      signatures: sanitizeSignatures(p.signatures),
      crowns: num(p.crowns, 0),
      awakening: sanitizeAwakening(p.awakening),
    },
    equipment: { equipped, inventory },
    skills: { unlocked: Array.isArray(sk.unlocked) ? sk.unlocked.filter((id): id is string => isStr(id) && SKILLS.some((n) => n.id === id)) : [] },
    summons: {
      collection,
      command,
      wardenSigils: num(sm.wardenSigils, 0, 0, 3),
      firstSummonSeen: sm.firstSummonSeen === true,
      totalClaimed: num(sm.totalClaimed, 0),
      pity: isObj(sm.pity) ? Object.fromEntries(Object.entries(sm.pity).filter(([k, v]) => SUMMONS[k] && isNum(v) && v >= 0).map(([k, v]) => [k, Math.min(20, Math.floor(v as number))])) : {},
      totalAttempts: num(sm.totalAttempts, 0),
    },
    progress: {
      currentStage: num(pr.currentStage, 1, 1, 9999),
      bestStage: num(pr.bestStage, 0, 0, 9999),
      totalKills: num(pr.totalKills, 0),
      bossKills: num(pr.bossKills, 0),
      runs: num(pr.runs, 0),
      journal: Array.isArray(pr.journal) ? pr.journal.filter(isStr) : ["j_rift"],
      achievements: Array.isArray(pr.achievements) ? pr.achievements.filter(isStr) : [],
      quest: { index: num(quest.index, 0, 0, 999), counter: num(quest.counter, 0), complete: quest.complete === true },
      killsByEnemy: isObj(pr.killsByEnemy) ? Object.fromEntries(Object.entries(pr.killsByEnemy).filter(([, v]) => isNum(v)) as [string, number][]) : {},
      abilityCasts: num(pr.abilityCasts, 0),
      evolutions: num(pr.evolutions, 0),
      redeemedCodes: Array.isArray(pr.redeemedCodes) ? pr.redeemedCodes.filter(isStr).slice(0, 500) : [],
      bossGate: num(pr.bossGate, 0, 0, 9999),
      autoPush: pr.autoPush !== false,
      bossWins: num(pr.bossWins, 0),
      bossLosses: num(pr.bossLosses, 0),
    },
    objectives: sanitizeObjectives(raw.objectives),
    ascension: (() => {
      const a = isObj(raw.ascension) ? raw.ascension : {};
      const aether = big(a.aether, 0);
      const nodes = isObj(a.nodes) ? Object.fromEntries(Object.entries(a.nodes).filter(([k, v]) => TREE.some((n) => n.id === k) && isNum(v) && v >= 0).map(([k, v]) => [k, Math.min(TREE.find((n) => n.id === k)!.max, Math.floor(v as number))])) : {};
      return { count: num(a.count, 0, 0, 9999), aether, bestEver: num(a.bestEver, 0, 0, 9999), spent: Math.min(aether, big(a.spent, 0)), nodes };
    })(),
    tyrant: (() => {
      const t = isObj(raw.tyrant) ? raw.tyrant : {};
      return { week: isStr(t.week) ? t.week : "", best: numF(t.best, 0, 0, 1e6), claimed: Math.floor(num(t.claimed, 0, 0, 7)), allTimeBest: numF(t.allTimeBest, 0, 0, 1e6) };
    })(),
    modes: {
      keyDay: isStr(md.keyDay) ? md.keyDay : "",
      keys: { vault: num(mk.vault, 3, 0, 3), rift: num(mk.rift, 3, 0, 3), crypt: num(mk.crypt, 3, 0, 3), hunt: num(mk.hunt, 3, 0, 3), tyrant: num(mk.tyrant, 2, 0, 2), reckoning: num(mk.reckoning, RECKONING_DAILY_KEYS, 0, RECKONING_DAILY_KEYS) },
      endlessBest: num(md.endlessBest, 0),
      vaultBest: big(md.vaultBest, 0),
      reckoning: sanitizeReckoning(md.reckoning),
    },
    tutorial: {
      completed: Array.isArray(tut.completed) ? tut.completed.filter(isStr) : [],
      finished: tut.finished === true,
      tipsSeen: isObj(tut.tipsSeen) ? Object.fromEntries(Object.entries(tut.tipsSeen).filter(([, v]) => isNum(v) && v >= 0).slice(0, 500).map(([k, v]) => [k, Math.min(999, Math.floor(v as number))])) : {},
    },
    settings: {
      music: numF(st.music, def.settings.music),
      sfx: numF(st.sfx, def.settings.sfx),
      reducedEffects: st.reducedEffects === true,
      diagnostics: st.diagnostics === true,
      battleSpeed: st.battleSpeed === 2 ? 2 : 1,
      autoAdvance: st.autoAdvance !== false,
      quickReveals: st.quickReveals === true,
      keepAwake: st.keepAwake !== false,
      visualQuality: (["full", "balanced", "performance"] as const).includes(st.visualQuality as VisualQuality) ? (st.visualQuality as VisualQuality) : def.settings.visualQuality,
      damageNumbers: DAMAGE_NUMBER_MODES.includes(st.damageNumbers as DamageNumbersMode) ? (st.damageNumbers as DamageNumbersMode) : def.settings.damageNumbers,
      autoBind: st.autoBind === true,
      showFps: st.showFps === true,
    },
  };
  // Deployed summons cannot exceed what the save could legitimately hold: the most deployment slots
  // any save can have (fights field only as many as the save's own slots, so a save with fewer slots
  // keeps its choice without fielding more).
  let deployed = 0;
  for (const s of profile.summons.collection) {
    if (s.deployed) {
      deployed += 1;
      if (deployed > MAX_DEPLOY_SLOTS) {
        s.deployed = false;
        repaired = true;
      }
    }
  }
  return { profile, repaired };
}

/**
 * The most deployment slots a save can reach: 2 to start, Third Oath (+1), the Ascension tree's
 * Command (+1), and ranks C and S (+1 each). A test holds this to the rules in progression/stats.ts.
 */
export const MAX_DEPLOY_SLOTS = 6;

/** Path Awakening ranks (v16): a whole number per path, clamped to the maximum. */
function sanitizeAwakening(v: unknown): AwakeningState {
  const out = emptyAwakeningState();
  if (!isObj(v)) return out;
  for (const path of AWAKENABLE_PATHS) if (isNum(v[path])) out[path] = Math.max(0, Math.min(AWAKENING_MAX, Math.floor(v[path] as number)));
  return out;
}

/** Reckonings (v16): per Sovereign, the highest tier cleared and each tier's best time. */
function sanitizeReckoning(v: unknown): ReckoningState {
  const out = emptyReckoningState();
  if (!isObj(v)) return out;
  for (const id of SOVEREIGN_IDS) {
    const r = v[id];
    if (!isObj(r)) continue;
    const cleared = isNum(r.cleared) ? Math.max(0, Math.min(3, Math.floor(r.cleared))) : 0;
    const best = Array.isArray(r.best) ? r.best : [];
    out[id] = {
      cleared: cleared as 0 | 1 | 2 | 3,
      best: [0, 1, 2].map((i) => (isNum(best[i]) && (best[i] as number) > 0 && i < cleared ? Math.min(1e6, best[i] as number) : 0)) as [number, number, number],
    };
  }
  return out;
}

/**
 * Apex ranks (v14): each clamped to its skill's ranks. The doors (attack speed at its ceiling,
 * Double Strike at 10 and so on) are not enforced on load, so a save never loses a rank.
 */
function sanitizeApex(v: unknown): ApexRanks {
  const out = noApex();
  if (!isObj(v)) return out;
  for (const id of APEX_SKILLS) {
    const r = v[id];
    if (isNum(r) && r > 0) out[id] = Math.min(APEX_MAX[id], Math.floor(r));
  }
  return out;
}

/**
 * Signature skills (v15). Unknown ids are dropped, ranks clamped, an evolution kept only if it
 * belongs to its skill, a skill equipped only once and only if found. Discovery rules are not
 * re-checked on load, so a save never loses a skill it found.
 */
export function sanitizeSignatures(v: unknown): SignatureState {
  const out = emptySignatureState();
  if (!isObj(v)) return out;
  const isSig = (x: unknown): x is SignatureId => isStr(x) && (SIGNATURE_IDS as readonly string[]).includes(x);
  const uniq = <T,>(xs: T[]) => xs.filter((x, i) => xs.indexOf(x) === i);
  out.discovered = Array.isArray(v.discovered) ? uniq(v.discovered.filter(isSig)) : [];
  out.revealed = Array.isArray(v.revealed) ? uniq(v.revealed.filter(isSig)).filter((id) => out.discovered.includes(id)) : [];
  const slots = Array.isArray(v.slots) ? v.slots : [];
  for (let i = 0; i < SIGNATURE_SLOTS; i++) {
    const id = slots[i];
    out.slots[i] = isSig(id) && id !== "sovereign_awakening" && out.discovered.includes(id) && !out.slots.includes(id) ? id : null;
  }
  const ranks = isObj(v.ranks) ? v.ranks : {};
  const evos = isObj(v.evolutions) ? v.evolutions : {};
  const mastery = isObj(v.mastery) ? v.mastery : {};
  for (const id of out.discovered) {
    const r = ranks[id];
    out.ranks[id] = isNum(r) ? Math.max(1, Math.min(SIGNATURE_RANK_MAX, Math.floor(r))) : 1;
    const e = evos[id];
    if (isStr(e) && SIGNATURES[id].evolutions.some((x) => x.id === e)) out.evolutions[id] = e as EvolutionId;
    const m = mastery[id];
    if (isObj(m)) out.mastery[id] = { casts: isNum(m.casts) && m.casts > 0 ? Math.floor(m.casts) : 0, kills: isNum(m.kills) && m.kills > 0 ? Math.floor(m.kills) : 0 };
  }
  out.synergies = Array.isArray(v.synergies) ? uniq(v.synergies.filter((x): x is SynergyId => isStr(x) && SYNERGIES.some((s) => s.id === x))) : [];
  const pr = isObj(v.progress) ? v.progress : {};
  const count = (x: unknown) => (isNum(x) && x > 0 ? Math.floor(x) : 0);
  const kills: Record<string, number> = {};
  if (isObj(pr.bossKills)) for (const [k, n] of Object.entries(pr.bossKills)) if (k !== "__proto__" && count(n) > 0) kills[k] = count(n);
  out.progress = { elites: count(pr.elites), bestChain: count(pr.bestChain), fastestBoss: isNum(pr.fastestBoss) && pr.fastestBoss > 0 ? pr.fastestBoss : 0, bossKills: kills };
  return out;
}

function sanitizeAbilityRanks(v: unknown): Partial<Record<AbilityId, number>> {
  const out: Partial<Record<AbilityId, number>> = {};
  if (!isObj(v)) return out;
  for (const id of Object.keys(ABILITIES) as AbilityId[]) {
    const r = v[id];
    if (typeof r === "number" && Number.isFinite(r) && r > 0) out[id] = Math.min(ABILITY_RANK_MAX, Math.floor(r));
  }
  return out;
}

function sanitizeTechniques(t: unknown, f: unknown): { techniques: AbilityId[]; artForms: Partial<Record<AbilityId, AbilityId>> } {
  const techniques = Array.isArray(t) ? Array.from(new Set(t.filter((id): id is AbilityId => isStr(id) && TECHNIQUES.includes(id as AbilityId)))) : [];
  const artForms: Partial<Record<AbilityId, AbilityId>> = {};
  if (isObj(f)) {
    for (const [slot, form] of Object.entries(f)) {
      if (!isStr(form)) continue;
      const def = ABILITIES[form as AbilityId];
      // A form is kept only if it is a learned technique for exactly that slot.
      if (def && def.slot === slot && techniques.includes(form as AbilityId)) artForms[slot as AbilityId] = form as AbilityId;
    }
  }
  return { techniques, artForms };
}

function sanitizeObjectives(v: unknown): Profile["objectives"] {
  const o = isObj(v) ? v : {};
  const list = (x: unknown) =>
    Array.isArray(x)
      ? x
          .filter(isObj)
          .filter((e) => isStr(e.id))
          .slice(0, 6)
          .map((e) => ({ id: e.id as string, progress: isNum(e.progress) && e.progress >= 0 ? Math.floor(e.progress) : 0, claimed: e.claimed === true }))
      : [];
  return { day: isStr(o.day) ? o.day : "", week: isStr(o.week) ? o.week : "", daily: list(o.daily), weekly: list(o.weekly), dailyBonusDay: isStr(o.dailyBonusDay) ? o.dailyBonusDay : "" };
}

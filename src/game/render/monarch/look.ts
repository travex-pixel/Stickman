import type { VisualQuality } from "../../data/signatures";
import type { AwakenablePath, CrownableId, CrownAbilityId, ReckoningTier } from "../../data/monarch";
import type { SovereignId } from "../../data/sovereigns";

/**
 * How the Monarch update is coloured and how much of it each visual quality draws.
 *
 * The army's language is slate and gold. Everything the Monarch Army does for the warrior is drawn
 * in it, with the shadow's own colour as the accent, and never in a threat's crimson (that colour is
 * kept for what hurts him). A crowned shadow burns brighter gold than the rest of the army.
 *
 * The awakened paths each have one colour that every blow of the warrior takes: Stormblade a
 * cyan-white lightning, Infernal a gold-orange sunfire, Voidfang a violet over black.
 */

/** The crown's gold (a crowned shadow, the Legion Strike, the Reckoning's title). */
export const CROWN_GOLD = 0xffd77a;
/** Its pale light (cores, the crown of light's rim). */
export const CROWN_LIGHT = 0xfff3cf;
/** The army's slate (ink under gold, so a shape reads on a pale floor). */
export const ARMY_SLATE = 0x3a404d;
export const ARMY_INK = 0x1c2029;

/** Each crowned shadow's accent (a Sovereign's own colour as its shadow carries it). */
export const CROWN_ACCENT: Record<CrownableId, number> = {
  mirror_knight: 0xe4e9f4,
  storm_titan: 0x8fc4ff,
  void_queen: 0xb895ff,
  crownless_king: 0xf3d688,
  hollow_warden: 0xf0d48a,
};

/** Each crowned ability's accent (its shadow's). */
export const ABILITY_ACCENT: Record<CrownAbilityId, number> = {
  hall_of_blades: CROWN_ACCENT.mirror_knight,
  eye_of_the_storm: CROWN_ACCENT.storm_titan,
  black_coronation: CROWN_ACCENT.void_queen,
  kings_return: CROWN_GOLD,
  wardens_vigil: CROWN_ACCENT.hollow_warden,
};

export interface PathLook {
  /** The blow's colour (trail, sparks, rings). */
  main: number;
  /** Its hot core. */
  hot: number;
  /** Ink under it (Voidfang's black). */
  ink: number;
  /** Ranks 4 and 5: a second colour on the strongest blows. */
  deep: number;
}

export const PATH_LOOK: Record<AwakenablePath, PathLook> = {
  stormblade: { main: 0x9ee6ff, hot: 0xf2fcff, ink: 0x10202c, deep: 0x5fb8ff },
  infernal: { main: 0xffa63d, hot: 0xffe9a8, ink: 0x2a1408, deep: 0xffcf5a },
  voidfang: { main: 0x9a6bff, hot: 0xe6d8ff, ink: 0x07040e, deep: 0x5a2fc0 },
};

/** The Sovereigns' guards as they break (a stagger): glass, storm or void. */
export const STAGGER_LOOK: Record<SovereignId, { main: number; hot: number; ink: number }> = {
  mirror_knight: { main: 0xdfe6f5, hot: 0xffffff, ink: 0x1b1d24 },
  storm_titan: { main: 0x8fc4ff, hot: 0xeef8ff, ink: 0x0e1a24 },
  void_queen: { main: 0xb08cff, hot: 0xf3e8ff, ink: 0x07040c },
};

export const ROMAN: Record<ReckoningTier, string> = { 1: "I", 2: "II", 3: "III" };

/** The Legion Strike is named over the field this many times in a session; then its shape says it. */
export const LEGION_NAMED = 3;

/** How many of each piece a visual quality draws (the shapes stay; counts and layers shrink). */
export interface MonarchTier {
  /** Shadows the Legion Strike draws as images cutting the target (the rest cut as light only). */
  legionImages: number;
  /** Mirrors standing round the warrior in the Hall of Blades. */
  mirrors: number;
  /** Crown sigils over the foes the Coronation holds. */
  sigils: number;
  /** Foes whose Sunfire stacks are shown (the most stacked first). */
  stackFoes: number;
  /** The storm eye's turning arms. */
  eyeArms: number;
  /** The pale image that leaps out of a mirror with each mirror blow (at most one this often, s). */
  imageEvery: number;
  /** A blow's own accent in the path's colour (at most one this often, s). */
  blowEvery: number;
}

export const MONARCH_TIERS: Record<VisualQuality, MonarchTier> = {
  full: { legionImages: 6, mirrors: 6, sigils: 12, stackFoes: 12, eyeArms: 3, imageEvery: 0.12, blowEvery: 0.06 },
  balanced: { legionImages: 6, mirrors: 5, sigils: 8, stackFoes: 8, eyeArms: 2, imageEvery: 0.18, blowEvery: 0.1 },
  performance: { legionImages: 3, mirrors: 4, sigils: 5, stackFoes: 5, eyeArms: 1, imageEvery: 0.3, blowEvery: 0.18 },
};

/** The Sovereign's name as the title card writes it. */
export const SOVEREIGN_NAME: Record<SovereignId, string> = { mirror_knight: "The Mirror Knight", storm_titan: "The Storm Titan", void_queen: "The Void Queen" };

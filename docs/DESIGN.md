# ASCEND design notes

This document records what ASCEND is, how it is built, and the decisions behind it. It is
kept short on purpose: the code and its tests are the detailed reference.

## The fantasy

Start weak. Discover power. Defeat impossible enemies. Absorb their strength. Build an army.

Every system serves one of four pillars: combat, progression, the shadow army, discovery.

## Reference research: Epic Stickman

Read from epicstickman.wiki.gg (Heros, Summoning, Activities, Shop, Asher pages):

- **Gacha pools with summon levels.** Gear, skills and pets come from pools whose odds improve
  the more you pull. Rarities run Common to Exotic.
- **Owned effects.** Every hero owned grants passives at levels 10/25/50/75/100 whether or not
  it is equipped; items have owned and equipped effects. Collection itself is power.
- **Signature hero skills on a timer** (Asher: a whirlwind every 6 seconds).
- **Gated stat chain** (Attack Speed needs Health level 30 and so on): the first screen offers
  two choices, not six.
- **Activities** (Forest minesweeper, Alchemy tree, Mine, Zodiac) and four dungeons, each feeding a
  specific resource.
- **Weaknesses** the community itself names: heavy pay-to-win, ad-gated summons, real-time timer
  walls on research.

A second pass over the wiki (Heros, Summoning, Activities, Dungeons) sharpened four lessons:
owned effects grow with depth (hero levels 10/25/50/75/100), duplicates always convert into
something (maxed items fuse upward), each dungeon farms one specific thing (Ring, Gold, Relic,
Trait), and build variety comes from choosing which of many skills fill six auto-cast slots.

What ASCEND takes: collection value that deepens with stars (the Oath Codex), gated stat unlocks,
resource-specific modes (Gold Vault, Essence Rift, and the Relic Crypt for one gear slot a day),
the Forge for surplus gear, techniques that swap into ability slots and stay as owned power, and
a readable pale-hero-versus-ink-enemies battlefield.
What ASCEND rejects: pay-to-win, ads, timers that gate progress, and summoning by currency.
Shadows are earned in combat, which ties the collection directly to the fighting.

## Core loop

1. Farm: the campaign fights a stage's three ordinary waves in cycles, on its own, and pushes to
   the next stage in place. Boss stages raise a gate instead of starting their boss; farming loops
   there until the player chooses BOSS CHALLENGE, reads the forecast, and presses FIGHT. A loss
   returns to farming; nothing retries automatically. Offline time is simulated with the same
   rules and stops at gates. Rules: `src/game/progression/campaign.ts`. Basic attacks are
   automatic; abilities, dodge, focus and BIND are the player's decisions; AUTO is on after the
   tutorial. AUTO really casts: its arts and dodges land and hold their cast time, and its
   Ascendant Fury holds him until he returns, exactly as a cast by hand (see "AUTO casts" below).
2. Enemies marked with pale light leave a shadow. BIND shows its success chance before the tap.
3. Spend gold on stats (hold to upgrade), essence on shadow bonds, Rift Cores on evolution.
4. Level ups offer a choice of three perks, always (past the last ordinary stack, repeatable
   perks fill the offer). Clearing stages unlocks modes, ranks and regions.
5. Rank Trials turn levels into breakthroughs (E to S), each raising stats, BIND chance and,
   at C and S, the size of the army.

## Systems inventory

| System | Status | Where |
|---|---|---|
| Fixed-step deterministic combat, events | Working | `src/game/engine/World.ts` |
| Always-on farming loop, boss gates, player-started boss challenges, fall-back and push | Working | `src/game/progression/campaign.ts`, `World.queueStage/moveToStage` |
| Boss readiness: real-simulation forecast (4 fights) and actionable tips | Working | `src/game/progression/readiness.ts` |
| Offline progression sampled from real cycles, gate-safe, credited once | Working | `src/game/progression/offline.ts` |
| Daily and weekly objectives | Working | `src/game/progression/objectives.ts` |
| Gear sets (2 and 4 piece) | Working | `src/game/data/gearSets.ts` |
| Focus targeting (tap an enemy) | Working | `World.setFocus`, `BattleRenderer.pickEnemy` |
| Third region, The Shattered Crown (Bannerman rally, Crownless King, Support role) | Working | `src/game/data/regions.ts`, `src/game/enemies/ai.ts`, `src/game/bosses/hollowWarden.ts` |
| Ascension (prestige for Aether) | Working | `src/game/progression/ascension.ts` |
| Boss Hunts (rematch cleared bosses) | Working | `src/game/data/modes.ts`, `GameController.startHunt` |
| Aether tree (Might, Vigor, Fortune, Insight, Treasury, Oathbinder, Patience, Command) | Working | `src/game/progression/ascension.ts` |
| Army synergies: seven named role pairings that raise the fielded army; advice in the boss sheet | Working | `src/game/data/synergies.ts`, `progression/synergyAdvice.ts` |
| Rift Tyrant: weekly rotating boss, one-minute bar-breaking score, seven weekly tiers | Working | `src/game/progression/tyrant.ts`, `World.tyrantBreak` |
| Rift Memory: remembered gates stay open after an ascension; surges up to 5 stages a cycle | Working | `src/game/progression/campaign.ts` (`isRemembered`, `surgeLeap`) |
| Rift Depths: regions cycle every 30 stages from 31 with a twist each (Frenzied, Bloodbound, Volatile, Swarming, Elite Tide), tinted backdrops, +20% rewards and +1 boss core per depth | Working | `src/game/data/depths.ts`, `World.twist` |
| Six abilities incl. ultimate with time dilation, dodge with i-frames | Working | `src/game/abilities/execute.ts` |
| Enemy archetypes: grunt, brute, ranger, arcanist, shieldbearer, summoner | Working | `src/game/enemies/ai.ts` |
| Elite affixes (Brutal, Armored, Hasted, Vampiric), stage 4+ mini-boss | Working | `src/game/data/elites.ts` |
| Two-phase Warden boss; Drowned Warden with Undertow and Riptide; empowered trial version | Working | `src/game/bosses/hollowWarden.ts` |
| Perfect dodge (manual only), kill chain, finisher slow-mo | Working | `src/game/engine/World.ts` |
| Ability ranks (Arts) I to V | Working | `src/game/progression/abilityRanks.ts` |
| Techniques: earned alternate ability forms, owned attack bonus | Working | `src/game/progression/techniques.ts` |
| Forge (3 of a rarity into the next) and Relic Crypt | Working | `src/game/economy/loot.ts`, `src/game/data/modes.ts` |
| Drowned Lurker (submerging enemy) and Tidestalker shadow | Working | `src/game/enemies/ai.ts`, `src/game/summons/ai.ts` |
| Reward presentation: count-ups, loot cards, tiered summon reveals | Working | `src/components/rewards/` |
| BIND extraction with chance, pity, boss attempts, failure feedback | Working | `src/game/summons/extraction.ts` |
| Shadow roles: reaper, vanguard, ranger, arcanist, sentinel, caller, sovereign | Working | `src/game/summons/ai.ts` |
| Shadow progression: XP, bond, shards, evolution, Codex | Working | `src/game/summons/progression.ts` |
| Stats, gear with build-defining effects, skills, weapon paths, perks | Working | `src/game/progression/` |
| Power by source, the best next step, equip best, the bag's lend | Working | `src/game/progression/power.ts`, `stats.ts` (`computePlayerStats(profile, without)`, `BAG_LEND`) |
| Hunter rank E to S via Rank Trials | Working | `src/game/progression/ranks.ts` |
| Apex: Double Strike, Triple Strike, Prismatic Edge, Stormcrown, bought with skill points past the stage-39 boss | Working | `src/game/data/apex.ts`, `src/game/progression/apex.ts`, `World.playerBasicHit` |
| Modes: campaign, Gold Vault, Essence Rift, Endless Ascent, Rank Trial | Working | `src/game/data/modes.ts` |
| Quests, achievements, journal, bestiary | Working | `src/game/progression/quests.ts` |
| Gift codes (signed, once per save) | Working | `src/game/economy/codes.ts`, `scripts/make-code.mjs` |
| IndexedDB saves: versioned (v14), validated, backed up, migrated, unload-safe | Working | `src/persistence/` |
| Capped offline rewards | Working | `src/persistence/OfflineRewards.ts` |
| Runtime-synthesised audio | Working, untested on devices | `src/game/audio/` |

## Architecture decisions

- **The simulation knows nothing about React or Pixi.** `World` advances in fixed 1/60 s steps
  and emits typed events. The renderer, audio and progression react to events. This keeps combat
  deterministic and lets the balance harness run whole stages headlessly in milliseconds.
- **Progression is derived, never cached.** Player stats, modifiers and the loadout are recomputed
  from the profile (`buildLoadout`), so a save can never hold stale derived numbers.
- **Content is data.** Enemies, shadows, waves, modes, elites, skills, perks, gear effects and
  quests are tables. A new enemy is a data entry plus, at most, a behaviour function.
- **Art is procedural and painted once.** Characters are flat silhouettes animated with transforms
  only; the battlefield is painted into canvases at layout time with watercolour techniques and
  uploaded as textures. Per frame we move sprites, so the cost stays low on mid-range phones.
- **Fonts are self-hosted** (SIL OFL) so builds never depend on a font CDN.
- **Saves never regress.** Every load runs migrations then field-by-field validation; a bad field
  falls back alone. Each write keeps the previous save as a backup. Because browsers do not wait
  for async IndexedDB writes during unload, the latest unwritten profile is also copied
  synchronously to localStorage on pagehide; the next load prefers it only if valid and newer.
- **Sim timers belong to the World.** Delayed effects (telegraphed hits, minion calls, tide pools)
  are scheduled on the World and die with it, so no callback can leak into the next run.
- **Gift codes are signed, not secret.** The verifying secret ships to the client, which means a
  determined player could forge one. ASCEND sells nothing, so the only thing at stake is their
  own fun; the trade-off buys a serverless deployment.

## Economy and pacing

Tuned with `tests/unit/economy.sim.test.ts` (opt-in: `ECON_SIM=1`), which plays the gated loop
headlessly as an engaged player: AUTO on, greedy spending, every shadow bound, rank trials taken,
and each gate challenged once the real forecast wins 2 of 4. It ranks the arts it uses (and the
ultimate) whenever a rank costs at most a quarter of the gold in hand (`RANK_GOLD_SHARE`), as a
sensible player would; before, it never bought ranks.

- Enemy strength has two phases (`stageScale`): x1.27 health and x1.16 attack per stage up to
  stage 18, then x1.17 and x1.10. Early on the player's power arrives in bursts (army, gear,
  skills, codex); later it comes from compounding stats, so the curve eases.
- Stage gold grows x1.10 per stage. Stat costs grow x1.085 per level.
- Attack and Health multiply x1.6 every 25 levels (milestones).
- Gate bosses are x4 health and x1.5 attack over their stage, growing slowly (`bossScale`). The
  stage 1 Warden keeps its plain strength: it is the tutorial's lesson.
- The warrior's strength stops growing with level at 150; levels go on (to 9999), and each one
  past 150 pays a skill point for Apex instead of a perk (see "Apex"). Shadow cap 40. Quest gold is
  a few stage clears per quest.
- Offline: up to 2 hours on a new save, +30 minutes per boss won, to 8 hours; the warrior fights
  40% of it, sampled from real cycles, and never passes a gate.

Measured (two seeds): gates 1 to 30 in about 40 minutes with short waits, then a few minutes to
over an hour of farming per gate through 42 to 48, reached after 3 to 5 hours of engaged play.
Ascension is the answer to the late ceiling: in eight simulated hours the same player stalls at
stage 51 without it and reaches stage 66 ascending whenever stuck for 30 minutes
(`ASCEND_AFTER=30` in the simulator).

### Power, where it comes from

Tapping Power in Hero opens the Power sheet: the best next step on top, then every source of
strength with its share of Power and a line of plain numbers, each leading to where it changes.
`computePlayerStats(profile, without)` can leave any source out (stat levels, warrior level, worn
gear, the bag, gear sets, skills, perks, weapon path, the army's Codex, techniques, rank, Aether,
the Aether tree, Apex); a source's drop is Power with everything less Power without it. Apex
counts as the expected damage of a swing with its echoes, prismatic crits and bolt over one
without (`apexDamageMult`), on the Power number's damage term. Sources multiply
each other, so the drops add up to more than Power; they are scaled down together, in proportion,
so the rows and the bare warrior add up to Power exactly (`powerBreakdown`, tested).

The best next step (`nextStep`) takes free steps first (a perk waiting, a skill point, an Apex
rank, stronger gear in the bag, Aether for Might or Vigor), then a Rank Trial, then the stat level with the most
Power per gold you can afford (`bestStatBuy`); failing those, the waiting boss, the stat to farm
gold for, or Ascension when the next useful level is far off.

### Gear and the bag

- Every kept item lends strength: an item in the bag lends `BAG_LEND` (3%) of its stat line, at
  its level; not its special effect, not its set. The forge folds its three inputs' stat lines
  (and whatever they had folded in) into the item it makes (`kept`), which lends the same share
  wherever it is, worn or not; so forging never lowers what the bag lends, stat by stat (tested
  over 40 seeds). Saves are v13 for it; older items have nothing folded in.
- Why 3%: measured on the simulator's saved profiles (a full bag is 18 items), 10% would add 9 to
  13% Power (the "felt" target) but moves the gate-30 forecast by 34 points, gate 36 by 13 and
  gate 42 by 12. 5% moves gate 30 by 18. 3% adds 3 to 4% Power and keeps every gate within 9
  points:

| Gate | 3 | 6 | 9 | 12 | 18 | 24 | 30 | 33 | 36 | 39 | 42 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before (win %) | 38.2 | 100 | 98.6 | 100 | 99.3 | 95.1 | 26.7 | 91.3 | 69.4 | 3.1 | 0 |
| Bag at 3% | 39.6 | 100 | 98.6 | 100 | 99.3 | 97.9 | 35.4 | 92.7 | 75.3 | 3.1 | 0 |
| Bag at 10% | 40.3 | 100 | 100 | 100 | 97.9 | 97.9 | 60.8 | 100 | 82.6 | 10.8 | 12.5 |

  (24 forecast fights per saved profile; 6 profiles a gate to 24, 12 from 30.) In the economy
  simulator (three sets of 24 seeds, 90 minutes, paired by seed) the 3% bag reaches gates 6 to 24
  within a minute of before, gates 30 to 42 0 to 2 minutes sooner, and the same deepest stage
  (median 44) and level (69 to 72).
- Gear shows what each piece is and gives: the Worn view's six cards (name, main stat, effect and
  set), the Bag view strongest first with an arrow on each piece that would raise Power, and a
  picked item's Power if worn, its stats against the worn one, its effect in a sentence, its set
  and progress, and what it lends. Equip best (`equipBestPlan`) only makes swaps that raise Power
  and never takes off a worn special effect or four-piece set.
- A finding: attack speed and crit rate have value ceilings (3.2 a second, 85%), which the
  simulator's players reach by gate 18. Past them, items whose lines are attack speed or crit rate
  add nothing; the Power change on each item now shows it.

### Stat levels, caps and prices

Each stat's price rises 8.5% with every level of that stat (`statUpgradeCost`), so a stat bought
often costs far more than one bought rarely: Attack at level 118 costs about 140K, Health at
level 52 about 589. The gold "Best" mark names the affordable level with the most Power per gold.

Level caps are 400 for Attack and Health, 250 Defence, 300 Crit damage, 150 Crit rate and 120
Attack speed; Limit Break (Ascension's tree, open from stage 20) adds 40 to Attack, Health and
Defence per level, up to 25 levels. With the simulator's player, Attack is near 73 at gate 30 and
100 at gate 42: no level cap is reached before the first ascension. The two value ceilings come
first (gate 12 to 18) and are final by design; gold then goes to the four open stats. Hero shows
the road: "Lv 118 of 120" within 10 levels of a cap, and at Max what raises it ("Limit Break ›",
which opens Ascension) or why it stops.

### Army synergies

Measured with the simulator's player following the boss sheet's synergy advice, eight seeds per
condition (`SEEDS=1,...,8 MAXMIN=200 STOPGATE=48 WALL=45`, `ASCEND_SYNERGY=0` vs `1`):

| Gate | Median minutes to reach, off | On |
|---|---|---|
| 24 | 31.0 | 30.4 |
| 30 | 43.4 | 42.8 |
| 36 | 58.2 | 55.5 |
| 39 | 67.6 | 60.7 |
| 42 | 93.2 | 87.8 |

Median deepest stage in the window is 44 either way (on: up to 48). A reward for building a good
army that is felt mid-game without reshaping the curve.

### Perks past the last stack

The fourteen ordinary perks hold 55 stacks and every level from 2 gives one pick, so from level 57
the offer was empty: picks banked for ever, the chip kept asking and the sheet opened with no
cards. Three repeatable perks now fill any offer short of three, one per tone: Endless Edge
(+5% attack), Deep Vigor (+5% max health) and Legion's Oath (army +10% damage), with no stack
limit. Choose all spends every banked pick, taking whichever tone it has taken least.

Sized on the simulator's saved profiles, the banked picks spent as Choose all would:

| Gate (levels at reach) | Before (win %, boss health left) | +3% a stack | +5% a stack (chosen) |
| --- | --- | --- | --- |
| 36 (33 to 36) | 75.0, 0.029 | 75.0, 0.029 | 75.0, 0.029 |
| 39 (39 to 42) | 14.2, 0.243 | 14.2, 0.243 | 14.2, 0.243 |
| 42 (45 to 58) | 21.2, 0.219 | 21.9, 0.218 | 23.3, 0.218 |
| 45 (59 to 67) | 8.3, 0.307 | 8.3, 0.293 | 8.3, 0.284 |
| 48 (63 to 101) | 0, 0.428 | 0, 0.373 | 7.3, 0.335 |
| 51 (100 to 122) | 0, 0.420 | 0, 0.314 | 2.8, 0.235 |

The simulator's player runs dry in the late 50s of level, past gate 42, so the gates to 42 hardly
move; deeper, a stuck warrior gains ground. 53 picks at once (a long-stalled save) is about +30%
Power at 5% (+18% at 3%).

In the economy simulator (four hours of one climb, no ascension, three sets of 24 seeds paired by
seed; both sides press Deploy best) every gate to 42 is reached at the same minute as before, and
the deepest stage rises from a median of 50 to 56 to 59 at 5% (every seed deeper, +7 stages on
average; +5 at 3%), with the warrior at the level cap of 150 by the end. That is the point of the
fix (a stalled warrior keeps gaining), and it is where a smaller step would be felt if the late
climb now runs too fast.

### Deploy best

Army strength scores a line-up: each fielded shadow's stats as it fights (level, bond, stars, the
warrior's army bonuses and the line-up's synergies), scored as a shadow's power always has been
(attack × speed × 5 + health × 0.5 + defence × 6), summed. Deploy best tries every line-up of the
collection (792 for twelve shadows in five places) and fields the strongest; Swap in brings a
benched shadow into a full army in one step, the cheapest swap first.

Checked in boss fights on saved profiles (12 a gate, 4 fights each line-up): the army's own
damage per second with Deploy best's line-up against the simulator's old rule (strongest shadows,
then up to two synergy swaps) and three random line-ups:

| Gate | Deploy best | Old rule | Random |
| --- | --- | --- | --- |
| 36 | 360 | 319 | 148 |
| 39 | 346 | 294 | 203 |
| 42 | 536 | 462 | 360 |

The boss forecasts barely depend on the line-up (win rates within noise of each other, 192
fights a gate), since the warrior deals most of the damage. The simulator's player now presses
Deploy best (both sides of the comparison below).

### AUTO casts

Until this change, an ability cast by AUTO was overwritten in the same tick by the movement and
attack logic: impact arts (Arc Slash, Thunder Strike, Soul Burst, Void Nova and the techniques)
never landed, AUTO dodges never dashed, and he kept swinging through his ultimate. The balance had
been tuned on that. With the fix (`World.updatePlayer` stops when AUTO acted):

- Ascendant Fury's cast ends with the ultimate: he is free the moment he returns. (Its 1.6 s cast
  time is world time and outlived the slowed flurry, holding him idle for about a second.) His
  invulnerability ends with it too, after a short `FURY_AFTER_INVULN` (0.3 s) to land the return
  blink; it used to outlive the flurry by about a second.
- He cannot dodge while the Fury runs; every ability disc reads held until he returns.
- Each blink lands a sword cut on its lead, a basic blow at `FURY_CUT_POWER` (0.25), for feel.
- Nothing charges the ultimate while it runs (its cut, its strikes' crits and kills, the army's
  kills): it never pays for the next one. Before this rule AUTO recast it the moment he returned in
  late fights (every 2 s); now the median gap is 4 to 4.8 s in late boss fights (gates 30 to 42)
  and 4 to 7.4 s while farming (stages 29 to 41), against 2.8 to 3.6 s and 2.2 to 2.5 s before the
  AUTO fix.
- Bosses past the stage-1 Warden carry extra health, one rule (`bossHealthLift`): x1.55 at the
  first gate, falling by 0.0155 per stage to none from stage 39. Boss Hunts and the Rift Tyrant
  keep it; Trials do not. The stage-1 Warden keeps its full stage health (it was 70%).
- No ordinary enemy and no art changed.

Share of the warrior's damage in AUTO, from the boss and farming probe on the simulator's saved
profiles (3 per gate, one farming run and one boss fight each; the Fury's cut counts as
ultimate; measured before the shorter invulnerability, which does not change who deals the
damage):

| Gate | Before: basic / arts / ultimate | After: basic / arts / ultimate |
| --- | --- | --- |
| 3 | 68% / 0% / 32% | 31% / 43% / 25% |
| 12 | 57% / 0% / 43% | 35% / 35% / 30% |
| 24 | 40% / 0% / 60% | 28% / 30% / 42% |
| 30 | 29% / 0% / 71% | 21% / 30% / 49% |
| 36 | 34% / 0% / 66% | 19% / 33% / 49% |
| 42 | 20% / 0% / 80% | 14% / 26% / 60% |

Measured against the previous build, both with the simulator's rank-buying player:

- Boss forecasts (24 fights per saved profile, 120 to 288 fights per gate): every gate from 3 to 42
  within 8.7 points of its earlier odds (3: -4.2, 6: 0, 9: +1.4, 12: 0, 18: +7.6, 24: +8.3,
  30: -5.2, 33: +0.7, 36: +8.7, 39: +4.9, 42: 0).
- Rift Tyrant bars broken (4 bosses, 2 twists, 6 saved profiles per gate group): with the lift
  -15% at gate 12, -7.5% at 24, -4% at 30, +0.5% at 36, +6% at 42; without it +21%, +17%, +11%,
  +6%, +6%. The lift is the closer of the two, so the Tyrant keeps it.
- Economy simulator (seeds 101 to 124, 90 minutes, three runs each): gates 6 to 24 reached as
  before; gates 30 to 39 about 1 to 5 minutes sooner, because farming is faster from stage 29 on
  (cycles 2 to 8% shorter; the gates themselves are as hard as before); gate 42 reached by 21 to
  23 seeds (19 to 20 before); deepest stage 42 to 44 as before; level about 67.5 to 69 against
  64 to 66.5.

### Apex

The owner reached level 150 (the old cap) at stage 49 with 47 skill points and nothing to spend
them on: every tree learned, every Art mastered, attack speed and crit rate at their ceilings.
Apex is the fifth view of Skills, and turns those two wasted stats into the doors of the late game.

**When.** It opens once the stage-39 boss has fallen (best stage 40, in this climb or an earlier
one; `APEX_OPEN_STAGE`). From the moment attack speed first reaches its ceiling a quiet locked view
shows what is coming. Until a rank is bought nothing in the fight differs: no random draw, no stat,
no event (a digest of a late farming and boss minute is pinned to the commit before Apex, and the
economy simulator's first 39 gates are identical line for line, eight seeds).

**The four skills** (`src/game/data/apex.ts`; prices in `progression/apex.ts`):

| Skill | Ranks | Door | Each rank |
| --- | --- | --- | --- |
| Double Strike | 10 | Attack speed maxed (at its 3.2 ceiling, or its last level) | +10% chance an ordinary basic blow strikes again 0.08 s later, at 80% of a blow. At 10 every swing strikes twice |
| Triple Strike | 10 | Double Strike 10/10 | +10% chance a Double Strike's echo strikes a third time 0.08 s after it, as lightning |
| Prismatic Edge | 10 | Crit rate maxed (85% ceiling, or its last level) | +3% of the warrior's crits (abilities' too) turn prismatic: ×2.5 damage, the rainbow hits |
| Stormcrown | 1 | The other three at 10/10 | Every 12th blow (ordinary or echo) calls a critical, prismatic bolt (2× a blow) on its target that forks to the 3 foes nearest it (1× each); the warrior's final form |

**Rules of the blows** (`World.basicBlow`, `landEcho`, `stormBolt`):

- Only an ordinary basic blow can echo: never the Ascendant Fury's cut, an ability, or an echo.
- An echo is scheduled on the world (deterministic). If its target fell or left reach it takes the
  nearest foe in reach (`jumped`); with none, or if the warrior fell, the fight ended or the Fury
  began meanwhile, it is lost.
- An echo is a real blow for on-hit effects (weapon path procs, Bloodthirst and Blood Pact
  lifesteal, Hunter's Mark, the Thunderclap count), but it never spends a perfect dodge's crit and
  charges no energy, nor do the crits and procs it sets off, nor the bolt. Kills charge as before,
  whoever lands them. Without that, three blows a swing would triple the ultimate's charge and AUTO
  would cast the Fury back to back; measured, AUTO casts it exactly as often with full Apex.
- Prismatic rolls only on a blow that already crit, the warrior's only, abilities included (the
  Fury's total can go rainbow). Every draw waits on its rank.

**Skill points.** Levels used to stop at 150, where XP was thrown away. Now they go on; a level
past 150 adds no strength and no perk (so nothing but Apex changes), and pays one skill point
(every second level before, as always). The cap is 9999, for the top bar's sake (it holds four
figures at 320 px); Apex is bought out hundreds of levels before. Once nothing is left to buy,
a level past 150 is quiet news and the banked points stop reading as a nag (grey count, no dot,
no readiness tip).

**Prices** (skill points a rank; 245 for all):

| Skill | Ranks 1 to 10 | Total |
| --- | --- | --- |
| Double Strike | 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 | 65 |
| Triple Strike | 3 to 12 | 75 |
| Prismatic Edge | 3 to 12 | 75 |
| Stormcrown | 30 | 30 |

No gold price. **The prices are sized for the stuck warrior**, the player Apex was made for: level
150, every tree learned and every perk picked, 47 points banked, farming stage 49 behind a boss he
cannot beat. His points come one a level, and a level past 150 costs more XP each time (60 L^1.85)
while his XP an hour stays flat, so his points a day fall from about 95 to about 25 within a week.
The first prices (365 in all) took him about eight days to Stormcrown, past the owner's "a few days
max"; these take four. A warrior who is still climbing earns XP faster with each stage and
finishes in about two days. `tests/unit/apexPacing.test.ts` holds the stuck warrior inside five days.

**Pacing, measured** (the economy simulator on the final code, two seeds each). A day is two real
hours of AUTO at 2x (four game hours) and one eight-hour offline credit (the cap, fought at 40%),
the spender buying the next open rank, cheapest first. Both warriors start from the simulator's
player at gate 48 raised to level 150 with every tree, every Art mastered, 149 perk picks, attack
speed and crit at their ceilings and 47 points (`ownerLike`). Times are real minutes into a day's
play; "start" means bought with the night's credit before it.

Stuck at a gate (the sizing case: never challenges a boss, never pushes, holds stage 49; its
gate-51 forecast is 0 of 4. A weaker twin that cannot win even gate 48 earned the same points, since
farming XP at a held stage is set by the waves, not by damage):

| Milestone | Seed 101 | Seed 102 |
| --- | --- | --- |
| Double Strike 1 | at once | at once |
| Double Strike 10 | day 2 start | day 2 start |
| Prismatic Edge 10 | day 3 +49 min | day 3 +38 min |
| Triple Strike 10 | day 3 +108 min | day 3 +98 min |
| Stormcrown | day 4 +68 min | day 4 +68 min |
| Levels gained each day (play + night) | 63+29, 34+19, 25+16, 20+13 | 63+30, 33+21, 25+14, 20+13 |

Still climbing (pushes and challenges bosses when its forecast says 2 of 4; it climbs from 49 to 59
on day 1 and 65 by day 3):

| Milestone | Seed 101 | Seed 102 |
| --- | --- | --- |
| Double Strike 1 | at once | at once |
| Double Strike 10 | day 1 +66 min | day 1 +69 min |
| Prismatic Edge 10 | day 2 start | day 2 start |
| Triple Strike 10 | day 2 start | day 2 +12 min |
| Stormcrown | day 2 +58 min | day 2 +72 min |

Once everything is bought the points keep coming (the climbing warrior banks about 200 by day 4).
They are left grey and quiet: no dot, no readiness tip, and the level-up line is chatter that never
shows during a fight.

**Power.** A late warrior on AUTO deals most of his damage with the arts and the Fury: he swings
about 0.9 times a second against a 3.2 ceiling. Power therefore counts Prismatic Edge (any crit) in
full and the echoes and the bolt only on the basic blows' share of his damage, `BASIC_BLOW_SHARE`
(0.15). Counting them on a lone swing, as at first, showed full Apex as x4.8 Power. Measured on two
owner-like warriors (three boss fights at stage 54 each, AUTO):

| Ranks | Power at first | Power now | Boss damage | Farming damage, stage 49 |
| --- | --- | --- | --- | --- |
| Double 10 | x1.72 | x1.11 | x1.12 to 1.15 | x1.01 to 1.02 |
| + Triple 10 | x2.45 | x1.22 | x1.22 | x1.06 to 1.09 |
| + Prismatic 10 | x3.50 | x1.72 | x1.80 to 1.82 | x1.22 to 1.25 |
| + Stormcrown | x4.81 | x1.91 | x2.04 | x1.21 to 1.24 |

(On a stunned dummy with basic blows only, full Apex is x5.3: the old number described that.)
Farming barely moves because foes already die in a blow or two; kills a minute rise 6 to 9%.

**Boss forecasts, measured** (`APEX_SIM=forecast`; 24 fights a profile; a noise arm on other
seeds):

| Profiles | Boss of stage | No Apex (win, boss left) | Noise arm | Full Apex |
| --- | --- | --- | --- | --- |
| Owner-like, facing gate 51 | 51 | 0%, 0.26 | 0%, 0.26 | 100% (97 s) |
| | 54 | 0%, 0.59 | 0%, 0.59 | 33%, 0.18 |
| | 57 | 0%, 0.76 | 0%, 0.76 | 0%, 0.51 |
| | 60 to 66 | 0%, 0.86 to 0.93 | same | 0%, 0.72 to 0.87 |
| Stalled at gate 60 (10 h climb) | 60 | 0%, 0.31 | 0%, 0.31 | 100% (114 s) |
| | 63 | 0%, 0.55 | 0%, 0.56 | 50%, 0.28 |
| | 66 | 0%, 0.67 | 0%, 0.67 | 0%, 0.32 |
| | 69 to 75 | 0%, 0.85 to 0.95 | same | 0%, 0.70 to 0.90 |

Full Apex roughly doubles boss damage (Prismatic Edge is most of it: on the owner-like profiles
Double and Triple Strike take gate 51 from 0 to 44%, Prismatic Edge to 100%). It moves the stall
by one or two gates; the bosses six to nine stages past it still stop it. The first numbers
(echoes at 60%, 2% at ×2, a 1.5× bolt) raised boss damage about 1.5 times, too little for what
the owner asked; these were kept.

Long climb (five days as above, best stage at the end of each day, two to four seeds; measured
with the first prices, 365 points, so the "with Apex" arms bought their ranks a little later):

| Day | New save, no Apex | Noise arm | With Apex | Owner-like, no Apex | With Apex |
| --- | --- | --- | --- | --- | --- |
| 1 | 56, 59 | 59, 59 | 59 to 65 | 56 to 59 | 56 to 62 |
| 3 | 62, 62 | 65, 65 | 68 | 56 to 59 | 62 to 65 |
| 5 | 65, 65 | 65, 65 | 68 to 71 | 59 to 62 | 65 to 68 |

(The owner-like arm without Apex ran four days for two of its four seeds; its day-5 cell holds
their day 4.) Stages move by gates of three, so one seed's step is the noise: the noise arm, the
same player with one extra random draw, ends day 1 three stages from its twin.

AUTO with full Apex (stalled gate-60 profiles, 120 s of boss and farming each): the Fury every
3.98 s in boss fights with and without (no earlier recast); energy 25.6 against 24.9 a second;
swings 0.9 a second (the Fury and the arts hold him most of the time; the ceiling is 3.2); weapon
and Thunderclap chains 1.19 against 0.79 a second; healing 0.71% of health a second against
0.15%; lowest health 96%. Damage by kind: plain blows 10%, echoes 13%, prismatic hits 51%, the
rest 25%. Nothing degenerate, so nothing was capped. At the attack-speed ceiling against three
dummies (unit test) AUTO casts the Fury 11 times a minute with or without Apex.

### The weeks-long curve

Measured over 60 simulated hours of engaged play (two seeds, `MAXMIN=3600 ASCEND_AFTER=45`), which
is several weeks for most players once offline time is counted:

| Hours | Deepest stage | What the player is doing |
|---|---|---|
| 0 to 3 | 44 | First climb, first Depth (31) |
| 3 to 10 | 44 to 86 | Ascensions every 1.5 to 3 hours, +10 to 20 stages each; Aether tree bought out cheaply |
| 10 to 28 | 86 to 300 | The breakthrough: deep Aether (x1.1 per stage past 60) and the compounding tree push +20 to 30 stages per ascension, a new Depth every ascension or two |
| 28 to 60 | 300 to 450 | The long tail: Might and Vigor near their caps; Limit Break (25 levels) and the Tyrant's weekly tiers carry the power growth |
| 60 to 100 | 450 to 500 | Still moving: about one Rift Depth every 15 to 20 hours |

Past 60 hours (one seed, `MAXMIN=6000`): with Limit Break capped at 10 levels the climb hit a
wall, stage 386 at 68 hours and 395 at 97: Attack and Health were pinned at their 800-level cap.
Raising Limit Break to 25 levels (its cost grows 4x a level, so the last ones are a late-game
sink) turns the wall into steady progress: 449 at 60 hours, 503 at 97, with Attack at 1104 of a
possible 1400 (gold, not the cap, is now the limit). Also uncapping Might and Vigor reached 662
but pulled the mid-game forward by about 100 stages, spending content too fast; not adopted.

What made the difference, found with the simulator:

- Without deep Aether, Aether grows linearly against exponential enemies: every ascension
  reached a little less far and the climb stalled at about stage 98 for the last 15 hours.
- Without Rift Memory each re-climb took three hours of trivial stages and dozens of boss
  presses; with it a re-climb takes 75 to 90 minutes.
- Gold and Aether pass 2^53 around hour 18: saves keep them as plain doubles (up to 1e300), and
  numbers format with suffixes to Dc (1e33), then scientific notation.

### Signature skills

The owner's late game: eight anime-scale skills the warrior casts himself (`data/signatures.ts`
holds the catalogue and every number; the casts live in `src/game/signatures/`, the rules of
finding, ranking and mastering them in `progression/signatures.ts`). They are the idle layer: they
cast whether AUTO is on or off. Without one in a slot (and the crown not found) the World creates
no signature runtime at all: no draw, no event, no stat. That is pinned: five modes at stage 30 for
a late warrior and for one with an army that calls shades, every event, loot drop, snapshot and the
RNG's next draw, match the contract commit (`tests/unit/signatures.test.ts`); and a wider harness
(four warriors, nine modes, three seeds, offline and the boss forecast: 132 digests) matched to the
bit on the final code.

**How a cast runs.** A cast is a timeline in world seconds (so the Fury's slow motion slows it
too): `sig_cast` (where it will land, its windup and length), then each beat at the moment it
happens (`sig_beat`, before the hits it causes), the blows through `World.dealDamage` (the
warrior's attack times the skill's power and rank, crits, Prismatic Edge, defence, guards and
shields; every hit tagged `hit.sig`), statuses on and off (`sig_status`), and `sig_end`
(`interrupted` when the fight ended or the warrior fell). Nothing waits on a renderer. Their blows
charge no energy; their kills charge as any kill. A skill holds the warrior only for its cast time
(Death Parade's vanish and the Sovereign's crown are inside theirs). Bosses are never pulled,
trapped or frozen: Time Fracture only slows a boss's movement, and its wind-ups and telegraphs keep
their time to the step (tested against a twin fight). The boss rule is untouched: nothing here
starts a fight.

**The selection AI** (`signatures/ai.ts`). Nothing begins during the Ascendant Fury, a boss's
entrance, the end of a fight, the warrior's own cast, dodge or stagger, or an empty field; a global
lockout of 1.25 s (raw) separates any two casts and a cinematic skill comes at most once every 6 s.
With the Fury charged and AUTO about to cast it, nothing that would hold the warrior begins (a
Fury AUTO is still keeping for three foes holds nothing back). Setup
skills (Void Collapse, Shadow Storm, Time Fracture) want unmarked foes; exploiters (Abyssal
Devourer, Death Parade) hold up to 2.5 s for a setup about to be ready when nothing is marked;
King's Judgement wants a boss or a crowd and never falls on a lone, nearly dead foe; in a boss
fight the boss-effective skills weigh more. It draws nothing (ties go to the earlier slot) and reads
only the world.

**Patience.** Most skills want two foes or more (King's Judgement three, or a fresh one; the
Sovereign four). A strong warrior farming kills foes one by one as they come, so those skills sat
ready: an owner-like save (level 570, best-ever 84, ascended) farming stages 15 and 40 with 2 to 4
skills equipped waited a median 17 to 25 s with a skill ready (p90 27 to 143 s), and the Sovereign
never cast. Now a skill ready for `SIG_PATIENCE` (4 s) takes any live foe; King's Judgement waits
6 s and then takes a lone foe with 60% health or more (an elite counts triple), never a nearly
dead one; the Sovereign waits 12 s and takes any foe. With a skill in a slot, AUTO also casts a
Fury charged for `SIG_FURY_PATIENCE` (16 s) on any foe instead of keeping it for three. The rhythm
rules above stay. Without a skill in a slot nothing of this runs (the bit-identical check covers
the crown found with nothing equipped). Measured (two seeds of 180 s farming, rank 1):

| Stage | Equipped | Casts a minute, before | Casts a minute, after | Median (p90) ready wait, before / after |
| --- | --- | --- | --- | --- |
| 15 | Void, Devourer | Void 1.6, Devourer 1.2 | Void 3.9, Devourer 2.3 | 18.4 (50) / 2.7 (4.8) s |
| 15 | Void, Devourer, Judgement, Legion + crown | Void 1.9, Devourer 1.2, Judgement 1.1, Legion 0, Sovereign 0 | Void 3.9, Devourer 2.1, Judgement 1.8, Legion 1.9, Sovereign 0.7 | 17.2 (143) / 4.1 (10.8) s |
| 15 | Storm, Fracture, Parade, Judgement | Storm 4.1, Parade 2.1, Fracture 1.1, Judgement 1.4 | Storm 4.8, Parade 3.2, Fracture 2.5, Judgement 1.8 | 8.4 (23) / 3.2 (5.3) s |
| 40 | Void, Devourer | Void 2.5, Devourer 1.2 | Void 3.9, Devourer 2.1 | 16.7 (27) / 3.0 (4.6) s |
| 40 | Void, Devourer, Judgement, Legion + crown | Void 1.9, Devourer 1.1, Legion 0.5, Judgement 0.9, Sovereign 0 | Void 3.9, Devourer 2.1, Legion 2.1, Judgement 1.8, Sovereign 0.7 | 24.9 (99) / 4.3 (10.8) s |
| 40 | Storm, Fracture, Parade, Judgement | Storm 4.0, Parade 2.3, Fracture 1.2, Judgement 0.9 | Storm 4.6, Parade 3.2, Fracture 2.5, Judgement 1.8 | 6.7 (25) / 3.4 (5.9) s |
| 84 | Void, Devourer | Void 3.9, Devourer 2.0 | Void 4.7, Devourer 2.4 | 2.6 (14) / 2.5 (4.8) s |
| 84 | Void, Devourer, Judgement, Legion + crown | Void 3.4, Devourer 2.0, Legion 1.2, Judgement 0.8, Sovereign 0.4 | Void 4.7, Devourer 2.5, Legion 2.3, Judgement 1.6, Sovereign 0.8 | 7.1 (58) / 4.5 (12.6) s |
| 84 | Storm, Fracture, Parade, Judgement | Storm 5.3, Parade 3.3, Fracture 2.4, Judgement 1.8 | Storm 5.6, Parade 3.8, Fracture 2.9, Judgement 2.1 | 3.5 (9.3) / 2.6 (5.7) s |

King's Judgement, the one cinematic that waited, now comes about once its 32 s cooldown allows (1.6
to 2.1 a minute), not more. The Fury's patience was chosen by measurement: at 3 s the farming Fury
came 1.6 to 1.8 times as often as without skills, at 8 s 1.1 to 1.3, at 14 s 1.01 to 1.11, at 16 s
1.00 to 1.11. Boss fights do not change (the boss is always there): stage 84, three seeds of 90 s,
Fury 21.0 a minute without and 19.2 to 19.7 with (x0.92 to 0.94), the same before and after.

**The skills as built** (rank 1; `power` is times the warrior's attack per blow; cooldowns in
seconds; ranks multiply the damage by 1 + 0.12 a rank, x2.08 at 10):

| Skill | Cooldown, hold | What it does | Evolutions (Master: the second step) |
| --- | --- | --- | --- |
| Void Collapse (Rare) | 14 s, 0.2 s | A singularity over the densest group; non-boss, non-armoured foes within 120 drawn in for 0.9 s (they do not act); implodes for 13 on all within 120, its ring 45% of that out to 204; all struck carry a Void Mark (+25% from signature skills, 6 s) | Event Horizon: stronger, 25% wider pull; the drawn are `trapped` 1 s (1.6 s) and the implosion waits 0.35 s for them. Supernova: three blasts leap to the nearest foes (Master: each leaps once more). Consumption: each kill stores a stack (cap 10; Master 16, and each kill takes 0.5 s off its cooldown, up to 4 s): next collapse +7% damage and +3% radius a stack |
| Shadow Storm (Rare) | 10 s, none | Six blades orbit 0.8 s, then launch 0.12 s apart at the densest group within 260 (0.16 s flight), 0.55 each, each leaving a Shadow Mark (+10% from every ally blow, 5 s) | Thousand Blades: twelve blades at 55%, 0.07 s apart. Black Tempest: a ring spreads to 260 over 0.6 s cutting each foe once (Master: twice). Hunter's Instinct: the weakest first, finishing foes left under 15% (Master: a killing blade flies on) |
| Death Parade (Epic) | 18 s, 0.75 s | The warrior vanishes (untargetable, unharmed); four clones 0.12 s apart strike the most wounded first (1.8 each, never the same foe twice while another is unstruck); then he reappears beside the boss or the weakest for a 3.4 finisher; a non-boss foe under 15% is executed | Afterimage: six clones (Master: eight), faster. Executioner: seeks the wounded, +80% below a third (Master +120%, executes under 20%). Phantom King: every strike leaves a Shadow Mark and sets off Hunter's and Blade Parade itself (Master: two blades a strike) |
| Time Fracture (Epic) | 22 s, 0.2 s | A clock over the densest group (a boss if there is one); 0.3 s later everything within 200 stops for 2 s: ordinary foes `frozen` (no move, act or wind-up), a boss `slowed` (45% slower movement). All the damage allies deal them meanwhile is kept and released on resume as a `delayed` impact with a blow of 3 | Stop the World: 3 s (Master 3.6 s), keeping 80%. Fractured Future: each release echoes once at half (Master: twice). Temporal Execution: double release on foes under another skill's status (Master: executes ordinary foes it leaves under 20%) |
| Legion Awakening (Legendary, cinematic) | 28 s, 0.25 s | The field darkens; five soldiers rise where foes fell in the last 6 s (else in a rank by the warrior) and charge (a blow of 4 each on arrival), then fight for 6 s. Their attack is 60% of the fielded army's average, never under 60% of the warrior's, times the rank; they strike with his crits. Temporary shades in all but name: no XP, essence or save, never in the army or its snapshot, not counted by the Caller's Chorus, at most 12 at once | Endless Legion: eight (Master: eleven). Veteran Souls: three, 2.4x health, 1.7x attack, 8 s (Master 10 s). Legion Commander: a Vanguard or Sentinel fielded makes them 1.6x sturdier, a Reaper or Ranger 1.3x sharper, a Caller adds two, a Support lends its banner, an Arcanist makes their charge leave a Shadow Mark (Master: +2 s) |
| Abyssal Devourer (Legendary, cinematic) | 26 s, 0.25 s | A portal at the field's edge on the warrior's side (0.45 s), then the head sweeps to the far edge in 1.25 s along `devourerCurve(from, centre, to)`, biting every foe it passes (reach 44) for 6, at most twice a foe, +40% on the marked or trapped; each kill lets it coil 0.1 s longer at the exit (cap 0.4 s) | World Eater: reach 62 and the whole depth of the field (Master: three bites a foe). Soul Feeder: each kill charges the next bite +50% (cap 3; Master 5), carried to the next cast. Ancient Devourer: it turns and dives from above onto the boss or the thickest knot (5 within 80; Master: twice) |
| King's Judgement (Legendary, cinematic) | 32 s, 0.35 s | Hush, a hand (0.25 s), a sigil (0.55 s), a meteor falling 0.6 s (from 0.95 s), the impact at 1.55 s: 9 within 150, double on a boss. It follows the boss through the windup. Holds rather than fall on fewer than three foes with little health between them | Fallen Star: three stars of 2 follow 0.22 s apart (Master: five). Absolute Judgement: seeks the boss, x3.2 on it in a 70% circle (Master: a second judgement at half, 0.9 s later). World Breaker: 45% wider, and a second shockwave of 1.2 out to twice the radius 0.4 s later (Master: it traps foes 0.6 s) |
| Sovereign Awakening (Mythic, cinematic, the crown) | 75 s, 0.8 s | The army kneels (held 0.6 s), a crown forms (unharmed through the hold), then a 10 s aura (+0.5 s a rank; Master 12 s): other signature cooldowns run 60% faster, summons strike 25% harder, combinations' own effects 30% stronger, and an ultimate cast in it is crowned. Needs another skill equipped and a boss or four foes | (No evolutions: it grows by rank and mastery) |

**Combinations** (`signatures/synergies.ts`; each sends `sig_synergy` before its hits, at most once
per lockout, `first` on the save's first sight; depth one: their own blows set off nothing):

| Combination | Needs | What happens in the fight |
| --- | --- | --- |
| Gravity Feast | Void Collapse + Abyssal Devourer | With a singularity under 3 s old (or two foes trapped or Void Marked) the pass's curve bends through it; as the head crosses it the dragon bites every trapped or Void Marked foe within 150 at once (x1.6, outside the bite count) |
| Hunter's Parade | Death Parade + a marked foe | Clones go to the marked first (Void, Shadow or the Hunter's Mark) and cut them 35% harder |
| Blade Parade | Shadow Storm + Death Parade | Every clone strike looses a blade (two crowned) at the foe nearest it (0.4 at the Storm's rank), leaving a Shadow Mark |
| Legion Meteor | Legion Awakening + King's Judgement | Soldiers standing when the meteor lands hurl themselves in one after another, each an impact of 1.5 within 60; they are spent |
| Frozen Singularity | Time Fracture + Void Collapse | On resume the frozen are drawn together at once and a Void Collapse implosion at 60% fires there (Void Marks included), its cooldown notwithstanding |
| Crowned Ultimate | Sovereign Awakening | An ultimate in the aura is crowned: the Ascendant Fury throws nine strikes, King's Judgement falls 25% wider with one more star, Abyssal Devourer dives once more |

**Statuses** (on `Combatant.statuses`, announced on and off): `void_mark`, `shadow_mark`, `trapped`
(held, no action), `frozen` (no movement, action or wind-up; it does not age), `slowed` (a boss's
movement only). The Hunter's Mark (`mark`) counts as marked. `vanished` holds the warrior out of
reach in Death Parade.

**Finding them** (`checkDiscoveries`; best-ever stage counts across ascensions; the save's new
counters, elites, best chain, fastest boss win and kills of each boss, start at zero on the update;
elites fought offline count):

| Skill | Rule (numbers retuned by measurement) |
| --- | --- |
| Void Collapse | The stage-20 boss falls |
| Shadow Storm | A 40-kill chain (30 came at stage 10 on a new save) |
| Death Parade | 300 elites defeated (100 came at stage 20) |
| Time Fracture (hidden) | A gate challenge or Boss Hunt won within 20 s of the boss's entrance ending (a Rank Trial is not a boss fight: its Warden fell in 7 s at stage 4); a boss felled during its entrance counts |
| Legion Awakening | 12 species sworn: every species there is |
| Abyssal Devourer | The stage-60 boss falls |
| King's Judgement (hidden) | The Crownless King defeated 10 times, gates and hunts alike |
| Sovereign Awakening | The stage-90 boss falls with three skills at Master |

**Slots, ranks, mastery.** Three slots; a fourth once five skills are found (or the best stage
reaches 100). Equip and evolutions change freely while farming, never inside a boss or mode fight;
ranks can be bought any time. The crown is always on once found. Ranks 2 to 10 cost skill points,
each about twice the last (Rare 3, 6, 12, 25, 50, 100, 200, 350, 550 = 1,296; Epic 1,497; Legendary
1,713; Mythic 2,007; all eight 12,732): the first three of a new skill are cheap, and the whole is
sized to the owner's flood of points (below), about three weeks of them. Mastery is one number a
skill, its uses (casts plus the foes it killed), against thresholds sized per skill from its
measured uses a minute (Adept within an evening, Master in about two days of play, Grandmaster in
about a week); Adept opens the evolution choice, Master awakens its second step, Grandmaster is the
gilded look and a title:

| Skill | Adept | Master | Grandmaster |
| --- | --- | --- | --- |
| Void Collapse | 160 | 4,700 | 16,000 |
| Shadow Storm | 80 | 3,700 | 13,000 |
| Death Parade | 130 | 3,400 | 12,000 |
| Time Fracture | 80 | 1,600 | 5,600 |
| Legion Awakening | 150 | 3,000 | 10,500 |
| Abyssal Devourer | 200 | 4,000 | 14,000 |
| King's Judgement | 150 | 1,600 | 5,600 |
| Sovereign Awakening | 40 | 340 | 1,200 |

Offline credits mastery at half the sampled rate, at most two hours of live play's worth, and never
casts or reveals anything; tier-ups earned offline are listed in its summary
(`OfflineSummary.signatures`).

**Reveals.** Found skills wait in line and are revealed one at a time, once the screen has been
calm for three seconds (no card up or waiting, no press): only while farming, never over another
card, never during a boss or mode fight, never from offline. `signatureRevealed` marks one seen and
closes its card; the next follows after another calm moment.

**Power** counts the equipped skills by their measured share of boss damage (`SIG_BOSS_SHARE`),
times their rank, evolution and mastery, the crown on top (`SIG_CROWN_SHARE`, 0.02 a rank-1 crown:
measured on full late loadouts the crown adds 0 to 9%, about 4%; at 0.15 Power read full late
loadouts 1.22 to 1.33 times their measured boss damage, now 0.88 to 1.06). Measured on the
owner-like save at stages 102 and 126, six seeds of 120 s: four skills rank 10, evolved, Master,
and the crown, x2.00 / x1.76 to 1.83 boss damage against Power x2.12 / x1.78; three of them and
the crown x1.71 to 1.90 against x1.66 to 1.79; three at rank 1 x1.18 to 1.21 against x1.20;
Void Collapse alone at rank 1 x1.07 to 1.08 against x1.08. (An earlier check that read a 3-skill
loadout as four, the fourth slot staying shut without five skills found, gave 1.17 to 1.30.) They have no row of their own in the
Power sheet (its sources are the menus'); until one is added they are spread over the others.

**Balance, measured** (the economy simulator's warriors: its player from a new save at gates 21
and 60, and at the end of a 1,000-minute climb, level 561, every Art at V, all Apex ranks,
stuck at gate 72: the closest the simulator gets to the owner's late fights). Boss damage is the
damage dealt to the gate's boss over the fight proper with its health raised so the fight runs its
full time, AUTO on, three seeds of 90 s (singles) or four of 120 s (full loadouts):

| Equipped | New player, gate 21 | New player, gate 60 | Level 561, gate 72 |
| --- | --- | --- | --- |
| Void Collapse, rank 1 | x1.21 | x1.11 | x1.07 to 1.08 |
| Shadow Storm, rank 1 | x1.16 | x1.15 | x1.13 |
| Death Parade, rank 1 | x1.18 | x1.11 | x1.00 |
| Time Fracture, rank 1 | x1.09 | x1.16 | x1.12 |
| Legion Awakening, rank 1 | x1.23 | x1.04 | x1.05 |
| Abyssal Devourer, rank 1 | x1.18 | x1.09 | x1.05 |
| King's Judgement, rank 1 | x1.14 | x1.09 | x1.07 |
| Void, Parade, Devourer, Judgement + crown, rank 1 | x1.92 | x1.46 | x1.29 |
| The same, rank 10, evolved, Master | (x3.9) | x2.47 | x2.07 |
| Fracture, Legion, Storm, Parade + crown, rank 10, evolved, Master | (x3.5) | (x2.1) | x2.03 |

Void Collapse first implode for 9 and added 12% for a new player and 4 to 5% for the late
warrior (stages 102 and 126 of the owner-like save); at 13 it adds 21% at gate 21, 11% at gate 60,
7 to 8% late, and no gate is skipped (gate 21: passes 21, fails 24 with 23% left against 35%
without; gate 60: fails 60 with 19% left against 31%; from 24 at level 40: last won 36 either
way). A skill alone at rank 1 adds 9 to 23% to a new player's boss damage where it is found, and 0 to
16% to a late warrior's: his arts are at rank V and the Fury every four seconds carries most of his
damage; Death Parade's hold costs about what its blows add for him until it is ranked. A full late
loadout doubles a late warrior's boss damage (x2.03 to x2.07; the target was x1.8 to 2.3). The
bracketed cells are loadouts no new player can have there.

**Gates gained.** The boss forecast's own fights (four seeds a gate, two wins to pass) on the same
warriors, with and without:

| Warrior | Equipped | Without | With | Gained |
| --- | --- | --- | --- | --- |
| New player at gate 21 (two seeds) | Void Collapse 1 | passes 21, fails 24 (35% left) | passes 21, fails 24 (27% left) | 0 |
| New player at gate 39 (two seeds) | Void, Legion, Parade 1 | fails 39 (28 to 35% left) | fails 39 (11 to 29% left) | 0 |
| New player at gate 60 (two seeds) | Abyssal Devourer 1 | fails 60 (28 to 31%) | fails 60 (23 to 26%) | 0 |
| New player at gate 60 (two seeds) | Void, Legion, Parade, Devourer 1 | fails 60 | passes 60, fails 63 | 1 |
| Level 561, stuck at 72 | four + crown, rank 1 | fails 69 (5% left) and 72 | passes 69, fails 72 (35% left) | 1 |
| Level 561, stuck at 72 | four + crown, rank 10, evolved, Master | fails 69 and 72 | passes 69 and 72, fails 75 (34% left) | 2 |

Over a whole climb the simulator's player who equips what it finds (as a player tapping Equip on
each reveal would) reaches the gates sooner but stalls at the same wall: seed 101, gate 60 at 124
minutes (175 without), 66 at 179 (241), 69 at 217 (416), 72 at 542 (784), then stuck at 72 like
its twin; seed 102, 60 at 163 (156), 69 at 300 (250), 72 at 562 (never in 1,000 minutes). At any
moment it is at most one or two gates ahead.

**The Fury and AUTO's rhythm** (four seeds of 120 s; level 561 and gate 60, full late loadouts):

| | Boss fights | Farming (stage 71 / 59) |
| --- | --- | --- |
| Fury casts a minute, without / with | 15.0 / 13.6 (x0.91), 15.0 / 14.0 (x0.93); gate 60: 14.75 / 13.25 (x0.90) | 10.75 / 8.88 (x0.83), 10.75 / 9.13 (x0.85); gate 60: 9.38 / 8.00 (x0.85) |
| Signature casts a minute | Void 5.0, Parade 3.75, Devourer 2.1, Judgement 2.0, Sovereign 1.0; Storm 6.4, Fracture 3.25, Legion 2.5 | Parade 2.9, Void 2.75, Devourer 1.4, Judgement 0.9, Sovereign 0.5; Storm 4.75, Fracture 2.1, Legion 1.5 |
| Gap between casts | at least 1.25 s (the lockout), median 2.65 to 3.8 s | at least 1.25 s, median 3.5 to 4.5 s |
| Two casts beginning at once | never | never |
| Casts while another is still running | (cinematics excepted, by design) | 21 to 66% |

In boss fights the Fury comes 7 to 10% less often, the price of the holds (with every hold set to
zero, measured, it came exactly as often: 15.0 a minute); no hold begins while AUTO is about to cast
a charged Fury. In farming it comes 15 to 17% less often although kills a minute are the same (63
to 65): the warrior's own blows and arts find fewer foes standing, so his energy income falls 15%
(1,104 to 938 a minute), and AUTO keeps a charged Fury for three foes at once, which a field the
skills keep thin offers less often (charged and waiting 33% of the time without, 39% with). That
was measured again later on the owner-like save (stages 38 and 70, four seeds of 6 minutes): 5.57 and
6.16 Furies a minute without, x0.85 to 0.95 with 3 or 4 skills, charged 69 to 76% of the time
either way. Since the Fury's patience (see Patience) it is x1.00 to 1.11, charged 64 to 68% of the
time; boss fights are unchanged. Their
blows charge nothing and their kills charge as any kill, as asked; nothing degenerate was found, so
nothing was capped. The simulation's step costs 10.7 µs without signature skills and 20.1 µs with
four (Endless Legion's eleven soldiers included) on this machine, headless.

**Pacing, measured** (the simulator's player with a `SigSim` on top: it finds skills by the rules,
taps Equip on each reveal into the first empty slot, takes the first open evolution, and spends
skill points on Apex first, then on the cheapest signature rank of what it has equipped).

*The owner* (two seeds): the simulator's warrior at the end of its 1,000-minute climb (level 561,
every Art at V, all Apex ranks, 202 to 213 points banked), raised to level 570 with a best-ever
stage of 84, then ascended (Aether spent as the simulator does) and climbing again from stage 1. A
day is four hours of AUTO (two real hours at 2x) then an eight-hour offline credit; times are minutes
of play since the update.

| | Seed 101 | Seed 102 |
| --- | --- | --- |
| Found on the first load (revealed one at a time) | Void Collapse, Legion Awakening, Abyssal Devourer | the same |
| Shadow Storm (40-kill chain) | 2 min (stage 15) | 5 min (stage 40) |
| Time Fracture (gate 87 won in 6.6 s) | 13 min | 13 min |
| Fourth slot (five found) | 13 min | 13 min |
| Death Parade (300 elites) | 31 min | 35 min |
| Sovereign Awakening (stage 90 and three Masters) | day 3, 530 min | day 3, 581 min |
| King's Judgement (the Crownless King ten times) | not in 7 days (6 kills: gates only, no Boss Hunts) | not in 7 days (8) |
| Adept (Void, Storm, Devourer, Legion) | 37, 29, 48, 56 min | 31, 27, 52, 63 min |
| Master | Devourer 359 (day 2), Void 434 (day 2), Storm 530 (day 3), Legion 886 min (day 4) | 355, 466, 581, 795 min |
| Grandmaster | Devourer 1136, Void 1169 min (day 5); Sovereign 1646 (day 7) | Devourer 1059 (day 5); Void at 15,954 of 16,000 uses on day 7 |
| Ranks | Void, Legion, Devourer to 5 at once (banked points), Storm 5 at 16 min; Void 10 on day 5, Storm 10 on day 7 | the same at once; Void 10 day 5, Storm day 6, Legion day 7 |
| Points spent in the week (of 12,732 for everything) | 5,735 | 6,455 |
| Best stage at the end of each day | 113, 116, 116, 116, 119, 119, 119 | 116, 119, 119, 119, 122, 122, 122 |

His points come from levels past 150: about 2,700 the first day (the re-climb pays enormous XP:
level 570 to 2,900), about 1,000 the second, falling to about 400 a day by the seventh. Mastery
offline adds 250 to 1,900 uses a skill a night. Without signature skills (seed 101) the same week
ended at 119 too (113 the first day); the forecast on his own day-3 and day-7 profiles, with his
skills as equipped and with the slots emptied, says one gate (114 and 117 pass with them, fail
without); his boss damage as equipped is x1.78 (day 3) and x1.80 (day 7), the Fury x0.94.

*A new player* (1,000 minutes of play from a new save, no offline; seed 101 on the final code, seed
102 before the last price change, which only touches ranks):

| | Seed 101 | Seed 102 |
| --- | --- | --- |
| Void Collapse (stage-20 boss) | 27 min (stage 21) | 26 min (21) |
| Legion Awakening (all 12 species) | 27 min (21) | 46 min (33) |
| Shadow Storm (40-kill chain) | 46 min (36) | 16 min (12: an early burst) |
| Death Parade (300 elites) | 57 min (41) | 59 min (40) |
| King's Judgement / Abyssal Devourer | 218 min (60) / 218 (61) | 238 (60) / 239 (61) |
| Fourth slot | 218 min | 238 min |
| Time Fracture | not found: its fastest gate win was 38 s (it never hunts) | not found (37.8 s) |
| Sovereign Awakening | not reached (the climb stalls at 69 to 72) | not reached |
| Adept, 25 to 60 min after equipping | Void 51, Legion 59, Storm 61, Parade 244 (equipped at 218) | Storm 28, Void 47, Legion 79, Parade 261 |
| Master | 608 to 731 min | 616 to 733 min |
| Rank 5 | 603 to 988 min (points are scarce before level 150) | (cheaper prices: 203 to 323 min) |

**What the renderer and the menus can rely on beyond the contract** (added, nothing renamed):
`death.sig` (the skill whose blow or soldier killed it; on a Legion soldier's own end, that it was
one); `SignatureLoadout.known`; `OfflineSummary.signatures`; the statuses above on `StatusKind`;
`World.sig` (the runtime: `casts`, each with its live `head` for the Devourer), `World.sigStrike`,
`World.bossEngagedAt`, `World.furyStrikeCount` (nine when crowned: `fury_step` indices run to 9);
`signatures/geometry.ts` (`devourerCurve(pass.from, sig_cast.center, pass.to)` is the dragon's path,
`orbitPoint` the Storm's orbit). Beats sent under another skill's cast: Death Parade's `blade` (Blade
Parade), King's Judgement's `charge` (Legion Meteor: from the soldier to the impact), Time Fracture's
`pull` and `implode` (Frozen Singularity), Abyssal Devourer's `impact` (each dive's landing).
`targetIds` of `rise` and `charge` (Legion) are the soldiers, of `kneel` the army; the crowned Fury's
`sig_synergy` has `castId` 0. The progression module adds `checkDiscoveries`, `discoveryMet`,
`markRevealed`, `equipSignature`, `unequipSignature`, `firstEmptySlot`, `buySignatureRank`,
`addMastery`, `masteryUses`, `masteryTierFor`, `chooseEvolution`, `recordSynergy` and
`signatureDamageMult`; `combatPower` takes the signature multiplier as a third argument.

## Rift Sovereigns

From stage 61 (the third Rift Depth) the last gate of each region is no longer its Warden but its
Sovereign: the Mirror Knight at 66 (the Ashen Verge), the Storm Titan at 75 (the Drowned Hollow),
the Void Queen at 90 (the Shattered Crown), and again at every depth (96, 105, 120, 126, ...). The
contract is `data/sovereigns.ts` (ids, mechanics, counters, `sovereignForStage`); `bossForStage`
uses it for the campaign and Boss Hunts, Rank Trials keep the Warden. The fights live in
`bosses/sovereigns.ts`; their shadows in `summons/sovereignShadows.ts`. They take the depth's twist,
the gate scaling and the forecast like any gate. Offline progress never fights them.

**The frame.** Each fights with a Warden's frame (`hollowWarden.ts`): it walks to its target, picks
a pattern when its timer runs out, two phases (the second at half health, with the stagger and the
knock-back every boss has), and three mechanics of its own. Each mechanic sends `boss_mechanic`
events: `warn` (its `duration` is the time until the strike), `strike` (before the hits it causes),
`end` (`countered` when its answer was played). Every part of one that hurts stands in the world as a
hostile telegraph first, so AUTO's dodge (`impendingThreat`, half the time at the last moment) and
the dash's `escapeFrom` see it. A mechanic cut short (phase 2's stagger, or the Sovereign's fall)
ends where it stands, nothing more of it lands. Rods, courtiers and images are enemies with a
`sovPart` mark: no gold, xp, loot or essence, not in the Bestiary, not counted as kills.

**The Mirror Knight** (base 1850 health, attack 20, fast; swing and charge).
- *Mirror Guard* (every third choice, at most every 8 s): warn 0.4 s, then the mirror stands 1.8 s.
  Blows on it land at 25%; 30% of each flashes back at the striker (one flash per striker per
  0.35 s, never more than 4% of its health, never the killing flash from above 30%). AUTO keeps the
  Fury and the signature skills hold while it stands. A manual dash through the Knight shatters it:
  the Knight staggers 1.2 s and is exposed 3 s (blows +30%; the `end` says `countered`). A dash into the Knight at the wall stops
  at the wall instead of turning back.
- *Mirror Echo* (every third choice, once the warrior has cast an art): warn 0.9 s, a lane through
  the warrior's depth from the Knight to the field's edge (width by the art copied, 24 to 44), then
  the art copied at 110% to 160% to every ally in it.
- *Mirror Split* (phase 2, at most every 14 s, with no images standing): warn 0.6 s, two glass images
  (2% of its health each but never more than 8 of the warrior's blows, 45% of its attack, its speed) that walk and strike; the true Knight trades
  places with one of them (or not) by the boss's own draw. Only the Knight bleeds; the images last
  8 s or until shattered.

**The Storm Titan** (base 2320 health, attack 22, slow; swing, slam and charge).
- *Storm Rods* (every third choice, none standing, at most every 9 s): two rods (three in phase 2),
  one beside the warrior's target and the rest spread across the field, each 2.5% of its health but
  never more than 10 of the warrior's expected blows; each charges 3 s inside a marked circle of 72,
  then strikes every ally in it (150%) and storms the Titan up with a shield of 6% of its health,
  never more than 10 of his blows, topped up and never stacked (10 s). A rod struck down first calls
  nothing and its circle goes with it. The warrior's AUTO and the army go for a rod within 130 of them; a tap sends
  the warrior to any rod, and the Aggressive command sends the army to any.
- *Chain Storm* (every third choice, at most every 5 s): warn 1.0 s on a spot of 42 under the
  tightest knot of allies; at the strike the ally on the spot is struck (130%) and the bolt leaps to
  the nearest ally within 90, up to five leaps, x0.7 each. Leave the mark, spread out.
- *Storm Tide* (phase 2, every third choice, at most every 6 s): warn 1.2 s on a lane 72 wide through
  the warrior across the whole field; the wave strikes (140%) and throws everything in it.

**The Void Queen** (base 2550 health, attack 22; sweep and volley).
- *Void Well* (at 66% and at 33% of her health): warn 0.8 s, then 3 s in which every ally is pulled
  to the middle of the field at 62 a second (the warrior walks at 160); its marked core of 52 strikes
  everyone in it every half second (50%). The warrior's own feet carry him out of the core.
- *Kneeling Court* (every fourth choice, none kneeling, at most every 12 s): warn 0.7 s, two
  courtiers (three in phase 2) kneeling behind her, away from the warrior, each 3.5% of her health
  but never more than 16 of the warrior's expected blows;
  each spares her 25% of every blow (at least 40% lands) while it kneels. AUTO and the army go for
  them as for the rods (within 130; a tap or Aggressive for the far ones).
- *Eclipse* (phase 2, every third choice, at most every 8 s): the field darkens for 2.5 s (`warn`'s
  duration); 1.2 s before the end her strike's mark (radius 70) shows on the warrior's ground, and
  a second `warn` (index 1) carries it as `to`; the strike (200%) lands on whoever is in it.

**Balance, measured.** A Sovereign gate asks what its Warden's gate at the same stage asks. The
probe (`scratchpad/sov/engine/probe.test.ts`, run once with the Sovereigns and once with
`ASCEND_SOVEREIGNS=0`, which puts every gate back to its Warden) fights the forecast's own fight
(AUTO, 150 s) for two profile families, each with `d` levels added to (or taken from) attack,
health, defence and crit damage: the owner-like save (level 570, ascended, Apex, five 40-level
shadows; it climbs to stage 81 as it is) and the economy simulator's gate-42 save. Eight seeds per
point, ten points a gate. `d50` is where half the fights are won (lower is easier):

| Gate | Boss | Owner d50 (Warden / Sovereign) | Owner wins over the window | Simulator d50 | Simulator wins |
| --- | --- | --- | --- | --- | --- |
| 66 | Mirror Knight | -82.5 / -82.5 | 56/80 / 56/80 | 176 / 176 | 40/80 / 40/80 |
| 75 | Storm Titan | -43.3 / -42.5 | 42/80 / 40/80 | 276 / 276 | 40/80 / 40/80 |
| 90 | Void Queen | 36.7 / 41.0 | 57/80 / 51/80 | 400 / 400 | 16/80 / 16/80 |
| 96 | Mirror Knight | 71.2 / 67.0 | 50/80 / 57/80 | 442 / 442 | 56/88 / 56/88 |

Every difference is within one step of the grid (5 levels for the owner, 8 to 12 for the
simulator); the fights flip from lost to won across one step for nearly every seed. Both families
lose these gates on the clock, not by falling: at the boundary the bosses' blows (Wardens' and
Sovereigns' alike) barely dent a late warrior, so a gate is a race against the forecast's 150 s.

**Answering them, measured.** The same probe with a manual player beside AUTO (world time, so a
perfect dodge's slow motion costs nothing): a dash for every marked mechanic about to land, a dash
through a standing mirror, a tap on each rod or courtier and on the true Knight during a split, the
Aggressive command while parts stand. Eight seeds, at a winning point near each boundary; damage
taken is the sum over the fight, in the warrior's health:

| Gate (profile, d) | AUTO: time / damage taken | Manual: time / damage taken |
| --- | --- | --- |
| Knight 66 (owner, -70) | 53.5 s / 521% | 47.3 s / 31% (37 mirrors shattered) |
| Knight 96 (owner, 85) | 62.1 s / 538% | 57.3 s / 46% |
| Knight 66 (simulator, 190) | 93.4 s / 729% | 80.8 s / 45% |
| Knight 96 (simulator, 460) | 70.4 s / 522% | 60.9 s / 19% |
| Titan 75 (owner, -30) | 53.1 s / 111% | 54.6 s / 57% |
| Titan 75 (simulator, 290) | 70.4 s / 60% | 70.1 s / 25% |
| Queen 90 (owner, 50) | 95.0 s / 197% | 103.8 s / 131% |
| Queen 90 (simulator, 410) | 91.9 s / 52% | 90.8 s / 18% |

The Knight is where manual play shows most: 8 to 13% faster and a tenth of the wounds (AUTO wins
by eating the mirror's flashes). Against the Titan and the Queen manual play halves or thirds the
wounds and is no faster (AUTO already strikes down the near rods and courtiers; a dash spent on a
mark is a moment not striking). For reference the same manual player against the Wardens at the
same points takes 55% to 93% of AUTO's wounds and is no faster.

**Their shadows** (`summons/sovereignShadows.ts`; `sovereign` role, legendary, two actives on their
own cooldowns, a passive, and an ultimate that fires with the warrior's Ascendant Fury, at most every
15 s, or every 40 s on its own clock with AUTO off). They send the same `boss_mechanic` events with
the shadow's id (an ally), and `summon_ability` as every shadow does. Their clocks run whatever the
shadow is doing (striking, casting, staggered), so each active comes round at its cooldown.

*A Sovereign's might and endurance.* A late warrior out-hits any shadow by millions to one, and his
foes fell any shadow with a blow. So a bound Sovereign's kit (both actives, its passive, its
ultimate, the bodies it raises) is reckoned in the warrior's expected blow (his attack with his crit
chance and crit damage; `SOVEREIGN_MIGHT` = 1 blow to one point of power) when that is more than
its own attack; its plain blows stay its own. On the field it stands with at least 30% of his
health and his defence (`sovereignEndurance`, `SOVEREIGN_ENDURANCE`). Deploy best and the Army
strength count it as it fights (the same stats, its attack at his blow), so a Sovereign bound today
is fielded over a long-raised Crownless King.
- The Mirror Knight: *Mirror Guard* (10 s; a mirror before the warrior for 3 s: his wounds land at
  60% and 60% of each flashes back, at most 1.5 of the Knight's blows a flash), *Mirror Echo* (6 s;
  the warrior's last art down a lane of foes, 30 blows, plus half his last signature blow of the
  last 6 s); passive *Silvered Oath* (25% of every blow on the warrior flashes back, at most 0.75 of
  its blows); ultimate *Mirror Split* (two images at half its might and health fight for 6 s).
  Codex +15% crit damage. Its way: burst on one lane, and the lightest wounds.
- The Storm Titan: *Storm Rods* (11 s; three rods on the thickest knots, 8 blows each after 1.2 s;
  foes beside a rod count as marked for the signature skills' choices), *Chain Storm* (7 s; up to
  seven foes, 7 blows, x0.85 a leap); passive *Thunderous* (each of its blows strikes its target and
  every foe within 70 for 1.5 blows); ultimate *Storm Tide* (12 blows down the most crowded lane;
  throws all but a boss). Codex +12% health. Its way: storm over crowds.
- The Void Queen: *Void Well* (12 s; for 2.5 s foes within 150 are drawn in, never a boss or a fixed
  part; its core of 50 strikes 2 blows each half second; a singularity for Gravity Feast, which then
  devours the foes in it even without Void Collapse), *Kneeling Court* (15 s; two shadow courtiers
  at her full might for 7 s); passive *Dark Majesty* (foes within 150 of her take 15% more from the
  warrior and the whole army); ultimate *Eclipse* (8 blows to every foe on the field). Codex +10%
  attack. Its way: the whole army's blows made heavier.

Measured (`scratchpad/sov/review/tools`: the owner-like save and the simulator's, one shadow in the
fifth place at the strongest shadow's level and stars, all three Sovereigns owned in every case so
their Codex counts alike; boss fights the forecast's, eight seeds). Before this, a Sovereign's kit
was a millionth of a fight, its shadow was dead two thirds of every gate, and the gates "gained"
came from the Knight's and the Queen's Codex (the Titan's is health, which a race against the clock
does not use): fielded, each did a little worse than the King (x0.92 to x1.01 of the damage a
second with the King in its place). Now:

| Gate (profile, d) | King: time | Knight | Titan | Queen |
| --- | --- | --- | --- | --- |
| 66 (owner, -80) | 94.3 s | 79.8 s (x1.21) | 83.8 s (x1.12) | 79.5 s (x1.19) |
| 75 (owner, -40) | 69.4 s | 57.4 s (x1.14) | 57.5 s (x1.12) | 57.2 s (x1.14) |
| 81 (owner, 0) | 79.1 s | 65.8 s (x1.23) | 68.0 s (x1.17) | 65.2 s (x1.21) |
| 90 (owner, 40) | 112.9 s | 90.4 s (x1.20) | 94.4 s (x1.16) | 90.0 s (x1.20) |
| 96 (owner, 70) | 112.7 s | 95.7 s (x1.18) | 99.6 s (x1.11) | 94.6 s (x1.17) |
| 75 (simulator, 276) | 76.2 s | 53.6 s (x1.32) | 54.6 s (x1.30) | 58.7 s (x1.21) |
| 90 (simulator, 400) | 97.2 s | 65.6 s (x1.33) | 68.5 s (x1.28) | 75.4 s (x1.19) |

(x: the army's damage a second against the King's.) Each casts every mechanic a few times a minute
in a gate (guard 4.2 to 4.6, echo 6.4 to 7.0, rods 3.9 to 4.4, chain 5.6 to 6.0, well 3.6 to 4.0,
court 2.8 to 3.2, and the ultimates 2.5 to 3.2 with the Fury) and in farming (echo 7.5 to 8.7, chain
6.4 to 7.3, rods 4.7 to 5.1). Farming is bound by how fast foes come, so it shows as a share of the
kills: 8 to 17% the Knight's, 14 to 20% the Titan's, 10 to 15% the Queen's. At the owner's next gate
(87, as the save is) the Crownless King leaves 40% of the boss after the forecast's 150 s; the
Knight 27.5%, the Titan 26.9%, the Queen 26.5%. The climb (three forecast wins in four from 63): the
owner-like save stops at 84 with any one of them and at 87 with all three (it stops at 84 with the
King); without their Codex counted (as the first one bound finds it) at 81 alone, 84 with any one,
87 with all three. The simulator's save at d 300: 78 alone or with the King, 81 with any one, 84
with all three.

**Getting them.** Each Sovereign drops its essence on every win, as the King does. While its
species is not yet bound, a BIND on a Sovereign's boss essence is certain
(`certainSovereignBind`). A Sovereign's gate can be hunted once the Sovereign has fallen there or at
a later depth (`progression/hunts.ts`); a won Hunt of it gives its bound shadow 3 shards. The boss
card, the Hunt list and the Journal show the three mechanics and how to answer each.

**Nothing else changed.** Every rule above is behind a Sovereign (a boss with `boss.sov`, a part
with `enemy.sovPart`, a fielded Sovereign shadow), and draws nothing otherwise. The review that gave
the shadows their might re-proved it on the same harness (all 1,895 identical) and on a sweep of
every stage 1 to 60 farmed, every non-Sovereign gate 3 to 150 fought and offline progress at 61 to
105, for the owner-like save, the simulator's and a new player (all 327 identical). A harness
(`scratchpad/sov/ident/ident.test.ts`) run on the contract commit and on this code compares 1,895
digests (every event, loot drop, snapshot every half second, the RNG's next draw, the clock, phase
and kills): five warriors (the owner-like save; with four signature skills and the crown; with
manual dashes, focus taps and a command change; the simulator's save; a new player), nine modes at
stages 2 to 60, farming and the farm modes at 61 to 96, boss, Hunt and Trial at the Warden gates 63
to 99, Trials at 66, 75 and 90, offline progress at 38, 66 and 90, the boss forecast at 36 to 87;
three seeds each. All 1,895 match to the bit. `tests/unit/balance.test.ts` is unchanged.

## The Monarch update

Three late-game systems on top of the bound Sovereigns (contract: `data/monarch.ts` for ids, words and
every tuned number; `progression/monarch.ts` for the menus' rules; save v16). Nothing of them exists
in a world without a crowned shadow, an awakened path or a Reckoning under way (`World.crowns`,
`World.awaken` and `World.reckoning` are null), and such a world fights exactly as before (below).

### Reckonings (`bosses/reckoning.ts`, mode "reckoning")

A bound Sovereign's rematch. `startReckoning(sov, tier)` checks `canStartReckoning`, closes modals and
starts the World at the Sovereign's own gate stage (66, 75, 90: its region and arena; the renderer
keys the arena off the boss) with `reckoning: { sovereign, tier, crowns }`. The World sends
`reckoning_start` as it is made, then the boss's own `boss_intro`. The Sovereign fights as at its
gate (both phases, its three mechanics) but is sized from the warrior:

- Health: his expected damage a second (`reckoningDps`: attack, speed, crits, Apex, signature skills;
  not his army, crowns or awakening, so those still shorten it) x `RECKONING_HP_PER_DPS` (2.2) x the
  tier's `targetSeconds` (60 / 75 / 90).
- Blows: a blow of power 1 lands `threat` (0.07 / 0.13 / 0.28) of his health through his defence,
  times `RECKONING_THREAT_SCALE` (Knight 2.0, Titan 1.45, Queen 0.88: at one threat the Knight barely
  scratched the owner and the Queen's eclipse and well felled him; scaled, each asks about the same).
- Sized as it enters, and resized up (never down) whenever his loadout changes mid-fight
  (`resizeReckoningBoss`, its share of health kept): gear taken off before FIGHT and put back on in
  the fight would otherwise face a Sovereign sized for a naked warrior (the owner's Knight, tier I:
  37% of its health).
- No essence (the shadow is bound), no loot, no Rift Core chance, no `bestStage`; never in offline
  progress or the forecast; never retried (a loss leaves the defeat and its card until the player
  leaves).

**Answers stagger.** `answerMechanic` (called where each answer happens): the mirror shattered by a
dash, the split's images all struck down, every rod of one planting felled before any charges, a
chain that found no second ally, a tide or an eclipse that struck no one (a dodge counts), a well
whose core caught no one, the court cut down. The Sovereign's mechanic in flight ends, it staggers
for `RECKONING_STAGGER_SECONDS` (3) taking `RECKONING_STAGGER_MULT` (x1.75) from every blow, and
`boss_stagger` is sent. All eight count: AUTO finds the part answers (rods, court, images) nearly
every time and the others rarely; a hands-on player adds the mirror (the Knight) and more chains,
tides, wells and eclipses. Staggers by answer over all 72 owner fights: AUTO split 64, rods 162,
chain 6, tide 3, court 150, well 11, eclipse 3; hands-on mirror 128, split 54, rods 171, chain 29,
tide 6, court 151, well 13, eclipse 15.

**Result.** The win sends `reckoning_end { won, seconds (the fight proper, from the entrance's end),
crowns }`, the fall the same with `won: false, crowns: 0`. The controller pays on the result card
(`mode_result` with `reckoning: ReckoningResult`): a first clear of a tier spends no key and pays
`firstClearCrowns` (6 / 10 / 16), opening the next tier; a repeat pays `repeatCrowns` (2 / 3 / 4) and
spends one of the 3 daily keys on the win (a lost repeat costs nothing; a repeat needs a key to
start). Best times per tier are kept.

**Measured** (`scratchpad/monarch/engine/tools/reck.test.ts`; AUTO, eight seeds; the owner's save
with Void Collapse, Shadow Storm and Death Parade at rank 5 and the three Sovereigns bound on the
bench, as deployed; "with its own shadow": the Sovereign's shadow fielded first; the simulator's save
+190 levels, which just beats gate 66, with the Knight bound; the hands-on player dashes marked
mechanics and through the mirror, taps parts and images, and sends the army at them). Wins, and the
won fights' mean time:

| Sovereign | Tier | Owner AUTO | Owner with its own shadow, AUTO | Owner, hands-on | Simulator, AUTO | Simulator, hands-on |
| --- | --- | --- | --- | --- | --- | --- |
| Mirror Knight | I | 8/8, 74.7 s | 8/8, 70.1 s | 8/8, 56.0 s | 8/8, 78.5 s | 8/8, 58.7 s |
| Mirror Knight | II | 8/8, 93.3 s | 8/8, 90.9 s | 8/8, 71.7 s | 0/8 | 8/8, 74.8 s |
| Mirror Knight | III | 7/8, 115.7 s | 7/8, 109.6 s | 8/8, 85.9 s | 0/8 | 3/8, 92.2 s |
| Storm Titan | I | 8/8, 67.7 s | 8/8, 61.4 s | 8/8, 71.5 s | 8/8, 73.7 s | 8/8, 74.0 s |
| Storm Titan | II | 8/8, 83.5 s | 8/8, 80.7 s | 8/8, 88.9 s | 5/8, 94.2 s | 8/8, 93.2 s |
| Storm Titan | III | 5/8, 102.5 s | 6/8, 99.0 s | 8/8, 109.7 s | 1/8 | 6/8, 115.4 s |
| Void Queen | I | 8/8, 76.3 s | 8/8, 63.0 s | 8/8, 76.4 s | 8/8, 86.5 s | 8/8, 84.7 s |
| Void Queen | II | 8/8, 97.7 s | 8/8, 82.5 s | 8/8, 97.0 s | 6/8, 108.2 s | 8/8, 111.5 s |
| Void Queen | III | 7/8, 115.3 s | 6/8, 106.4 s | 8/8, 118.8 s | 1/8 | 2/8, 130.0 s |

Tier I: the owner in 62 to 76 s, the simulator's save always. Tier II: the owner always. Tier III: a
real fight on AUTO (5 to 7 in 8; a loss is a fall, mostly to a phase-2 burst), won every time by a
hands-on owner. A synthetic warrior with no gear and no Sovereign fielded (the unit tests' kind) has
none of a real save's sustain and loses tier I; with the Sovereign's own shadow fielded it wins.
Threat was found by sweeping: at tier III 0.15 (the contract's) the owner never lost; 0.22 to 0.32
moved the Queen from 4/4 to 0/4 unscaled, hence the per-Sovereign scale.

### Crowning and the Legion Strike (`summons/crowns.ts`)

`SummonInstance.crown` (1 to 3) goes to the field as `summon.crown`; a crowned King or Warden is
fielded with a Sovereign's endurance (`sovereignEndurance`). Crown 1 is the rule; crowns 2 and 3
multiply the rule by `CROWN_RULE` (1, 1.4, 1.8) and the shadow's might by `CROWN_MIGHT` (1, 1.25,
1.5: a Sovereign's whole kit, a King's Decree, a Warden's Verdict, the Legion cut). A crowned King or
Warden also strikes with a Sovereign's might (its kit reckoned in the warrior's expected blow): an
uncrowned one is a millionth of a late fight.

- **Hall of Blades** (Knight, 18 s): for 5 s each blow the warrior lands (ordinary, echoes, the
  Fury's cut) is struck again by a mirror image at 150% of it (210%, 270%), from the Knight.
  `crown_cast` warn, a strike per mirror blow (`index` counts them, `targetIds` the foe), end.
- **Eye of the Storm** (Titan, 20 s): for 6 s, every 0.5 s, a bolt of 3 blows (x might) on each of
  the 2 strongest foes, the boss first; a strike per volley (index 1 to 12), then end.
- **Black Coronation** (Queen, 22 s): every foe but a boss stunned 2 s; every blow from the warrior
  and the army lands +25% (35%, 45%) for 6 s. warn, strike (`targetIds` the field), end.
- **The King Returns** (standing): his Decree's second lane (the most crowded one 44 or more from
  the first) for 4 blows; Court 5% a shadow (7%, 9%; it was 3%). One strike as the second lane falls.
- **Warden's Vigil** (standing): once a fight (a farming cycle counts as one), a blow that would fell
  the warrior is taken; he keeps 30% of his health (42%, 54%). One strike when it answers.

The Sovereigns cast their fourth ability from their AI on its own clock (first ready 5 s in), before
their other actives, AUTO or not, as their actives are. **The Legion Strike**: with a crowned shadow
fielded, after the Fury's final strike lands, `legion_strike` (every deployed shadow, the crowned
ones, the final cut's target), then each shadow's cut: 1.2 of the warrior's blows, 2 a crowned one
(x its might); none if the Fury ended early on an empty field.

**Measured** (`tools/crowns.test.ts`: the owner's save, the shadow in front at the strongest's level,
all three Sovereigns bound so their Codex counts alike; boss fights the forecast's own, 150 s, six
seeds; farming 84, three seeds of 90 s; the climb: forecast wins in 3 of 4 from gate 63). Damage a
second against the same shadow uncrowned:

| Shadow | Gate 87: time (x damage), crown 0 / 1 / 3 | Gate 81 x damage, crown 1 / 3 | Its share of the damage, farming 84, crown 0 / 1 / 3 | Crowned casts a minute (gates) | Last gate the climb wins, crown 0 / 1 / 3 |
| --- | --- | --- | --- | --- | --- |
| Mirror Knight | 137.9 s / 128.4 s (x1.07) / 114.5 s (x1.18) | x1.05 / x1.24 | 28% / 31% / 40% | 2.3 to 3.1 | 87 / 87 / 87 |
| Storm Titan | 143.4 s / 131.8 s (x1.08) / 114.9 s (x1.23) | x1.06 / x1.27 | 16% / 20% / 35% | 2.1 to 3.1 | 87 / 87 / 87 |
| Void Queen | 140.4 s / 125.3 s (x1.13) / 112.0 s (x1.23) | x1.16 / x1.22 | 10% / 11% / 14% | 1.9 to 2.9 | 87 / 87 / 87 |
| Crownless King | lost (13% left) / lost (3% left, x1.13) / 4 of 6 won (x1.18) | x1.12 / x1.20 | 0% / 2% / 6% | (standing) | 84 / 84 / 87 |
| Hollow Warden | lost (14%) / lost (7%, x1.08) / lost (5%, x1.10) | x1.10 / x1.10 | 0% / 2% / 3% | (standing; never needed by this owner) | 84 / 84 / 84 |
| All five fielded | 98.6 s / 65.2 s (x1.49) / 40.3 s (x2.37) | x1.58 / x2.68 | | | 87 / 90 / 93 |

At gate 90 (the owner's wall) a single crown 3 takes the boss from 40% left to 21 to 28%; the whole
army crowned wins it. **The Legion Strike's share of a Fury** (its cuts against the Fury's own damage
on that target): one crowned shadow 11 to 22% in gates, 19 to 29% farming; all five crowned 32 to
34% (crown 1), 45 to 46% (crown 3). Its cuts are the largest single numbers of a fight; it is about
as frequent as the Fury (13 to 14 a minute in gates).

### Path Awakening (`combat/awakening.ts`)

The chosen path's rank (`player.awakening[path]`, bought with Rift Cores from stage 61) goes to the
field as `loadout.awakening { path, rank, paired }` (`paired`: the paired signature skill equipped).
Rank 1 is the rule (and the path's colour, the renderer's); ranks multiply its damage by
`AWAKEN_POWER` (1, 1.15, 1.3, 1.45, 1.6) and lower its build-up at ranks 3 and 5. Every power is in
the warrior's attack (his blow, with his crits); its hits charge no energy. `path_proc` (`stacks`: the
build-up it fired at; `paired`: it came through the pairing) goes before its hits.

- **Thunderhead** (Stormblade): every arc the path throws (a 25% roll on a basic blow; an arc that
  finds no second foe still counts, on its own target) builds a charge; at 5 (4 from rank 3, 3 at
  5) a sky bolt of 6 blows falls on the arc's target and leaps to 3 more within 150 (x0.75 each).
  Paired with Shadow Storm: each blade that lands rolls the path's arc too (0.6 to a foe within 160),
  which builds the charge.
- **Sunfire** (Infernal): each blow's burn is a stack on its foe; at 6 (5, 4) the foe erupts: 2.5
  blows to every foe within 80 and a burn twice the path's. Paired with King's Judgement: every foe it
  strikes is set at full stacks and erupts.
- **Event Horizon** (Voidfang): a foe the path executes opens a singularity for 1.6 s (at most four):
  foes within 90 are drawn in (never a boss or a fixed part), and every 0.25 s it tears 1.5 blows
  from each; one it leaves under the execute threshold is executed in turn (another singularity).
  A boss is never executed: below half its health his blade opens one at its feet every 2.5 s (2 s
  from rank 3, 1.5 s at 5), so the awakening counts at a gate. Paired with Void Collapse: the
  collapse executes what it strikes below the threshold (bosses excepted).

**Measured** (`tools/paths.test.ts`; the owner's save with each path; farming 84, three seeds of
240 s; the next gate, 87, six seeds of the forecast's 150 s; boss damage against rank 0 of the same
path):

| Path | Rank | Farming 84: a cycle, kills a minute | Procs a minute, farming / gate (paired) | Gate 87: boss left (wins), x damage |
| --- | --- | --- | --- | --- |
| Stormblade | 0 | 33.0 s, 65.6 | - | 36.4% (0/6) |
| Stormblade | 1 | 32.1 s, 67.4 | 5.7 / 13.7 (0.4 / 1.6) | 27.4% (0/6), x1.15 |
| Stormblade | 5 | 32.4 s, 67.0 | 8.7 / 23.1 (0.8 / 2.7) | 7.6% (0/6), x1.50 |
| Infernal | 0 | 32.2 s, 66.5 | - | 32.2% (0/6) |
| Infernal | 1 | 32.1 s, 67.2 | 4.1 / 40.5 | 24.3% (0/6), x1.13 |
| Infernal | 5 | 32.0 s, 68.0 | 9.3 / 60.5 | 6.5% (0/6), x1.42 |
| Voidfang | 0 | 32.8 s, 66.3 | - | 24.9% (0/6) |
| Voidfang | 1 | 33.3 s, 67.0 | 15.8 / 6.7 (0.2 / 0.1) | 15.3% (0/6), x1.11 |
| Voidfang | 5 | 32.0 s, 68.7 | 14.1 / 9.1 (0.4 / 0) | 4.6% (2/6), x1.25 |

Farming at 84 is bound by how fast foes come (a cycle 32 to 33 s, 65 to 69 kills a minute whatever
the path), so awakening shows in boss fights. With King's Judgement equipped Sunfire's pairing fires
0.4 (farming) to 2.2 (gate) times a minute. Before Event Horizon's boss rule, Voidfang's awakening
added nothing at a gate (x1.00 to 1.01 at ranks 1 and 5).

### Power

`monarchDamageMult` (a new Power source, "monarch"; the menus' row is a plain one until they dress
it): each fielded crowned shadow x(1 + 0.09 / 0.14 / 0.19 at crown 1 / 2 / 3), times (1 + 0.13, 0.19,
0.25, 0.31, 0.38 at awakening rank 1 to 5). Measured, a single crown adds x1.05 to x1.16 (crown 1)
and x1.10 to x1.27 (crown 3) to boss damage; all five x1.49 to 1.58 and x2.37 to 2.68 (the model:
x1.54, x2.39); awakening x1.11 to x1.15 (rank 1), x1.25 to x1.50 (rank 5).

### Income and pacing

**Rift Cores, measured** (`tools/income.test.ts` and the rules): first clears pay the gate's depth
(the owner's re-climb from 38 to 84 after his ascension: 40 cores; each new gate past 84, 3);
three Hunts a day at 20% a core (0.6); the dailies' bonus (1 a day); the weeklies (about 2.4 a week
of the three offered); the Tyrant's tiers (1 to 3 cores from tier 3; about 4 a week for tiers up to
5). Steady: about 2.5 a day, 4 with a new gate every other day. **Refining** shards is the other
faucet: farming pays 309 to 549 shards an hour (stages 84 to 38; 12 to 22 cores refined), and the
owner's save banks 14,800 spare shards (590 cores) he has never refined. Prices assume he keeps not
refining; a player who refines can buy every rank at once.

**Crowns**: Reckonings only (no other source): 32 in first clears per Sovereign, then 3 keys a day of
repeats (12 a day at tier III; a lost repeat spends no key).

**Pacing** (`scratchpad/monarch/engine/pacing/pacing.py`; AUTO, a few sessions a day; the owner
re-climbs to 84 on day 1 and binds the Knight and the Titan there; the Queen beyond gate 90 on day
5; tier III first clears on the day each is bound, retried free):

| Goal | Cost | Day |
| --- | --- | --- |
| First crown | 10 Crowns | day 1 (the first two first clears pay 16) |
| One shadow fully crowned | 54 | day 1 (two Sovereigns' first clears at once; day 2 with one at a time) |
| All five crowned | 270 | day 15 |
| Awakening rank 1 | 6 Rift Cores | day 1 (three gates into the re-climb) |
| Awakening rank 5 | 53 | day 4 (day 6 if no new gate falls; day 14 for a player with no re-climb to make) |

Crown costs 10 / 18 / 26; awakening 6 / 8 / 10 / 13 / 16. The two-week goal (all five) and the
first-day crown set the crown prices; "a few days" for one full crown does not fit an owner who binds
two Sovereigns on day 1 (their first clears pay 64 at once).

### Events as sent

- `reckoning_start { defId, tier }`: in the World's constructor, before the warrior's `spawn` (so
  first in the run's first batch); `boss_intro` follows 0.9 s later.
- `reckoning_end { defId, tier, won, seconds, crowns }`: on the win right after `stage_cleared`; on
  the fall right after `player_defeated`. `crowns` is what the controller pays (first-clear or repeat).
- `boss_stagger { id, defId, mech, duration: 3, pos }`: after the answer's own `boss_mechanic end`
  (or, for rods, after the last rod's `end`); a `shake` follows.
- `crown_cast`: `id` the shadow; `pos` the warrior (Hall), the field's middle (Eye), the Queen
  (Coronation), the second lane's middle (King), the warrior (Vigil). Hall sends no strike at the
  start: each mirror blow is a strike (`index` from 1); Eye's strikes are its volleys; standing rules
  send one strike only. The Sovereign's fourth ability also sends `summon_ability` with its name.
- `legion_strike { ids, crowned, targetId, pos }`: after the Fury's final strike's own hits and
  before the shadows' cuts (each a `hit` from the shadow, element `soul`).
- `path_proc`: `sourceId` the warrior; `stacks` the charge or stacks it fired at (Event Horizon: the
  singularities open); `paired` true only when the pairing set it off. Thunderhead also sends
  `chain` events (the bolt from the sky and each leap), Sunfire a `hazard` (fire, 0.4 s).

### Nothing else changed

A digest harness (`scratchpad/monarch/engine/ident/ident.test.ts`, the Sovereigns' harness widened)
run on the contract commit and on this code compares every event, loot drop, half-second snapshot,
the RNG's next draw, the clock, phase and kills: the owner's save, with four signature skills and the
crown, with manual dashes and taps, the simulator's save, a new player, an army with the three
Sovereigns, the King and the Warden fielded uncrowned, and each weapon path chosen and dormant with
signature skills; every mode at stages 2 to 60, farming and the farm modes at 61 to 96, boss, Hunt
and Trial at the gates (the Sovereign gates and Hunts with the army), offline progress at 38, 66 and
90, the forecast at 36 to 87; three seeds each. All 2,223 digests match to the bit. A sweep (every stage 1 to 60 farmed,
every non-Sovereign gate 3 to 150, offline at 61 to 105, three warriors): all 327 match.
`tests/unit/balance.test.ts` is unchanged.

### For the renderer and the menus

- `World.reckoning` (null outside one), `World.reckoningSeconds`, `World.staggerUntil`; the boss
  stands in `stagger` state through a stagger. `World.crowns.hallUntil / coronationUntil` (the
  mirrors ringing the warrior, the field kneeling), `World.awaken.holes` (Event Horizon's open
  singularities, with `pos` and `until`), `World.awaken.charge` and `.stacks`, `loadout.awakening`
  (colour every blow at rank 1+), `summon.crown` on a fielded shadow (the crowned form).
- `Modal mode_result.reckoning: ReckoningResult` (sovereign, tier, won, seconds, best, newBest,
  crowns, keySpent, unlocked). Its buttons call `startReckoning` (see "Monarch menus").
- `crownStepText`, `crownRuleText`, `awakeningStepText`, `awakeningRuleText`, `legionStrikeText`,
  `legionStrikeReady`, `monarchDamageMult`, `CROWN_POWER_SHARE`, `AWAKEN_POWER_SHARE`.
- In a Reckoning the HUD is a boss fight's: the boss bar, Retreat in the quest pill's place, the tier in
  the top bar (see "Monarch menus").

## Studio review, round 3 (the always-on loop)

Three independent reviewers (combat, summoning and creative; mobile UX, hostile player and
technical; game director, idle and economy), each playing the built game and measuring in the
simulation. Decisions:

| Finding | Decision |
| --- | --- |
| Telegraphs drawn about a quarter of their real height | Fixed: drawn with the simulation's own geometry |
| Perfect dodge granted a second early; auto-dodge wasted its cooldown | Fixed: real time-to-impact on every boss move; AUTO dodges late and only half the time |
| Boss counters ask for movement the player lacks | Fixed both ways: the dash now leaves telegraphs and burning ground, and the lines name real verbs |
| Three summon passives did nothing | Fixed (Warden's Presence, Bulwark slow, Fast Hands) |
| Summon actives idle against a lone boss | Fixed; bosses also respect taunts |
| Shadows indistinguishable | Species sigil colours on weapons, eyes and ability bursts |
| Boss shadows could never be bound (victory card covered BIND) | Fixed: BIND from the card; orbs wait while cards are open |
| Health bars leaked on every world swap | Fixed |
| A pending post-fall beat could overwrite a newly started run | Fixed; runs cannot start while regrouping |
| Hard wall at gates 30 to 36; gates 1 to 27 trivial | Rebalanced (see Economy); early gates stay quick by choice, as the climb that teaches the loop |
| AUTO's casts never landed (overwritten in the same tick); dodges never dashed | Fixed; the ultimate frees him on return and charges nothing while it runs, and one boss-health rule keeps the gates' odds (see AUTO casts) |
| Eight hours offline erased the curve | Cap now grows with bosses won; 40% fought |
| Rift Cores starved while shards piled up | Shards refine 25:1 into cores |
| Boss rematches for repeat rewards | Deferred: refining covers the core shortage without inviting boss farming |
| Directional swipe dash | Deferred in favour of the automatic escape direction, which keeps the one-thumb control |
| Elite affixes with new behaviours | Done: Brutal smash, Hasted lunge, Armored guard |

Final QA (the brief's twelve checks, played in real time on the built game): 11 passed first
time, including no automatic retry after 30 s and more, offline credited once and gate-safe, and
a 13-minute session with flat entity, node and heap counts and victories equal to boss wins.
The mobile layout check failed on HUD overlaps; those were fixed (HUD zones for BIND pills, the
Push chip moved and hidden during falls, compact top bar and Rift tiles at 320 px) together with
a panel that could stick after fast tab switching, and each now has a browser test.

## Art direction: "Ink and Gilt"

- Palette: charcoal ink surfaces, antique gold trim, jade for life and essence, slate and gold
  for the shadow army, crimson for threat, a muted teal only in the Drowned Hollow. No neon and no
  purple gradients.
- The hero is the only pale figure on the field. Enemies are ink; their eyes carry the archetype
  colour. Shadows are slate with a gold edge and glow.
- Type: Marcellus for display and numbers, Manrope for body text.
- Spectacle scales with significance: duplicates resolve quickly, first and rare shadows get the
  full rite, rank-ups and boss kills get slow motion and a ceremony.

## How a blow is shaped

A swing is four parts, and each has its own curve (`src/game/render/rigs/pose.ts`). The
simulation's timings are untouched: the player's basic attack is still 0.13s of wind-up, 0.12s
of attack and 0.12s of recovery, and damage still lands on the first frame of the attack.

| Part | What the body does | Timing |
|---|---|---|
| Anticipation | Weight back, arm up, spine leaning away. The coil is reached in the first 60% of the window and then held, still loading 7% further, so the wind-up is seen before the blade moves. A long wind-up (a brute, a boss) trembles in the hold | The wind-up, less the strike |
| Strike | From the loaded coil into contact, accelerating (ease-in cubic) | The last 30% of the wind-up, 35 to 140ms |
| Contact | The pose is held with the hit-stop. The third swing of the combo holds half as long again | 40ms, 60ms on the third swing |
| Recovery | The follow-through is held for the first 30%, then the body eases back to guard, the weapon last | The recovery |

A combo left alone for 0.9s starts again from its first swing. The third swing is the beat the
other two lead to: a longer hold, a harder camera kick, a ring and dust.

Hit-stop (`src/game/render/hitStop.ts`) is short and read through the struck body, which
shudders a few pixels along the blow while it is held:

| Hit | The two bodies hold | The world stops |
|---|---|---|
| Light | 33ms | – |
| Critical | 35ms | – |
| Third swing of the combo | 50ms | – |
| Heavy blow or ability | 60ms | 33ms |
| Boss phase change; a boss's death | – | 100 to 110ms |

A struck body flinches away from whoever struck it, not simply backwards. The camera shakes only
for heavy blows, blows taken and bosses; an ordinary hit nudges it 3px along the blow, and the
army's hits never move it.
With reduced effects (the game's setting, or the device asking for less motion) there is no
shake, no stop of the world and no shudder.

A perfect dodge slows the world to a quarter speed for 0.35s, then lets go over 0.25s, fast at
first (an ease-out cubic); the backdrop sinks toward ink for that moment so the fighters stand
out.

## How a blow sounds

Every sound is synthesised in code (`src/game/audio/synth.ts`); the fight's rules live in one
pure module (`src/game/audio/cues.ts`) and the mix's density budget in another (`mix.ts`).

- **Struck, not swept.** Anything that can play more than about once a second (the swings, hits,
  crits, the army's blows, kills, blocks, the Fury's strikes) is a transient, a body and a quick
  exponential decay. It holds its pitch: at most a low thump settling in its first 20ms, and a
  playback rate within 3%. Tones that ring are struck partials at a fixed pitch. The tests hold
  every sound in `FREQUENT_SFX` to this, because pitch glides repeated several times a second
  are what made the old mix sound like sirens.
- **The combo is a rhythm.** The whoosh plays as the wind-up starts, one per swing of the
  three-swing combo (filtered noise, no tone): the forehand falls, the backhand rises, the
  overhead is lower and longer, and its blow lands as the heavy hit. The renderer says which
  swing it is posing (`comboSwing`); without a renderer the cues count the swings the same way.
- **Crits and kills are the rewards.** A crit is the hit with a short bright ring on top (B5 and
  its fifth, gone in a tenth of a second); a kill is a thud with a small E5 ping. Over budget, a
  crit falls back to its plain hit.
- **The Fury is a phrase.** Its seven strikes are notes of D natural minor on a struck D4, the
  seventh a heavy low D over an impact; consecutive casts take the next of three figures, and a
  Fury cut short still lands its final note.
- **Density has a budget.** Per category, in real time: swings 3 per 600ms, the warrior's hits 4
  per 400ms, crit rings 2 per 700ms, kills 3 per 700ms, the army 2 per 500ms. The army also
  yields for 90ms after any blow of the warrior's and only fills room under 5 impacts per 400ms,
  so at 2x speed with three shadows the mix thins instead of doubling. Reduced effects tightens
  every budget.
- **Levels.** The warrior's whooshes sit 6 to 10dB under his hits, the army's blows under those,
  and the Fury's final strike and the boss sounds on top. A soft limiter on the master bus is a
  safety net; a measured late-game mixdown peaks under full scale without it.
- **The ambience is still.** A low D, its fifth and octave (whole cycles in the 12s loop) and a
  deep noise wash crossfaded into itself at the seam: nothing beats, pulses or dips.

## How the Apex skills look and sound

The late game's four skills (`src/game/data/apex.ts`) are dressed in `src/game/render/apex/`.
At full ranks the warrior lands nearly ten blows a second at 2x, so the rule is restraint in the
common case and the show in the rare one.

- **Echo blows** (Double and Triple Strike) are one flourish with the swing that threw them: a
  coloured ghost of the warrior in the next cut of his combo, half a step behind him; a storm-blue
  rising arc on the target for the second blow, a white-violet lightning cut with two short forks
  for the third. An echo that jumped to a new body draws a jagged streak from the old one. Echoes
  stop nothing, move no camera and only tint the struck body (a body hit ten times a second must
  not strobe); the third shudders it for 16ms.
- **One figure per swing.** A swing's echoes on the same body fold into its figure, which ticks
  up and carries a small "×2" or "×3" in the echo's colour. An echo on another body starts its
  own figure. Prismatic figures stack with the ordinary ones.
- **Prismatic hits** are the rainbow: a figure cut glyph by glyph from an atlas drawn at mount,
  each glyph tinted from the spectrum by its place and the time, with a dark edge so it reads on
  every ground; a fan of spectral shards, a three-colour chromatic ring, the slash split into
  colour fringes for six frames, and the weapon ribbon iridescent for that swing. Colours are drawn
  over, not added as light, so they hold on the pale regions.
- **Lightning** comes from a bank of sixteen forked shapes made once by midpoint displacement
  (`lightning.ts`): drawing a bolt is a transform of points already made. A bolt races in, holds,
  dips once and strikes again on another channel, then fades: never a strobe.
- **Stormcrown's bolt** falls from above the frame to the target's feet beside a thinner coloured
  channel, crawls along the ground to each fork and climbs each foe, leaves scorch marks and a pool
  of light, and rings the ground. Its light (a pale flash, the backdrop sinking behind it, nearby
  bodies catching it) is one flash of the budget; its hits ride inside its own crack in the mix.
- **The warrior's form** grows with the ranks: a storm-blue light and motes on the blade (Double
  Strike), arcs crawling over blade and forearm in a combo (Triple Strike), an iridescent strip
  along the blade's edge (Prismatic Edge), and with Stormcrown a thin prismatic halo with five
  tines, a slow ring of colour at his feet and a cape that catches colour. The halo, the aura and
  the blade's lights are drawn once and only moved, turned and faded each frame.
- **Rank-ups** (`apexRankUp` on the renderer): a ring, motes up his body and a glint at the blade's
  tip with a two-note stinger a step higher each rank; a first rank or a maxed skill adds rings,
  shards or a bolt onto the blade and a chord. Under a second; the fight runs on.

**Flashes.** Every full-screen flash in the game asks one budget (`src/game/render/flashBudget.ts`):
at most three start in any sliding second of real time, alpha at most 0.45, a saturated red is
pulled to a warm grey, and with reduced effects none at all. With reduced effects there is also no
shake, no colour fringe (the chromatic ring is one white ring), no re-strike flicker and no
shudder; the blows read through shape, figures and sound.

**Sound.** An echo is a tiny tick (the third a three-snap crackle), budgeted at two per 450ms so
the ear keeps the rhythm and most are dropped; a prismatic blow is the hit under a glass chord
(D6, A6, D7, A7 struck as a quick strum), falling back to the crit and then the hit; the bolt is a
dry crack with the thunder's low roll a tenth of a second behind it in the same sample. The
stingers climb D minor. None glides; the tests measure them like the rest.

**Measured** (stage 49, five shadows, a crowd, AUTO at 2x, 30 s a side, the renderer's own
counters): damage figures started per second 7.3 without Apex and 7.5 with every rank at 412px
(9.0 and 8.8 at 320px), with 2.7 to 3.0 echo blows a second folded into a figure already showing;
the most flashes the budget let start in any second, 3. Frame time with the `?perf=1` instrument
(simulate plus render JS, 95th percentile, two rounds of 40 s a side, interleaved): within 10% of
the same scene without Apex at 4x CPU throttling, and as noisy as the machine at 1x; the Apex
section itself is 0.1ms at the median.

## How the signature skills look and sound

The eight signature skills (`src/game/data/signatures.ts`) are staged in `src/game/render/signatures/`.
The simulation sends each cast's moments as events (`sig_cast`, `sig_beat` at the world moment a beat
happens, `sig_status`, `sig_synergy`, `sig_end`, and `hit.sig`); a `SignatureDirector` turns each cast
into a stage that reacts to those beats and animates between them, on the fight's own clock (world
seconds: slowed with it, held in a stop). Damage is never the renderer's: a cast plays the same with
the renderer, without it, and at every quality. The director never writes to the world.

**One toolkit, eight looks.** Every skill is composed from one pooled, capped toolkit (`kit.ts`):
ground rings and shockwaves (an ink band under a white-hot line), cuts and slashes, streaks (speed
lines, the radial smear of bending space, trails), debris spirals (pieces started round a ring and
drawn in by an attractor), lent sprites, graphics and rigs, afterimages (a rig posed once and faded),
camera push-ins (one owner at a time, always released), stops and flashes through the renderer's one
hit-stop policy and the flash budget. What makes each skill recognisable is its own shape, motion and
colour, not a tint: violet and electric blue are ink (deep washes drawn over the scene), the light is
white-hot cores and gilt; Apex's spectrum stays Apex's.

| Skill | Anticipation | Action | Impact | Aftermath |
|---|---|---|---|---|
| Void Collapse | a point of black tears open above the group's heads; a violet-ink lens, a white-violet photon ring, an ink pool on the ground | accretion rings spin up (the far half behind the core, the near half in front); gravitational rings contract over the ground; light smears inward; debris spirals in; the caught lean and stretch toward it | the core collapses to a point, a beat of nothing, a white-violet star and the flash; bodies snap back | a circular shockwave runs out over the ground kicking dust; Void Marks over the struck |
| Abyssal Devourer | a jagged rift tears where the dragon's path enters the frame; the field dims, the camera leans in | a serpent of ink scales pours out and flies the simulation's own curve; every segment follows the head's path (a serpentine wave in it, a ripple down it); fins, whiskers, crimson eyes, smoke | the jaw opens as a foe nears and snaps on each bite: crimson crescents, ink spray | a second rift swallows it tail last |
| Death Parade | he breaks into ink and slate motes (an ivory afterimage left); the field dims; a crimson tick over each foe he will visit; the camera takes in every foe in the Parade's reach | clones of him blink in beside their foes (a chain of crimson-black afterimages, warm speed lines), each striking its own way: rising cut, overhead, dash through, cross, falling stab, reversed cut. A clone is his own figure (his blade, his cape) in ink, darker than the slate army, cut out by a solid crimson rim and a crimson light behind it, with gold eyes; its cuts are crimson with a gilt-hot edge, never a white burst; while he is gone the camera leans toward the clone striking, and his Apex lights go with him | he reappears, a glint runs his blade, one long crimson cut through every foe visited; a stop, the flash, speed lines | the clones break into ink |
| King's Judgement | the field falls to ink and the mix dips (the hush); a spectral gilt hand opens above the target finger by finger | a gold sigil draws itself on the ground (gold, never the foes' crimson) and pulses faster; the hand closes and points; an ink meteor with molten gold fissures falls with smoke and embers | the biggest blow in the game: a white-gold star, the flash, a stop, one shake, three rings, rock and gold thrown up | a smoking crater; the sigil breaks; the hand dissolves into gold dust |
| Legion Awakening | the field sinks to night | an ink pool opens under each soldier the simulation raises (a gold spark ring at its lip) as it claws up out of it. A soldier is the Legion's for its whole life: drawn in violet ink with a gilt edge and gold eyes (never the army's slate), its pool goes with it with a gilt lip that closes as its time runs out, and wisps of ink rise off it | a gold war-cry ring; the rank charges with speed lines and dust | they sink back into ink |
| Time Fracture | a pale silver clock stands over the field, hands running backwards, electric-blue cracks spreading | the hands stop dead; colour drains from the backdrop; the frozen go pale glass and hold mid-motion; motes hang; a tick each half second, the cracks grow | the clock shatters into glass; a ripple in and out | every held blow lands at once: a blue-white star and a ring of cracks on each body |
| Shadow Storm | violet-ink blades with white edges cut themselves out of the air (a white slit each) and orbit him on a tilted ring that shows (an ink band under a violet-white line), each with a light trail; the far ones pass behind him, the near ones over every body, so the army never hides them | one by one they leave the orbit and fly an arc to their foe, larger in flight, an ink wake and a white-hot line behind each | a short violet cut with a white edge; a Shadow Mark | — |
| Sovereign Awakening | the field darkens; his army kneels | a column of violet ink rises round him, gold gathers, the crown draws itself spike by spike; the camera leans in | it settles on his brow: a ring, the flash | the reign: a slow violet ring at his feet, a small gilt crown floating over his head, a violet cape; at its end the crown breaks into gold dust |

**Evolutions** each change what is seen, not only the numbers: Event Horizon rings the core in
white-hot light from the moment it forms (an electric band outside it), marks the horizon faintly on
the ground through the pull, then locks it bright and cages the trapped; Supernova's collapse goes off
as a larger star inside a wide white shell, and throws white embers that burst into thick eight-ray
stars with a white-hot heart (Master: six-ray chains); Consumption carries the fallen's souls orbiting
the next core, which collapses larger. World Eater is a larger dragon sweeping the whole depth; Soul
Feeder runs pale soul light down the spine from the start (two pulses, brighter with each soul fed)
and tears thick souls into the maw, its stored charge circling the head as one soul light a stack
(carried to the next cast, as the charge is) until the bite that spends it breaks them in a soul ring; Ancient Devourer climbs out of the frame and dives
from above onto its landing. Afterimage leaves a chain of copies behind every blink; Executioner gives
the clones crimson eyes, reticles on the wounded and a guillotine stroke from above; Phantom King
crowns the clones in gilt and their cuts throw violet sparks. Fallen Star sends smaller meteors with
their own rings; Absolute Judgement makes the hand larger, crowns the sigil and echoes on the boss;
World Breaker cracks the ground in gold and rolls a second shockwave. Endless Legion raises more,
quicker; Veteran Souls raises big armoured greatswords who do not sink; Legion Commander gives each
soldier a fielded role's colours. Stop the World stands a larger clock with a minute ring and drains
the field further; Fractured Future echoes each release as a ghost of the clock's hand; Temporal
Execution turns the release crimson-gold on bodies under another mark. Thousand Blades: smaller blades
in two counter-turning rings; Black Tempest: a ring of spinning blades runs outward over the ground;
Hunter's Instinct: crimson glints and a seeking hook that ends in a stab from above.

**Mastery.** Master adds a layer: Void's counter-turning rune ring, the dragon's full mane of fins and
violet motes, a crimson ink trail behind every clone's blink, the sigil's outer rune ring, the gold
standard-line under the Legion's charge, the clock's minute ring, a second light trail on each blade,
a second ring at the Sovereign's feet. Grandmaster gilds: the white-hot light turns gilt, rims and
fins go gold, the figures read in gold.

**Combinations** get their own moment, and a name on the field once a fight: Gravity Feast (the
dragon's curve already bends through the singularity; its jaws snap three times there in a violet and
crimson whirl), Hunter's Parade (a crimson reticle on the marked, heavier gilt-edged cuts), Blade
Parade (shadow blades fly from every clone's strike), Legion Meteor (each soldier hurls itself into
the fall as an ink comet with a gold head and adds a ring), Frozen Singularity (the glass of every
frozen body streams into a small singularity that implodes), Crowned Ultimate (a gilt crown flares
over the warrior; a crowned dragon wears a crown and gold eyes, a crowned judgement a larger hand).

**On bodies.** Void Mark: a small black singularity glyph ringed in violet over the head; Shadow
Mark: two crossed shadow blades; trapped: a violet cage ring at the feet; frozen: the body pale glass,
cold and held mid-motion, with shards; slowed (a boss in the freeze): a slow clock under its feet.

**Readability.** The singularity hovers above heads, not on them; the dragon's segments thin out near
the hero; the warrior's own hit sparks, telegraphs and the boss's wind-up rims are never covered by a
signature's ground layer (it sits under the fighters). A signature's many hits only react on the body
(a flinch, the white, a few sparks): no camera, no stop. The big moment of each cast asks the camera
and the flash budget once. No constant shaking: a shake is a single one-off at a landing.

**Focus.** At a skill's key beats the rest of the fight steps back for a moment, so the skill is what
the eye finds in a late fight's crowd of figures and shadows. Damage figures from other sources (the
warrior's, the army's, Apex's prismatic ones) lose 60% of their opacity, the essence orbs 45% (they
pop where foes fall and read as white bursts under the Parade), and the army not in the cast is washed
42% of the way toward a dark slate; the skill's own figures, blows the warrior takes, heals and
words are never quieted, and the warrior, the foes (their telegraphs, wind-ups and threat colours), the
Legion's soldiers and boss entrances are never touched. It eases in over about 70 ms and out over about
100 ms. The key beats: a cinematic's anticipation and impact (the dragon's rift, 0.45 s, and a landing,
0.35 s; the hush and the hand, 0.45 s, and the meteor's impact, 0.4 s; the rise held to the charge,
0.65 s; the crown drawing itself, 0.6 s, without dimming the kneeling army) and the Parade from the
vanish to just after the finisher (about 0.95 s of the fight's time at five clones). No cast holds it
longer than 2 s whatever it asks, and once it lets go another cast's waits 1.2 s, so casts that follow
one another never chain it into a long dim stretch (a cast's own next beat does not wait: a judgement's
impact follows its hush). The setup skills (the singularity, the storm, the clock) never ask: they cast
often, and a focus on each would dim the fight. A compact cast asks for nothing; the performance tier
quiets the figures but leaves the army undimmed; reduced effects make it gentler (60%) and slower to
come and go. It is not a flash: nothing full-screen changes (the backdrop sinks only through the skills'
own darkening, as before), and every flash still asks the flash budget. Measured in the owner's late
fight (stage 90, his army fielded, every Apex rank, Parade, Legion, Storm and Judgement equipped with the
crown, AUTO at 2x, 90 s): the focus was on in 14% of frames, at a mean strength of 0.08 (the figures
5% fainter on average), never longer than 1.1 s at a stretch, 16 times.

**Figures.** A signature hit's figure is in its skill's colour; one cast's repeated hits on a body (a
dragon's two bites, a storm's blades) fold into one figure with a small "×n".

**Visual quality** (Settings; `setVisualQuality`): full, balanced, performance. Lower tiers cut
particles (×1, ×0.6, ×0.3), secondary layers (rune rings, smoke, trails), distortion (the smear and the
bend), camera moves and afterimages, and draw fewer dragon segments (26, 22, 15); every tier keeps
each skill's silhouette and impact. Reduced effects is stricter at any tier: no flash, shake, stop,
distortion, push-in or fringe; the fewest particles; shapes, colours and motion still say which skill
it is.

**Caps and cleanup.** At most two cinematic casts (one in performance) and five or six casts at once
are staged in full; past that a cast gets its compact form (key silhouette and impact only), and past
ten only its figures. Marked bodies ≤ 40, lent sprites ≤ 220, rigs ≤ 18, two dragons, 40 rings, 32
cuts, 120 streaks. A new world drops every cast, mark and modifier; a body that leaves loses its marks.
If frames stay slow while signature effects are on screen (60% of them at 34 ms or more in a 3 s
window) and slower than the same screen without them (by a fifth, against a running average of the
quiet frames), the renderer steps the signature visuals down a tier on its own (never below
performance) and says so in diagnostics (`quality: balanced (auto)`). A phone that always runs near
30 frames a second is left at the player's choice: the slowness is not the signatures'. After four
smooth windows in a row (busy frames averaging 22 ms or less) it steps back up, never above the
choice; a new choice in Settings resets it.

**Preview and reveal.** `renderer.previewSignature(id, evo, { mastery, synergy })` plays the same
director on stand-in figures (the hero, a knot of ink foes, the army for the crown) in a sandbox above
the dimmed fight, from the synthetic driver (`driver.ts`), which writes the simulation's own timings
and beat shapes; it deals nothing and writes nothing. `stopPreview()` closes it. The reveal
(`playSignatureReveal(id)`) darkens the screen, draws the skill's sigil (a gilt ring, its rarity's
ticks, the skill's emblem), then plays its animation; it returns when the name and the details may
show (legendary and mythic: 0.9 s and 5.4 s of a 6.4 s rite; rare and epic: 0.5 s and 2.6 s of 3 s)
and holds until `endSignatureReveal()`; `skipSignatureReveal()` jumps to the details. The game's
reveal does not use that canvas rite: the `signature_reveal` sheet draws the rite itself (sigil, name,
rarity, words) and asks for a held preview in the band of battlefield it leaves clear
(`previewSignature(id, null, { hold: true, band })`, the top 40% of the screen): the stand-ins are laid
out in that band, the skill plays again after a breath while the words are read, and the sheet stops it
when it closes. One sigil, one darkening. A preview is refused during a boss or mode fight (the fight's
telegraphs are never dimmed under stand-ins). The camera takes in a cast aimed away from the warrior
(its `focus`: a singularity, a clock, the judgement's hand, a volley's knot) so nothing plays at the
screen's edge. When the step-down has acted, Settings says which tier is drawn.

**Sound.** Each skill's moments have their own synthesised voice: the singularity's indrawn air and
its implosion (a crack, a sub drop), the rift tearing and the dragon's growl, its bites, the vanishing
snap, the clones' thin slices and the finisher's ringing cut, the hush's far bell, the meteor's
falling whistle and the impact (the deepest sound in the game, a struck D minor inside it), the
Legion's rising low chord and war drums, the clock's tick-tock, glass held ringing and shattering, the
blades whirring up and zipping, the crown's chord. A combination is two struck chords a step of D minor
apart for each. The small repeated blows (clone cuts, blades, bites, signature hits) are struck at a
fixed pitch and budgeted (three in any 400 ms); a signature hit is a quiet tick, never the warrior's
hit on top. The hush dips the whole mix for 0.9 s.

**Measured** (`?perf=1`, stage 49, five shadows, AUTO at 2x, four skills equipped and the crown,
balanced quality, two interleaved rounds of 25 s a side, software WebGL, so noisy): simulate plus
render JS at the 95th percentile was 12.8 ms with signatures against 16.6 ms without at 1x, and
45.6 ms against 49.2 ms at 4x CPU throttling: within the noise, and the signature scene kills faster,
so it often had fewer bodies on the field. The signature section itself costs 0.3 to 3.2 ms at its
95th percentile. A first build that redrew its rings and accretion discs every frame measured 1.28x
and 1.36x; drawing them once and only moving them (sprites, cached shapes) is what brought it down. After the readability pass (the clones' rim, the Legion's dress,
the storm's ring and trails, the focus), the same instrument at balanced quality and 4x throttling,
Parade, Legion, Storm and Judgement with the crown, four interleaved rounds of 25 s against the build
before it: simulate plus render JS at 15.8 ms (50th percentile) and 47.3 ms (95th) before, 16.6 and 47.9
ms after, within the rounds' own spread (12 to 20 ms at the 50th); the signature section's 95th
percentile went from 2.0 to 3.2 ms.

## How the Sovereigns look and sound

The three Rift Sovereigns (`src/game/data/sovereigns.ts`) are staged in `src/game/render/sovereigns/`
from the simulation's `boss_mechanic` events alone (a warning, the strike, its end), the same way for a
Sovereign and for its bound shadow (told apart by the caster's faction). The renderer never writes to
the world; a synthetic driver (`sovereigns/driver.ts`, `renderer.sovDebug(mech, { ally })` under
`?debug=1`) plays the same events on a live fight, which is how every mechanic was staged before the
fights existed.

**Three silhouettes.** Each is the procedural rig with its own regalia (`rigs/regalia.ts`), shared parts
drawn once per kind like every body; their circles have only the sides their size needs, since every
point of a moving figure is packed again each frame (the Titan's figure is still nearly twice a Warden's):

| | Figure and motion | Phase two | Entrance (2.4 s, a tap skips it) | Death |
|---|---|---|---|---|
| The Mirror Knight | a mid-size duelist (150, the warrior's frame and sword, its three-swing combo): ink under silver mirror plate and gilt, a helm with a mirror visor and a swept gilt crest, a mirror buckler | gold light breaks through cracks in the visor, breastplate and buckler; its shards orbit it | a mirror rises at its place; it steps out of the glass, pale as a reflection until it is through; the glass shatters behind it on the impact | breaks into mirror glass and gilt |
| The Storm Titan | a hunched colossus (206, the heaviest frame, slow single blows) under a thunderhead whose lightning lives in it, a crown of drowned coral, an anchor for a weapon | the storm swells and burns white at its edge, arcs crawl on its arms | a black shape in the dark, shown by three strikes of lightning; it straightens to its height on the impact | its storm discharges into the ground in four bolts as it breaks |
| The Void Queen | a floating sovereign (176, robed, a scepter) under a gilt halo, a crown of tall ink spikes, a high collar, a veil and a train | the halo collapses into a black sun with a violet corona, the crown grows, the hem frays into tendrils | a seam of the void opens upright at her place; she floats out of it while two of her court bow either side; it closes | folds into a point of void that rings outward once |

The essence each leaves rises in its mark (a mirror's glint, a bolt of its storm, a void spiral).

**Their shadows** (`summonSpec`, ids the boss ids) are the same figures, smaller (112, 138, 120: the
army's bound bosses stand a little over the warrior), in the army's slate with a gilt edge, the
Sovereign's own colour as the accent, gold-white eyes and a crown of light over the head; the Titan
keeps its storm, the Queen two kneeling court shadows at her back. Each BIND is the full legendary rite
with the Sovereign's own over it (`sovereigns/rite.ts`): four mirrors rise round the pool and catch the
figure as it rises, then shatter outward at the oath; a storm gathers and rains on the pool, lightning
forks into it, a bolt strikes at the oath and the storm settles on its back; the pool turns to a void
well, a throne rises behind it, the court rises and kneels at the oath as a black sun blooms.

**Three arenas**, each only for its Sovereign's fight (a gate or a hunt; never farming), painted once
over the region's palette (`Background.ts`) with what moves pooled and tiered (`sovereigns/arena.ts`):
the mirror hall (the Ashen Verge's ash and gold: a colonnade of mirrors in gilt frames, a polished floor
with gilt inlay and long pale reflections; shards of glass light in the air; every body's reflection on
the floor), the storm sea (the Drowned Hollow under the Titan's storm: a black sky, a running sea and
its crests, wet stone; rain slanting through the field, a wet sheen sliding on the ground, sheet
lightning far off, only when the flash budget grants it), the void throne (the Shattered Crown gone to
the Queen's dark: broken pillars, a throne on its dais under the Rift, a kneeling court in the dark whose
eyes open, a void pooled at the centre with gilt cracks running from it; motes drawn to the centre).

**The mechanics.** The threat is always the simulation's own telegraph (crimson, true size, AUTO's to
read); everything here is drawn under it, in the Sovereign's colour, and says what is coming and from
where. A shadow's version is drawn in slate and gold with the Sovereign's colour as the accent, never
crimson, on the army's own non-hostile telegraphs.

| Mechanic | Warning | Strike | End |
|---|---|---|---|
| Mirror Guard | a gilt-framed mirror rises before the knight, toward the warrior | it stands, a sheen crossing it, its frame draining as its time runs out; each blow flashed back is a line of light from the glass to the striker and a glint (a small screen flash through the budget) | sinks; broken by a dash through it, it shatters |
| Mirror Echo | a pale ghost of the warrior stands in the lane casting, the art he last used gathering in its hand as its glyph; ticks march down the lane | the ghost lunges; the art races down the lane as a pale crescent wave | the ghost breaks into glass |
| Mirror Split | gold light gathers in the knight's crack | the images stand, cold glass (pale, translucent, shimmering, rims at their feet); the true knight keeps its crack of gold light, pulsing, and a gilt diamond over its head | the images left shatter; each struck down breaks into glass where it stood |
| Storm Rods | each rod is driven in by a bolt from the sky; its reach on the ground fills as it charges, arcs crawl up it faster, sparks at its tip, a health pip over it | lightning from the sky onto the tip, a ring to its reach, scorched ground, one stop and one shake | struck down in time, it topples and its charge spills out as sparks |
| Chain Storm | a crackling chain runs through every body it will leap between, each ringed on the ground and joined to the next | the bolt falls on the marked spot and leaps link by link, each thinner (its damage falls) | fades |
| Storm Tide | the lane fills with dark water, flow marks running the wave's way; a wall of water rises at its start | the wave sweeps the lane, foam and spray on its crest | the water recedes, a wet sheen |
| Void Well | an ink core opens with a violet rim (the part that hurts); arms of the pull turn in over the safe edge | the pull: debris spirals in, light smears toward the core, bodies lean toward it | it closes with a ring |
| Kneeling Court | a sigil opens under her and rings go out to the marked spots | the courtiers kneel, hooded in her violet; chains of void run from each to her, beads flowing toward her, and a ward shimmers on her while any lives | the chains go |
| Eclipse | the field darkens (the backdrop and a wash under every mark; foes sink with it, the warrior keeps a rim of light and his army a pale glow at its back); a black sun hangs over the field; a bright ring follows whom she hunts until her mark is set (the simulation's second warning, index 1, whose `to` is the mark) | her strike out of the dark on the mark: a crescent, a ring, the flash, one stop, one shake | the light comes back |

While the field is dark, every telegraph is drawn with a bright rim over it: the dark never hides a
threat. A shadow's ultimate (Mirror Split, Storm Tide, Eclipse) is a moment: named the first time in a
fight (once: the shadow's own ability label stays quiet for it, and names said in the same breath
stack above each other), the signature focus (other figures quiet, the army not in it dimmed, the same rules and limits),
a short push-in, a stop and a flash through the budget; when it fires in the same breath as the
warrior's Ascendant Fury the two crown each other (a gold crown of light on him, "Sovereign's Fury").

**Built once.** A mechanic's shapes are built when it begins and then only moved, scaled, turned and
faded (`sovereigns/shapes.ts`, `sovereigns/marks.ts`): Pixi tessellates a graphics again every frame its
geometry changes, and drawing each mechanic from scratch every frame was most of what the staging cost.
A shape that depends only on its size and colours (a pane, a well's core and its arms at each of 48
steps of their turn, a sigil, a rim, a rod's charge arc in 72 steps) is built once for the fight and
shared; one that follows a body or grows (a tether, a rod, a wave rising) is rebuilt only when what it
depends on moves a pixel. Beads, glints and dots are moved, not redrawn; the eclipse's dark is one
sheet. Only a chain's crackle and the hunted ring under the eclipse are still drawn each frame (short,
and small). The arena's moving pieces are their own render group, so they are moved, never rebuilt
with the field.

**Framed whole.** A Sovereign rises at the field's edge, and the camera can show no more than the
painted field: the Titan's storm alone is wider than the space behind it, and on a small phone taller
than the space above. So a Sovereign's entrance stages it inside the field (and lower on a short view)
by just as much as its widest pose needs, steady under the army's blows, the camera framing all of it no
closer than the entrance's own zoom; as the entrance lets go it steps back to its place with the
camera's return to the fight. Its death is staged the same way, the step hidden under the inverted
frame, and the camera reaches its framing under that frame. Reduced effects keeps the staging and the
pan but no zoom.

**Quality and reduced effects** follow the signature skills' tiers (`signatures/quality.ts`, the same
automatic step-down): the arena's moving pieces (mirror shards 12/6/3, rain 36/18/8, void motes
14/7/3 at full/balanced/performance; the court's eyes at full only), the reflections (every body, the army and bosses, the warrior and
the boss), particles, the void's smear (secondary layers) and camera moves scale down; every shape stays.
Reduced effects: no flashes, shakes, stops, pushes or sheet lightning; no leaning bodies; slower rain;
the eclipse goes less deep (0.6) and comes on slower; the entrances land on their release.

**Sounds** (procedural, `audio/synth.ts`, through the mix budget in their own `sov` category, three in
any 600 ms): an entrance each (glass bells gathering and the pane breaking; three cracks of lightning
over rolling thunder; a held low D minor chord and a tolled bell), and a voice per mechanic's moment
(the mirror rising, a fixed-pitch ping for each flash back, glass breaking when a dash shatters it, the
echo drawn in, the split's bells, a rod driven in and its crack, the chain's buzz, the tide's roar, the
well drawing in, the court's bell, the eclipse draining the light and her strike). A shadow's mechanics
sound the same, softer. Nothing above 150 Hz slides.

**Measured** (production build, software WebGL, the owner's save, 412x915; `scratchpad/sov/perf/`,
method in its `METHOD.txt`). The world is seeded per stage, so each gate fight is replayed frame for
frame with the loop stopped and a fixed step, timed in the page with 5 us timers; every variant runs in
its own browser and they step one frame each in turn, so whatever else loads the machine loads them
alike. A Sovereign's fight is set against the same fight drawn bare (the boss as a Warden, no arena, no
staging); two bare runs, one per build, are the noise floor (within 5%). Before this work, the
simulate-plus-render cost at the 50th percentile was 3.6, -2.0 and -5.0% over bare for the queen, titan
and knight at full (13.7, 3.2, -1.5% at balanced; 9.2, 2.9, 1.2% at performance); now it is 1.0, 3.2 and
0.6% (3.1, -2.9, 2.4%; -0.3, -1.0, -3.7%), all within the floor. What changed is measured directly: the
geometry Pixi tessellates each frame for the staging fell from 6.3 shapes and 0.56 ms a frame on average
in the queen's fight, 5.4 and 0.31 ms in the titan's, 3.8 and 0.09 ms in the knight's, to 0.17, 0.43 and
0.03 shapes (0.01, 0.04 and 0 ms); the figures pack 29, 23 and 12% fewer points (the titan's 2171, a
Warden's 1202); the eclipse's white army (6% of the queen's fight on its own) is gone. The 95th percentile
on this machine is set by other work on it (it moves by 20% between runs of the same build), so it was
read through the tessellation instead: at its worst frame a mechanic now builds a few hundredths of a
millisecond of geometry where it built 0.3 to 0.6. Farming with a Sovereign's shadow is not yet as cheap
as with the Crownless King's: 0 to 27% more at the 50th percentile across runs (a shadow's own mechanics
change the fight, so these runs do not replay alike), of which the staging is 0.1 to 0.3 ms and the rest
the bodies its mechanics raise (images, courtiers, rods); a split's images no longer carry a white copy.

## Late-game comfort

What a veteran on AUTO (level 570, six shadows, every seal learned) should not have to fight.

- **Auto-bind** (Settings, off by default). Essences bind on their own, at the chance a tap has and
  by its rules: the same roll, pity, failure essence and rewards, never a free success. A species'
  first bind is staged in full, as a tap would stage it (the very first bind and a Sovereign's first
  stay certain, as they are for a tap); a Sovereign's essence binds from its victory card once the
  card has been read (1.6 s). Repeats bind quietly, an essence 0.8 s after it shows and 0.45 s
  apart, with one summary line ("Auto-bind: 4 bound · +60 essence, +4 shards") gathered for 1.5 s
  and at most one every 4 s. A reveal on screen stops it; any other card holds the field's
  essences, as it already held their fading. Three essences waiting with it off offer it once, a
  switch under the BIND pill (`offer:autobind`); the pill says "auto" while it is on.
- **Away.** Offline farming never bound anything: ordinary kills of a sworn species become shards
  (with 3 essence each) as live, and the essences elites and unsworn species leave simply faded.
  With auto-bind on, offline now rolls each essence the sampled cycles left, for sworn species only
  (a first bind keeps its scene for the player), on its own random stream so the gear rolled is the
  same either way. Off, the summary is what it was.
- **Settings rows.** Damage numbers (All, Big hits, Off; the renderer reads it), Auto-bind and Show
  frame rate. The readout gives the last whole second's average and the drawing tier the renderer's
  governor uses now (it is read, never set), in 10 px type at the field's right edge, level with the
  chain counter: clear of the army row, the news line, BIND and the abilities, and still there under a
  reveal (what a phone struggles with).
- **The army row.** The command switch is 186 px and never gives up width (six 30 px discs cut
  "Guard" off at 412). From four shadows the discs are 26 px, 4 apart; where they still do not fit
  beside the switch they take a line of their own at the right: six at 390 and below, five at 360,
  three at 320. At 412 all six share the line. `viewports.spec.ts` holds one to six at 320 to 412.
- **Repeatable tips** stop after `TIP_SEEN_LIMIT` (3) showings, counted in `tutorial.tipsSeen`
  (progression/tips.ts), and are said at most once a session: elite notes (`elite:<affix>`), a
  boss's counter line (`counter:<boss>`), a Rift Depth's rule (`depth:<twist>`), the readiness tips
  on the boss sheet and the defeat card (`ready:<id>`, counted as the card opens), and the battle's
  teaching lines (essence lingers, the Warden's essence, a shadow fallen, perfect dodge, focus).
  The guided lessons and every reveal are first-time teaching, not tips: they never stop.
- **The Next line** (Hero tab; the return card) is chosen by `nextGoal`. For everyone an unchosen,
  open weapon path comes first, then a waiting boss. A veteran (an ascension, level 150, or the
  Sovereigns' ground) then gets: a Sovereign beaten but not bound, the undiscovered signature skill
  nearest its rule, a Rank Trial, a shadow ready for its star, skill points that can buy something,
  an ability rank, the next gate ahead, and only then a technique. A beginner keeps the old order (a
  mode to open, the next region, a rank, a technique).
- **The weapon path.** Open and unchosen, it is a gilt-rimmed card at the head of the seals (on a
  short phone, in the seal detail's place), a dot on the Skills tab until Skills is next opened
  (`dot:weapon_path`), and the Next line; never a pop-up. The sheet says first that the choice is
  permanent, shows each path's effect, and takes one only on a hold of a button that names it (a tap
  reads a path).

## Monarch menus

The menus for Reckonings, crowning and Path Awakening, and two spending fixes from the gold audit. The
menus decide nothing: every label and enabled state is read from `progression/monarch.ts` through
`components/monarch/rules.ts`, and `tests/unit/monarchMenus.test.ts` holds each against its rule.

- **Reckonings (Rift).** A row among the boss modes once the Sovereigns' ground is reached (best ever
  61) or one is bound: Crowns and how many first clears are open, the keys at the right, a lozenge
  while a tier can be fought. It opens the list (`reckoning_pick`): each Sovereign, bound or where to
  find it ("Beat stage 66 and bind the Mirror Knight"), and three tier cells with cleared, the Crowns
  each pays now (first or repeat), its best or why it is shut ("Clear I first", "No keys", "Bind it
  first"; a cleared tier keeps its best, drawn shut when the keys are gone). A cell opens the tier's card (`reckoning_ready`), in the boss card's look: the
  Sovereign, about how long the fight runs and what it pays, the stagger ("Answer a mechanic and it
  staggers: x1.75 damage for 3 s."), its three mechanics and answers, whether a win spends a key, and
  FIGHT pinned at the foot (disabled with the rule's reason, or while a fight or a fall is under way).
  Nothing else starts a Reckoning; none is retried.
- **The result card** keeps the mode card's look with a line for the key ("A first clear: no key
  spent", "A key was spent: 2 left today", or nothing spent on a loss) and its own buttons: Campaign,
  the list (from 360 px), and "Next: Reckoning II" after a first clear, else "Again" (free until the
  tier is cleared, then with the keys left). `startReckoning` accepts a finished Reckoning's own card
  as well as farming, and keeps the farm stage to return to.
- **In the fight** the HUD is a boss fight's: the boss bar, "Reckoning I" in the top bar (the word
  small, as "Stage" is; "Tier I" under 440 px, beside three currencies), and Retreat (two taps; it
  costs nothing) where the quest pill sits; the mode pill steps aside. A Sovereign's second phase is said by name,
  at its gate too: "The Mirror Knight rises again. Phase two: Mirror Split." (it said "The Warden
  remembers its oath").
- **Crowns** sit in the top bar after essence once there are any, or while a Reckoning (list, card,
  fight or result) is open. Under 360 px there is room for two currencies: Crowns show only then, in
  essence's place.
- **Crowning (Army).** A crownable shadow's name carries its crown (0 to 3) as crown pips and its line
  names its crowned rule. Crown sits with Star and Bond (the cost, gold when it is the next step) and
  opens the crown card (`crown`): the pips, the rule's words, what it does now (`crownRuleText`) and
  what the next crown adds (crown I: the rule's numbers; II and III: `crownStepText`), the Crowns held,
  the Legion Strike's words and whether it is in play, and a hold to crown (Crowns are slow to earn;
  the codebase holds for the path and Ascension). Crowning says so in a gilt line with the level-up
  tone, and the new pip and the portrait flare. "Fielded 5/6 · Legion Strike in play / off" sits over
  the roster (a tap explains it), and the army summary's detail carries the Legion Strike too.
- **Path Awakening (Skills).** Once the path is chosen, its card at the head of the seals is the
  awakening card: the awakened name, the rank in pips in the path's colour, and the next rank's cost
  (below stage 61, what opens it). On a short phone it takes the seal detail's place until a seal is
  tapped, as the path card did. It opens the awakening card (`awakening`): the rule now and at the next
  rank, the paired signature skill and whether it is equipped, the Rift Cores, a hold to awaken.
- **Power.** The engine's "monarch" source shows as two rows, crowned shadows (to Army) and path
  awakening (to Skills); its share is divided by each part's logarithm of the product, so they add up
  to it exactly.
- **The Next line** (veteran order): a Sovereign to bind, a shadow ready to crown (a fielded one first),
  an awakening rank in reach, a Reckoning tier never cleared (the lowest), then a signature skill, a
  Rank Trial, a star, points, an ability rank, a repeat Reckoning with keys left (the highest cleared
  tier), the next gate. Its tap opens the crown, awakening or Reckoning card.
- **Buy max (Hero).** A Buy x1 / Max switch beside the badges. In Max a tap on a stat buys every level
  gold allows, to its cap or ceiling, and each cell shows beforehand the levels ("+91 · Lv 181"), their
  cost and what they add; the hold, one level at a time, is the other mode (kept for the session).
- **Enhance all (Gear, Worn).** Every worn item as far as gold allows, the cheapest next level first,
  with one line after; beforehand it shows the levels, the Power they add and the gold. The Worn tab
  carries a dot while it can buy something. On the owner's save its six legendary pieces go from +1 to
  +30 for 500K gold and +8.8B Power (from 5.0B). Item Upgrade (a hold) stays.
- Both repeat the single purchase (`buyMaxStat` is `upgradeStat` repeated, `enhanceAll` is
  `upgradeItemOnce`, the gear panel's Upgrade, repeated), so they cost and give exactly what buying one
  at a time would; a test buys both ways and compares gold, levels and objective counts.

**Found while building them, and since fixed.**
- Deploy best did not value crowns. `armyStrength` now counts a crowned shadow as it fights: a
  Sovereign's might grows with its crown (`CROWN_MIGHT`), a crowned King or Warden has a Sovereign's
  endurance and might, and each crowned shadow fielded raises the whole line-up by its measured share
  (`CROWN_POWER_SHARE`, as Power counts it), which also stands for the Legion Strike. A test fields a
  crowned low-level Warden over long-raised gravewalkers. With nothing crowned the number is unchanged.
- The crown and awakening words read "...a mirror image. (each ...)" and "a bolt of 6 of his blows".
  They now read "...a mirror image (each mirror's blow 150% of his)", "6× his blow", and a step shows
  what grew: "each mirror's blow 150% → 210% of his; its might ×1.25".
- The Reckoning card said "about 60 s" (the tier's `targetSeconds`), but the owner's AUTO wins took
  62 to 76 s at tier I. It now shows a range from `targetSeconds` to 1.3 times it (60–80, 75–100,
  90–120 s), which covers the measured AUTO wins.

## Battlefield clarity

A late save fields six shadows, two of them Sovereigns 112 to 138 units tall, around a warrior about
82 tall, and its blows run to billions. Before this work the warrior was lost in his own army (drawn
by depth, a shadow standing a step in front of him covered him) and the figures printed "4250.7M",
ran off the edge and piled up over the fight. The rules are in `render/clarity.ts` (pure, tested in
`clarityRender.test.ts`); visual only, the simulation reads none of it.

**The warrior always reads.** Each frame his drawn box (his height, a quarter of it either side of his
feet) is tested against every shadow's (its height, a quarter either side). A shadow that covers any
of him is drawn behind him, so he is always above his own army. It also fades by how much it covers
him, fully at 30% of his box (to 38% opacity), and its blade trail with it (to 30%); it fills back in
over about 0.15 s once clear. A shadow in a signature skill's show (its cast, the bodies a held focus
names, a Sovereign shadow's ultimate, which holds the focus through the same door) is never faded or
moved: those moments stay whole, and the focus's own dimming of the rest of the army is unchanged.
Foes are not touched (their depth and telegraphs read as before). He also carries a thin ivory ring
at his feet and a soft light at his back, faint on an open field and firmer while his army crowds him
(ring 0.5 to 0.9, light 0.08 to 0.3 opacity). Both are one shape built once and moved, so they cost
nothing to keep at every quality tier and with reduced effects (nothing in them flashes or moves on
its own); they go with him when a cast takes him off the field, and stand down for a boss's entrance
and when he is down.

**Damage figures.**
- *Four significant characters.* Whole numbers up to 9999, then three digits and the interface's own
  suffixes (K, M, B, T, Qa ... Dc, then scientific): 4.25B, 26.3K, 650M. Rounded before the suffix is
  chosen, so 999,950 reads 1.00M. The running total of the Ascendant Fury and the prismatic figures use
  the same form.
- *Merged.* A small blow (the army's, a foe's on a soldier, one taken by the warrior) on a body whose
  plain figure was last added to under 0.42 s ago (and is under 1.1 s old) adds to that figure, which
  re-pops slightly and lives on: one running total per body. Crits, a signature skill's figures (which
  fold their own repeats with a ×n), the warrior's Apex figures (a swing's echoes fold with ×2, ×3) and
  prismatic figures keep their own. Heals fold per body the same way.
- *Sized by importance.* A figure's size follows the log of its value against a moving reference of
  recent figures of its kind (dealt, taken, heals; 2.5 s): ten times the recent run is about a fifth
  larger, a tenth a fifth smaller, within 0.8 to 1.28 of the style's size. A merged total grows as it
  adds up.
- *Never off screen.* Every figure, word and prismatic figure is kept inside the camera's view, 8 px
  from the sides, 46 px from the top (the status bar), and 10 px above the band of ability medallions
  (and any sheet) at the foot, after everything else has moved it (its drift, the stack, keeping off
  the warrior), every frame, against that frame's view.
- *Never on each other.* Kept inside the view, figures pressed toward one edge would pile up: the
  older keep their place and a newer one that overlaps a figure, a word or a prismatic figure moves
  just below it (above, when the foot stops it).
- *Capped.* At most 8 figures (prismatic ones included) and 4 words at once. A new one past the cap
  takes the place of the live one of lowest standing (importance, then age), or is not shown if it
  stands lowest itself; a prismatic figure always gets a place.
- *Fitted to the phone.* Sizes are designed for a 412 px wide view; a narrower one shows them at its
  width's share (down to 0.8 at 320 px) and 6 figures at once.
- *The Settings choice* (`settings.damageNumbers`, read when the renderer attaches and on change):
  "all" shows everything, merged. "big" keeps crits, abilities and heavy blows, signature figures,
  prismatic blows, the boss's blows, blows that take 6% of the warrior's health, heals of 10% of a
  body's health, the Fury's total and every word. "off" shows no figures at all, heals included (the
  health bar shows them); the words that say what happened (Perfect, Guard broken, BREAK ×n, Refused,
  an ability's or ultimate's name) stay, since they carry what a number cannot, and Blocked, which
  repeats on every guarded blow, goes.

**With the Monarch update** (the two were built apart; checked together):
- The Legion Strike moves the shadows' own figures to its target with body modifiers, after the cover
  test. Its bodies count as its show (`MonarchDirector.involved`) from the blink in to the blink back:
  never faded or drawn behind the warrior for it, their fade dropped at once; a body moved by a
  modifier is drawn at the depth of where it is moved.
- Banners read: the Reckoning's title card and the Legion Strike's name sit in the screen layer, above
  the figures, and the figures and words also keep out of their rects while they show (to the nearer
  side; `MonarchDirector.banners`, `DamageNumbers.setBanners`). Words (STAGGERED, Sovereign's Fury, a
  name) keep their place before figures when they meet.
- The top of the view follows the interface: the top cluster reports where its standing rows end (the
  boss bar, a mode's status, the army row, which wraps on a narrow phone; `setHudTop`), and figures,
  words, prismatic figures and the Fury's total keep 6 px under it (never above the 46 px margin).
- Every flash, the Monarch update's included, goes through the renderer's one `FlashBudget` (three a
  second, 0.45 at most, none with reduced effects); no director budgets alone.

**Measured** (production builds, software WebGL, the owner's save with both Sovereign shadows bound
and the best six deployed; evidence and tools in `scratchpad/monarch/clarity/`). Each fight is replayed
frame for frame in both builds (loop stopped, a fixed step, a fixed wall clock): farming from stage 84
for 60 s, and the gate at 87 (the Crownless King) for 60 s, at 412x915 and 320x568. The warrior's
visible share is measured exactly: a grid over his drawn box, each point inside one of his drawn parts
tested against the drawn parts of every shadow drawn above him, by their opacity.

| | farm 412 | farm 320 | gate 412 | gate 320 |
|---|---|---|---|---|
| warrior visible, mean (before → after) | 68 → 96% | 59 → 95% | 78 → 96% | 73 → 95% |
| warrior visible, worst tenth of frames | 39 → 85% | 23 → 84% | 59 → 87% | 49 → 85% |
| frames with less than half of him visible | 29.4 → 0.2% | 46.8 → 0.2% | 2.5 → 1.1% | 11.7 → 1.9% |
| new figures a second | 5.8 → 4.3 | 5.8 → 4.2 | 9.4 → 6.9 | 9.4 → 6.4 |
| most figures on screen at once | 17 → 8 | 17 → 6 | 24 → 8 | 24 → 6 |
| figure-frames past the screen's edge | 3130 → 0 | 5815 → 0 | 1763 → 0 | 7690 → 0 |

The few frames that still show less than half of him were not attributed one by one; the rule leaves
a shadow in a signature skill's show or a Sovereign shadow's ultimate whole on purpose, and tests
boxes, so a blade swung across him from a shadow standing clear is not faded. "big" shows 2.9 new figures a second farming and 5.5 at the gate (this
warrior crits 85% of the time); "off" shows none. At the performance tier the same rules hold (97%
visible farming).

**Cost.** Interleaved replays as for the Sovereigns (one browser per build on the same fight, a frame
each in turn, 300 frames to settle and 900 timed with 5 us timers), farming and the gate, at full and
performance, twice: the renderer's time per frame at the 50th percentile was 4.68 → 4.28, 5.25 → 5.06,
4.21 → 4.11, 4.02 → 4.11 ms in the first round and 4.12 → 4.01, 4.74 → 4.85, 4.04 → 4.53, 4.69 → 4.22
in the second (head over base 0.90 to 1.12, 0.99 on average); the median of the frame-by-frame
differences was between -0.37 and +0.37 ms in every set, within this shared machine's noise. The
fade is a box test per shadow per frame; the ring and the light are moved, never rebuilt; fewer
figures are drawn.

## How the Monarch update looks and sounds

The Reckonings, the crowned shadows and the awakened paths are staged in `src/game/render/monarch/`
(`MonarchDirector`) from the simulation's events (`reckoning_start`, `boss_stagger`, `crown_cast`,
`legion_strike`, `path_proc`) and from the state the World exposes (`staggerUntil`, `crowns.hallUntil`
and `coronationUntil`, `awaken.charge`, `.stacks`, `.holes`), read through a read-only view
(`MonarchView`; a test runs every moment against a deep read-only proxy of the world). The crowned
form is the rig's (`rigs/crowned.ts`). The renderer's hooks are small: the director is made, fed the
events and updated after the Sovereigns' director, dresses each figure as it is created, and gives the
warrior's trail, cut and sparks the path's colour (`ImpactDirector.blade`).

**The language.** What the Monarch Army does for the warrior is drawn in the army's slate and gold
(`CROWN_GOLD`, an ink under it so it reads on a pale floor) with the shadow's own colour as the accent,
and never in a threat's crimson. The paths have one colour each, none of them red: Stormblade a
cyan-white (`0x9ee6ff`), Infernal a gold-orange (`0xffa63d`), Voidfang a violet over black
(`0x9a6bff`). A test holds every colour of it out of the red band.

**Reckonings.**
- *The title.* As the Sovereign rises (its `boss_intro`, which follows `reckoning_start`), a card
  stands under the Sovereign's name (which the HUD writes): "RECKONING" in spaced gold capitals, the
  tier as a large numeral between two gold rules, three diamonds with the tier's lit. 2.8 s; a fight
  joined without the entrance still shows it.
- *The stagger,* the reward a player learns to chase. On `boss_stagger` its guard breaks in its own
  language (glass: shards of mirror and gilt; storm: six arcs thrown off its body; void: its halo
  collapses inward and dark shards fly), a gold ring breaks across the ground, one flash, one shake,
  a short stop and the boss held; "STAGGERED" over it. It reels back from the warrior (an offset and a
  lean that settle in 0.6 s). For as long as the world says it stands open (`staggerUntil`), a gold
  ring broken into six pieces lies under it with the time it has left draining round it (24 steps) and
  a glow under its feet; the boss itself is washed gold and rimmed in a pulsing pale light (it takes
  x1.75). When it closes the ring folds inward. The sound is its own (below).
- *The arenas* key off the boss as at a gate (checked: mirror hall, storm sea, void throne in the
  three Reckonings).

**The crowned forms.** A crowned shadow (`summon.crown` 1 to 3, all five crownables) is the same figure
3, 5 or 7% taller with crown-gold eyes and glow and a wider aura, wearing:
- crown 1: a gilt crown (three points on a band, a dark gilt edge so it reads on slate and on a pale
  floor, a soft gold glow round its points; over the Crownless King's own broken crown, a ring of
  light);
- crown 2: five points; gilt plates and a crescent of gold on each shoulder, a sigil on the chest in
  the shadow's colour, a gold belt;
- crown 3: seven points, five lights hanging over the crown, a mantle's gold collar.
Every piece is a shared part hung on the bones, in the figure's own blend (added light inside a figure
would break its batch), with no work per frame. Each part is one more object to draw for every
crowned figure on the field, so there are as few as can be: one at crown 1, two from crown 2 (a test
counts them). They fade with the rest of the figure where the battlefield clarity rules fade a shadow
over the warrior, and stand at most 7% taller (a test holds it under 10%).

**The crowned abilities** (each also named once by the existing `summon_ability` label):
- *Hall of Blades* (the Knight): mirrors (five; four, three on the lower tiers) float round the warrior
  at his chest, turning slowly, clear glass in a thin gilt frame (small and floating, so they are never
  taken for the Knight's own standing guard); those behind him are drawn under the figures. Each mirror
  blow lights its mirror and throws a pale line of light from it to the foe with a crescent across the foe;
  at most one pale image of the warrior leaps out of a mirror each 0.3 s (0.45, 0.7), never one per
  blow (each image is a whole figure to draw). At the end the mirrors break into gilt shards.
- *Eye of the Storm* (the Titan): a slate storm eye with a gold rim and the Titan's blue at its heart
  opens high over the field, gold and blue arms turning in it (two, one, one); each volley is a
  gold-cored blue bolt from the eye to each of its targets, a gold ring at their feet.
- *Black Coronation* (the Queen): a ring closes over the field from her during the warning; on the
  strike every held foe (never a boss) kneels for its 2 s under a small gilt crown sigil (eight, six,
  four drawn), a gold and violet wave goes out from her, "ARMY +25%" (35, 45) over her, one flash; for
  the 6 s of the boost each of the army (up to six) stands in a gold ring.
- *The King Returns:* the second Decree's lane lies across the field in gold for 0.7 s, a blade of
  light sweeps it and each foe in it is cut in gold.
- *Warden's Vigil:* a dome of gold light snaps round the warrior as the felling blow lands, a tether
  of gold from the Warden; it cracks and shatters into gold shards at 0.3 s while he stands lit;
  rings, one flash, a stop, a camera punch, "WARDEN'S VIGIL" the first time.

**The Legion Strike,** the biggest single moment. As the Fury's final cut lands every deployed shadow
blinks to the target: a streak of light from where it stood (gold for a crowned one), and its own
figure is drawn at a place round the target (alternating sides, the crowned nearest), lit white as it
arrives, a crowned one washed gold, for 0.43 s, then back (the bodies themselves, moved: no second
figure is made or drawn; the simulation's shadows never move). 0.1 s after the blink they cut
together: a star of crescents across the target, one per shadow (gold for a crowned one), two long
crossed cuts, the ground breaking in a gold ring, sparks; one budgeted flash (0.4), a camera punch,
one shake, a stop. The first three times in a session its name stands across the screen, "LEGION
STRIKE" in gold over a slate ribbon that reads through whatever the fight shows. It plays in real time
(the Fury's last beat slows the fight; the blink must not). With one shadow it is one figure and one
crescent inside the same crossed cuts and ring; with six, six. At performance three shadows move (the
crowned always), the rest blink where they stand; reduced effects moves them all, with no flash,
punch, shake, stop or streaks, the cuts slower.

**Path Awakening.**
- *Colour:* from rank 1 every blow the warrior lands takes the path's colour: his trail and his arc's
  crescent, his eyes and blade's glow, the sparks, rings and discs of his hits (crits keep their gold
  sparks and take the path's ring). Each blow also carries the path's mark, at most one each 0.06 s
  (0.1, 0.18): a small fork of lightning (one of four shapes), a lift of embers, a violet-black
  crescent. Ranks 2 to 5 add
  intensity (a ring on his heavy blows from rank 2, more embers, a second fork from rank 4), not new
  things.
- *Thunderhead:* the charge is a row of pips in an arc before his feet (5, 4 or 3 by rank), lit as it
  builds and pulsing one short of full; the sky bolt falls from the top of the frame on the first
  target (a wide forked bolt that strikes twice), a scorch ring, sparks, then leaps bolt by bolt to the
  others 0.06 s apart (the simulation's own `chain` arcs draw under it).
- *Sunfire:* each foe carrying burns shows its stacks as pips at its feet (up to the eruption's 6, 5
  or 4; the ten, eight or five most stacked); the eruption is a gold-orange ground ring of its
  radius, a column of flame, sparks thrown out, and a flicker on each foe it sets alight.
- *Event Horizon:* each open singularity (from the world's own list, the boss's included) is an ink
  core with a violet rim, violet arms turning in, the faint ring of its pull and a glow over it; it
  opens and closes in 0.2 s, and the foes in its reach (never a boss) lean toward it. Its proc draws an
  inward ring and debris spiralling in.
- *Paired* procs add a small gold ring inside the path's own, and a gold chime.

**Sounds** (`audio/synth.ts`, cues in `audio/cues.ts`; all in D natural minor, struck, never a slide
above 150 Hz; `MONARCH_SFX`): the Reckoning's toll (a great bell twice over a low D minor, a step lower
each tier); the stagger in three languages over one shape (a crack and a sub, then the "open" call, two
struck chords D5+A5 and G5+D6 a beat apart; glass shards, a storm's crackle and roll, or a dark rush);
the Hall's ring of glass bells and each mirror blow's bright slice (fixed pitch); the Eye's gathering
roar and each volley's dry crack (fixed); the Coronation's deep bell and choir; the Decree's blade sweep
and gilt strike; the Vigil's breaking shield and the chord that stays; the Legion Strike's tight volley
of cuts, a sub that drops through the floor, a boom and the army's chord over two octaves (the loudest
and longest of them, fuller with more shadows); Thunderhead's whip crack and roll, Sunfire's whoomph,
Event Horizon's rush of air over a held low D, and the pairing's gold chime. The frequent ones (a
mirror blow, a volley, the procs) are in `FREQUENT_SFX` and their own budgets (`monarch` 3 and `path`
2 in 600 ms; 2 and 1 in 700 ms under reduced effects); the stagger, the Vigil and the Legion Strike are
always heard. Renders: `scratchpad/monarch/fx/sounds/*.wav`.

**Quality and reduced effects.** `MONARCH_TIERS` sets the counts per tier (shadows the Legion Strike moves 6/6/3,
mirrors 5/4/3, crown sigils 8/6/4, stacked foes 10/8/5, eye arms 2/1/1, how often a mirror's image and
a blow's mark may come); particles follow the signature profile, and the frame governor steps all of
it down with the signature skills (it draws through their kit). Every full-screen light goes through
the flash budget (the stagger 0.3, the Coronation 0.2, the Vigil 0.32, the Legion Strike 0.4; frequent
moments never flash); reduced effects keeps every shape and drops the flashes, shakes, stops, camera
punches, the reel and the leaning bodies.

**Cost.** Shapes are built once per size and colour and moved (`sovereigns/shapes.ts`'s bank and
pieces); a test builds a Hall, a stagger and a singularity twice and counts no geometry the second time.
What it does not draw is hidden, not left transparent in the batch (a test). Frequent marks (a mirror's
slash, a blow's fork or crescent, the Legion's cuts) are shared shapes on a ring of fourteen pieces,
because the kit's cuts are painted again every frame while any lives and a blow every tenth of a
second kept it painting always. What stands or comes often is in normal blend (added light between
normal shapes breaks the batch). The Legion Strike moves the shadows' own figures: an image of each
was a whole figure to make and draw.

Measured by the interleaved replay (`scratchpad/sov/perf/METHOD.txt`; tool and results in
`scratchpad/monarch/fx/perf/`): the owner's save with five crowned shadows (the Knight 3, the Titan 2,
the Queen, the King and the Warden 1) and Stormblade at rank 5, two to four browsers on the same build
replaying the same fight frame for frame, the Monarch renderer on in one and off in the other (its
events withheld, nothing dressed or coloured: the simulation is the same), and in the attribution run
the crowned forms alone and the staging alone. Simulate plus render per frame, 300 frames to settle
and 1,200 to 1,500 measured:

| Fight | Build | p50 | mean | p95 |
| --- | --- | --- | --- | --- |
| Farming 84, full | first | +22% | +28% | +27% |
| Farming 84, full | final, run 1 | +13% | +18% | +18% |
| Farming 84, full | final, run 2 | +8.7% | +5.6% | +30% |
| (crowned forms alone) | final, run 2 | 0% | 0% | +7% |
| (staging alone) | final, run 2 | +3% | 0% | +15% |
| Farming 84, performance | one step before final | +7% | +12% | +22% |
| Gate 87, full | final | +22% | +24% | +28% |

The paired per-frame difference outside any cast is within the noise floor (-0.3 to +0.3 ms); during
the crowned casts (the three Sovereigns cast together five seconds in, and every 18 to 22 s) it is
0.2 to 0.9 ms, and around a Legion Strike more. Frames within half a second of a Legion Strike at
gate 87: p95 +34% over the same frames without it (+117% in the first build, which made an image of
every shadow). The two final runs of the same build differ by 12 points of mean (each run's fight is
different: the controller seeds its own dice from the wall clock), so the target of about +5% over
the same farming is met in one and not the other; the gate, where the Fury and its Legion Strike come
13 to 14 times a minute, costs about a quarter more. Software WebGL on a loaded 4-core machine draws
by the pixel; on a phone's GPU what remains (a few hundred more vertices, the Legion's flash and
rings) should weigh less, but that is not measured here.

**Evidence** (`scratchpad/monarch/fx/`; real fights on the owner's save at 412x915, crowned shadows and
each path put on it through the save, the loop stepped and screenshots taken round each moment:
`tools/capmon.mjs`, `tools/runs.sh`): `sheets/` holds the stagger in each language
(`stagger-glass-knight`, `stagger-storm-titan`, `stagger-void-queen`) and the title
(`reckoning-title`), each crowned ability (`crown-*`; the Vigil staged from its own event on a live
fight, since the owner's warrior is never felled while farming), the Legion Strike with one shadow and
with six (`legion-1-shadow`, `legion-6-shadows`, `legion-6-reckoning-queen`), each path's colour and
procs (`path-stormblade-thunderhead`, `path-infernal-sunfire`, `path-voidfang-event-horizon-gate` and
`-farm`), the crowned forms at crowns 0 to 3 (`crowned-forms`), reduced effects (`reduced-effects`)
and one sheet at 320x568 (`small-320x568`). The sounds are in `sounds/*.wav`, the measurements in
`perf/` (`summary.json`). Some sheets were taken a step before the final build (the Legion Strike's
images, the crowned form's halo); the Legion, path, reduced, 320 and forms sheets are the final
build's.

**Events that were awkward to stage.** `reckoning_start` comes before the boss exists (its title
waits for `boss_intro`, or 1.6 s). A Hall of Blades strike per mirror blow names only the foe, not
which mirror (the director picks one by its index). The Eye of the Storm's strikes carry the first
target's place, not the eye's (the eye keeps the warning's). Standing rules send only a strike (their
moment is that strike and its outro). The Legion Strike comes in the Fury's last, slowed beat (it plays
in real time). `path_proc` for Event Horizon arrives with the singularity already in `awaken.holes`,
which the director draws from; the King's second lane names its middle and half width only.

## Testing

- `npm run test`: unit tests for every rule, plus a balance harness that simulates whole runs with
  passive, active, spender and upgraded player policies, and checks that every heavy boss blow is
  announced by the perfect-dodge window no more than 0.45 s before it lands.
- `ECON_SIM=1 npx vitest run tests/unit/economy.sim.test.ts`: the economy simulator (see Economy).
- `npm run test:e2e`: Playwright on a phone profile and six viewports from 320x568 to 430x932,
  driving real taps and holds against the production build.

"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { HoldConfirm } from "@/components/ui/HoldConfirm";
import { Sheet } from "@/components/ui/Sheet";
import { CurrencyGlyph } from "@/components/ui/Currency";
import { useController, useProfileRef } from "@/hooks/useGame";
import { AWAKENING_MAX, AWAKENING_UNLOCK_STAGE, type AwakenablePath } from "@/game/data/monarch";
import { SIGNATURES } from "@/game/data/signatures";
import { awakeningCost, awakeningDef, awakeningRank, awakeningRuleText, awakeningStepText, canAwaken } from "@/game/progression/monarch";
import { bestEverStage, equippedSignatures } from "@/game/progression/signatures";
import { weaponPathDef } from "@/game/progression/weaponPaths";
import { cn } from "@/lib/cn";
import { ROMAN, RankPips } from "@/components/monarch/parts";

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * The chosen path's awakening: its rank in pips, the rule's words now and at the next rank, the
 * paired signature skill and what the pairing does, the cost in Rift Cores, and a hold to awaken.
 */
export function AwakeningSheet({ open }: { open: boolean }) {
  const c = useController();
  const profile = useProfileRef();
  const def = awakeningDef(profile);
  const path = weaponPathDef(profile.player.weaponPath);
  const rank = awakeningRank(profile);
  const last = useRef(rank);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (rank > last.current) {
      setFresh(true);
      const t = setTimeout(() => setFresh(false), 900);
      last.current = rank;
      return () => clearTimeout(t);
    }
    last.current = rank;
  }, [rank]);
  if (!def || !path) return null;
  const id = profile.player.weaponPath as AwakenablePath;
  const cost = awakeningCost(profile);
  const can = canAwaken(profile);
  const max = rank >= AWAKENING_MAX;
  const pair = SIGNATURES[def.pairs];
  const paired = equippedSignatures(profile).includes(def.pairs);
  const locked = bestEverStage(profile) < AWAKENING_UNLOCK_STAGE;
  return (
    <Sheet
      open={open}
      onDismiss={() => c.closeModal()}
      testId="modal-awakening"
      labelledBy="awakening-title"
      footer={
        <div className="flex items-center gap-3">
          <Button variant="plain" className="shrink-0 px-4" onClick={() => c.closeModal()} data-testid="awakening-close">
            Close
          </Button>
          {max ? (
            <span className="flex h-[52px] flex-1 items-center justify-center t-label text-gold">Fully awakened</span>
          ) : can.ok ? (
            <HoldConfirm className="flex-1" ms={1000} onConfirm={() => c.awakenPath()} testId="awaken-confirm" label={`Hold to awaken ${path.name} to rank ${rank + 1} for ${cost} Rift Cores`}>
              Hold to awaken · <CurrencyGlyph kind="core" className="!text-gold-ink" /> {cost}
            </HoldConfirm>
          ) : (
            <Button variant="quiet" className="flex-1" disabled data-testid="awaken-confirm">
              {can.reason}
            </Button>
          )}
        </div>
      }
    >
      <div data-testid="awakening-card" data-rank={rank}>
        <span className="t-eyebrow" style={{ color: path.color }}>
          Weapon path · {path.name}
        </span>
        <h2 id="awakening-title" className="t-display text-t1 mt-1.5">
          {def.name}
        </h2>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <RankPips rank={rank} max={AWAKENING_MAX} color={path.color} fresh={fresh} testId="awakening-pips" />
            <span className="t-label text-t2 tnum">{rank ? `Rank ${ROMAN[rank]}` : "Dormant"}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 t-num-m text-t1" aria-label={`You have ${profile.player.riftCores} Rift Cores`} data-testid="awakening-have">
            <CurrencyGlyph kind="core" />
            {profile.player.riftCores}
          </span>
        </div>

        <div className="mt-4">
          <p className="t-label" style={{ color: path.color }}>
            {def.ruleName}
          </p>
          <p className="t-body text-t2 mt-0.5">{def.description}</p>
        </div>
        <div className="-mx-5 mt-3 shadow-[inset_0_1px_0_var(--line)]">
          <div className="px-5 py-2.5 shadow-[inset_0_-1px_0_var(--line)]" data-testid="awakening-now">
            <span className="t-caption text-t3">Now</span>
            <p className={cn("t-label", rank ? "text-t1" : "text-t2")}>{rank ? `${capital(awakeningRuleText(id, rank))}.` : "Dormant: the rule and the path's colour wake at rank I."}</p>
          </div>
          {!max && (
            <div className="px-5 py-2.5 shadow-[inset_0_-1px_0_var(--line)]" data-testid="awakening-next">
              <span className="t-caption text-t3 flex items-center gap-1">
                Rank {ROMAN[rank + 1]} · <CurrencyGlyph kind="core" size={5} /> {cost}
              </span>
              <p className="t-label text-t1">{rank === 0 ? `${capital(awakeningRuleText(id, 1))}, and every blow he lands takes ${path.name}'s colour.` : awakeningStepText(id, rank + 1)}</p>
            </div>
          )}
          <div className="px-5 py-2.5 shadow-[inset_0_-1px_0_var(--line)]" data-testid="awakening-pairing" data-paired={paired || undefined}>
            <span className={cn("t-caption", paired ? "text-jade" : "text-t3")}>Paired with {pair.name} · {paired ? "equipped" : "not equipped"}</span>
            <p className={cn("t-label", paired ? "text-t1" : "text-t2")}>{def.pairing}</p>
          </div>
        </div>
        <p className="t-caption text-t3 mt-3">
          {locked ? `Awakening opens at stage ${AWAKENING_UNLOCK_STAGE}. ` : ""}
          Rift Cores come from gates, Hunts, the Tyrant and objectives; spare shards refine into them in Army.
        </p>
      </div>
    </Sheet>
  );
}

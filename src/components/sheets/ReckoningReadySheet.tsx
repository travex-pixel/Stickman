"use client";

import { Button } from "@/components/ui/Button";
import { Row } from "@/components/ui/Row";
import { Sheet } from "@/components/ui/Sheet";
import { CurrencyGlyph } from "@/components/ui/Currency";
import { SummonPortrait } from "@/components/ui/Portrait";
import { useController, useHud, useProfileRef } from "@/hooks/useGame";
import { useShortScreen } from "@/hooks/useShortScreen";
import type { Modal } from "@/game/GameController";
import { ENEMIES } from "@/game/data/enemies";
import { SOVEREIGNS } from "@/game/data/sovereigns";
import { RECKONING_TIER_DEFS } from "@/game/data/monarch";
import { cn } from "@/lib/cn";
import { ROMAN, fightButton, fmtSeconds, keyLine, staggerLine } from "@/components/monarch/rules";

/**
 * One Reckoning, in the boss card's look: the Sovereign, what it pays, its three mechanics and their
 * answers, the stagger, whether a key is spent, and an explicit FIGHT (nothing else starts it).
 */
export function ReckoningReadySheet({ modal, open }: { modal: Extract<Modal, { kind: "reckoning_ready" }>; open: boolean }) {
  const c = useController();
  const profile = useProfileRef();
  const short = useShortScreen();
  const alive = useHud((s) => s?.player.alive ?? true);
  const farming = useHud((s) => s?.farming ?? true);
  const { sovereign: sov, tier } = modal;
  const def = RECKONING_TIER_DEFS[tier];
  const rec = profile.modes.reckoning[sov];
  const first = tier > rec.cleared;
  const crowns = first ? def.firstClearCrowns : def.repeatCrowns;
  const best = rec.best[tier - 1] ?? 0;
  const keys = profile.modes.keys.reckoning;
  const name = ENEMIES[sov]?.name ?? "The Sovereign";
  const fight = fightButton(profile, sov, tier, { farming, alive });
  return (
    <Sheet
      open={open}
      onDismiss={() => c.closeModal()}
      testId="modal-reckoning_ready"
      labelledBy="reckoning-ready-title"
      // Pinned under the mechanics: FIGHT is always in view, at 320x568 too.
      footer={
        <div className="flex items-center gap-3">
          <Button variant="plain" className="shrink-0 px-4" onClick={() => c.openReckonings()} data-testid="reckoning-back">
            Back
          </Button>
          <Button variant="threat" className="flex-1 min-w-0" onClick={() => c.startReckoning(sov, tier)} disabled={!fight.enabled} data-testid="reckoning-fight">
            <span className="truncate">{fight.label}</span>
          </Button>
        </div>
      }
    >
      <div data-testid="reckoning-ready">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <span className="t-eyebrow text-threat">Reckoning {ROMAN[tier]} · Sovereign</span>
            <h2 id="reckoning-ready-title" className="t-display text-t1 mt-1.5">
              {name}
            </h2>
          </div>
          <SummonPortrait defId={sov} size={short ? 48 : 64} enemy />
        </div>
        <p className="t-label text-t2 mt-1 flex flex-wrap items-center gap-x-1.5">
          <span>At your own might, {def.targetSeconds}–{Math.ceil((def.targetSeconds * 1.3) / 5) * 5} s</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 tnum" data-testid="reckoning-pays">
            <CurrencyGlyph kind="crown" size={6} />
            <span className="text-t1">{crowns} Crowns</span>
            <span className={first ? "text-gold" : undefined}>{first ? "first clear" : "repeat"}</span>
          </span>
          {best > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tnum" data-testid="reckoning-best">
                Best {fmtSeconds(best)}
              </span>
            </>
          )}
        </p>

        <p className="t-label text-t1 mt-4 flex items-start gap-2" data-testid="reckoning-stagger">
          <span className="lozenge mt-[6px] shrink-0" aria-hidden="true" />
          <span>{staggerLine()}</span>
        </p>
        <div className="-mx-5 mt-2" data-testid="boss-mechanics">
          {SOVEREIGNS[sov].mechanics.map((m) => (
            <Row key={m.id} className="px-5" gutter={false} title={<span className="whitespace-normal">{m.late ? `${m.name} · at half health` : m.name}</span>} detail={<span className="whitespace-normal">{m.counter}</span>} data-testid={`boss-mechanic-${m.id}`} />
          ))}
        </div>
        <p className={cn("t-label mt-3 flex items-start gap-2", !first && keys <= 0 ? "text-threat" : "text-t2")} data-testid="reckoning-key">
          <span className={cn("mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full", first ? "bg-jade" : keys > 0 ? "bg-gold" : "bg-crimson")} aria-hidden="true" />
          <span>{keyLine(first, keys)}</span>
        </p>

      </div>
    </Sheet>
  );
}

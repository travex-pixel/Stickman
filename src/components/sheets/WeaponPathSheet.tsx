"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { HoldConfirm } from "@/components/ui/HoldConfirm";
import { Sheet, SheetHeader } from "@/components/ui/Sheet";
import { useController } from "@/hooks/useGame";
import { WEAPON_PATHS, type WeaponPathDef } from "@/game/progression/weaponPaths";
import { cn } from "@/lib/cn";

/**
 * Weapon awakening: three large rows, each with what it does in numbers. The choice is permanent,
 * and the sheet says so before anything else; a tap only selects a path, and taking it is a hold
 * on a button that names it.
 */
export function WeaponPathSheet({ open }: { open: boolean }) {
  const c = useController();
  const [picked, setPicked] = useState<WeaponPathDef["id"] | null>(null);
  const chosen = WEAPON_PATHS.find((w) => w.id === picked) ?? null;
  return (
    <Sheet open={open} onDismiss={() => c.closeModal()} testId="modal-weapon_path" labelledBy="path-title">
      <SheetHeader id="path-title" eyebrow="Weapon awakening" tone="gold" title="Choose your path" subtitle="Each path changes how your blade fights, for every fight from now on." serif />
      <p className="t-label text-t1 mt-3 flex items-start gap-2" data-testid="path-permanent">
        <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-crimson" aria-hidden="true" />
        <span>This choice is permanent. It cannot be changed or undone later.</span>
      </p>
      <div className="-mx-5 mt-3 shadow-[inset_0_1px_0_var(--line)]" role="radiogroup" aria-label="Weapon paths">
        {WEAPON_PATHS.map((w) => {
          const on = w.id === picked;
          return (
            <button
              key={w.id}
              className={cn("press-fill flex w-full min-h-[76px] items-center gap-4 px-5 py-3 text-left shadow-[inset_0_-1px_0_var(--line)]", on && "bg-bg-2")}
              onClick={() => setPicked(w.id)}
              role="radio"
              aria-checked={on}
              data-testid={`path-${w.id}`}
            >
              <span className={cn("shrink-0 rounded-full", on ? "h-3 w-3" : "h-1.5 w-1.5")} style={{ background: w.color, boxShadow: on ? `0 0 0 3px color-mix(in srgb, ${w.color} 30%, transparent)` : undefined }} aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-button text-t1">
                  {w.name} <span className="t-label text-t2">· {w.tagline}</span>
                </span>
                <span className="t-body text-t2 mt-0.5" data-testid={`path-effect-${w.id}`}>
                  {w.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-col gap-1">
        {chosen ? (
          <HoldConfirm ms={1100} onConfirm={() => c.chooseWeaponPath(chosen.id)} testId="path-confirm" label={`Hold to take ${chosen.name}, for good`}>
            Hold to take {chosen.name} for good
          </HoldConfirm>
        ) : (
          <p className="t-label text-t2 flex h-[52px] items-center justify-center text-center">Tap a path to read it, then hold to take it.</p>
        )}
        <Button variant="plain" block onClick={() => c.closeModal()} data-testid="path-later">
          Not yet
        </Button>
      </div>
    </Sheet>
  );
}

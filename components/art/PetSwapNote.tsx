"use client";

import { useEffect, useRef, useState } from "react";
import type { SpeciesCopy } from "../copy/schema";
import { cx } from "../ui/cx";
import InkLoader from "../ui/InkLoader";
import { restorePet, useOwnPet, useSwapping } from "./own-pet";

/**
 * 画里换成自家那只时的一行说明：处理中、换好了、没抠成，外加「换回默认的」。
 * 没换过、也没在换时什么都不显示。换回之后按钮就没了，焦点交给留下的那句话。
 */
export default function PetSwapNote({ species, name, copy, className }: { species: string; name?: string; copy: SpeciesCopy["pet"]; className?: string }) {
  const swapping = useSwapping(species);
  const own = useOwnPet(species, name);
  const [restored, setRestored] = useState(false);
  const said = useRef<HTMLParagraphElement>(null);
  const showRestored = restored && !swapping && !own;

  useEffect(() => {
    if (showRestored) said.current?.focus();
  }, [showRestored]);

  if (!swapping && !own && !restored) return null;
  return (
    <div className={cx("pet-note", className)} data-testid="pet-note">
      {swapping ? (
        <InkLoader label={copy.swapping} />
      ) : (
        <p ref={said} role="status" tabIndex={-1} className="outline-none">
          {own ? (own.kind === "cutout" ? copy.done : copy.photoOnly) : copy.restored}
        </p>
      )}
      {!swapping && own && (
        <button
          type="button"
          className="pet-note__restore"
          onClick={() => {
            setRestored(true);
            void restorePet(species);
          }}
        >
          {copy.restore}
        </button>
      )}
    </div>
  );
}

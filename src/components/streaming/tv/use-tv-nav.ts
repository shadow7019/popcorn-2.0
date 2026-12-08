"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * D-pad / remote spatial navigation for TV mode. TV remotes send arrow keys
 * and Enter; browsers do not implement spatial navigation, so we do it here:
 * focusables are registered with `data-tv`, arrows move focus to the nearest
 * element geometrically in the pressed direction, Enter clicks, Back exits.
 */
export function useTVNav(onBack?: () => void, active = true, resetKey?: string | number) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const candidates = useCallback((): HTMLElement[] => {
    // When a fullscreen overlay (live player, PlayerModal) is open, focus
    // must stay INSIDE it — otherwise arrows would target invisible elements
    // behind the overlay. Overlay roots carry `data-tv-scope`. PlayerModal
    // server chips are plain <button>s, so include buttons/inputs in scope.
    const scope = document.querySelector<HTMLElement>("[data-tv-scope]");
    const root = scope ?? document;
    return Array.from(
      root.querySelectorAll<HTMLElement>(
        "[data-tv], [data-tv-scope] button:not([disabled]), [data-tv-scope] input:not([disabled])",
      ),
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  }, []);

  const move = useCallback(
    (dir: "up" | "down" | "left" | "right") => {
      const els = candidates();
      if (!els.length) return;
      const cur =
        (document.activeElement as HTMLElement | null) ??
        els[0];
      if (!els.includes(cur)) {
        els[0].focus();
        return;
      }
      const a = cur.getBoundingClientRect();
      const ax = a.left + a.width / 2;
      const ay = a.top + a.height / 2;
      let best: HTMLElement | null = null;
      let bestScore = Infinity;
      for (const el of els) {
        if (el === cur) continue;
        const b = el.getBoundingClientRect();
        const bx = b.left + b.width / 2;
        const by = b.top + b.height / 2;
        const dx = bx - ax;
        const dy = by - ay;
        const primary = dir === "left" || dir === "right" ? dx : dy;
        const cross = dir === "left" || dir === "right" ? dy : dx;
        if (dir === "left" && primary >= -2) continue;
        if (dir === "right" && primary <= 2) continue;
        if (dir === "up" && primary >= -2) continue;
        if (dir === "down" && primary <= 2) continue;
        // strong bias toward staying on the same row/column
        const score = Math.abs(primary) + Math.abs(cross) * 6;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }
      if (best) {
        best.focus();
        best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      }
    },
    [candidates],
  );

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        move(e.key.slice(5).toLowerCase() as "up" | "down" | "left" | "right");
      } else if (e.key === "Enter" || e.key === " ") {
        // let native buttons click themselves; for non-button focusables
        // (cards) synthesize a click
        const el = document.activeElement as HTMLElement | null;
        if (el && el.dataset.tv !== undefined && el.tagName !== "BUTTON" && el.tagName !== "INPUT") {
          e.preventDefault();
          el.click();
        }
      } else if (e.key === "Escape" || e.key === "GoBack" || e.keyCode === 461 || e.keyCode === 10009) {
        // Escape, webOS GoBack (461), Tizen return (10009)
        if (onBackRef.current) {
          e.preventDefault();
          onBackRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, move]);

  // put focus somewhere useful on first paint and whenever the screen or
  // overlay changes (resetKey) — remotes have no pointer to click with
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      const cur = document.activeElement as HTMLElement | null;
      const stillValid = cur && candidates().includes(cur);
      if (!stillValid) candidates()[0]?.focus();
    }, 250);
    return () => clearTimeout(t);
  }, [active, candidates, resetKey]);
}

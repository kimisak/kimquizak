'use client';

import { useLayoutEffect, useRef } from "react";
import type { OrderingCard } from "@/lib/ordering";

export function useFitTimelineTrack(enabled: boolean, anchor: OrderingCard, placed: OrderingCard[]) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const viewport = ref.current;
    const track = viewport?.firstElementChild;
    if (!enabled || !viewport || !(track instanceof HTMLElement)) return;
    let frame = 0;
    let active = true;

    const fit = () => {
      if (viewport.clientHeight <= 0) return;
      const apply = (scale: number) => track.style.setProperty("--timeline-scale", String(scale));
      const fits = () => viewport.scrollHeight <= viewport.clientHeight;

      apply(1);
      if (fits()) return;

      // Preserve a readable minimum and let the track scroll if a stack still needs more room.
      let low = 0.72;
      let high = 1;
      apply(low);
      if (!fits()) return;
      for (let step = 0; step < 8; step++) {
        const scale = (low + high) / 2;
        apply(scale);
        if (fits()) low = scale;
        else high = scale;
      }
      apply(low);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };

    fit();
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    void document.fonts.ready.then(() => { if (active) schedule(); });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [enabled, anchor, placed]);

  return ref;
}

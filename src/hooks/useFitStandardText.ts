'use client';

import { useLayoutEffect, useRef } from "react";

/** Keep the authored text and line breaks inside the space left by the card chrome. */
export function useFitStandardText(prompt: string, answer: string, revealed: boolean, hasImage: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    let active = true;
    let frame = 0;

    const fit = () => {
      const text = Array.from(container.querySelectorAll<HTMLElement>("h1, p, .question-modal-eyebrow, .standard-answer-question > span"));
      // Re-read responsive CSS sizes so growing the card also restores larger text.
      text.forEach(element => element.style.removeProperty("font-size"));
      container.style.removeProperty("row-gap");
      const style = getComputedStyle(container);
      const available = container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (available <= 0) return;
      const gap = parseFloat(style.rowGap) || 0;
      const sizes = text.map(element => parseFloat(getComputedStyle(element).fontSize));
      const children = Array.from(container.children) as HTMLElement[];
      const fits = () => children.reduce((height, child) => {
        const childStyle = getComputedStyle(child);
        return height + child.getBoundingClientRect().height + parseFloat(childStyle.marginTop) + parseFloat(childStyle.marginBottom);
      }, (parseFloat(getComputedStyle(container).rowGap) || 0) * Math.max(0, children.length - 1)) <= available - 1;
      if (fits()) return;

      const apply = (scale: number) => {
        text.forEach((element, index) => { element.style.fontSize = `${sizes[index] * scale}px`; });
        container.style.rowGap = `${gap * scale}px`;
      };
      // Search for the largest size that fits, rather than guessing from character count.
      let low = 0;
      let high = 1;
      for (let step = 0; step < 12; step += 1) {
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
    observer.observe(container);
    window.addEventListener("resize", schedule);
    void document.fonts.ready.then(() => { if (active) schedule(); });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [prompt, answer, revealed, hasImage]);

  return ref;
}

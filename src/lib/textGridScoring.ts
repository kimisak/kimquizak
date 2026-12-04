import type { Question } from "@/lib/types";

export function getTextGridRevealState(
  question: Pick<Question, "points" | "lyricsFreeReveals" | "lyricsRevealCost">,
  tileCount: number,
  revealedCount = 0,
) {
  const configuredFree = question.lyricsFreeReveals ?? 2;
  const configuredCost = question.lyricsRevealCost ?? 50;
  const freeReveals = Math.max(0, Math.min(tileCount, Number.isSafeInteger(configuredFree) ? configuredFree : 2));
  const costPerTile = Math.min(question.points, Math.max(1, Number.isSafeInteger(configuredCost) ? configuredCost : 50));
  const freeRemaining = Math.max(0, freeReveals - revealedCount);
  const remainingPoints = Math.max(0, question.points - Math.max(0, revealedCount - freeReveals) * costPerTile);
  return {
    freeReveals,
    costPerTile,
    freeRemaining,
    remainingPoints,
    nextCost: freeRemaining > 0 ? 0 : Math.min(costPerTile, remainingPoints),
  };
}

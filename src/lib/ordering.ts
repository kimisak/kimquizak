import type { Question } from "@/lib/types";

export type OrderingCard = {
  id: string;
  text: string;
  position: number;
  positionLabel?: string;
  revealedText?: string;
};

export type OrderingSlot = { index: number; onPosition?: number };

export function getSortCards(question?: Question | null): (OrderingCard & { revealedText: string })[] {
  const source = question?.sortItemsText;
  if (typeof source !== "string") return [];
  return source
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, position) => {
      const [revealedText, value, ...clueParts] = question?.sortItemDetails ? line.split("|") : [line];
      const label = revealedText.trim();
      return {
        id: `sort-${position}`,
        text: clueParts.join("|").trim() || label,
        position,
        positionLabel: value?.trim() || undefined,
        revealedText: label,
      };
    });
}

export function isOrderingPlacementCorrect(
  positions: number[],
  candidate: number,
  slot: OrderingSlot,
): boolean {
  if (slot.onPosition !== undefined) return candidate === slot.onPosition;
  const index = positions.findIndex((position) => position >= candidate);
  return index === -1
    ? slot.index === positions.length
    : slot.index === index && positions[index] !== candidate;
}

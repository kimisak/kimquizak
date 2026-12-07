export function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateRedPattern(count: number) {
  const redCount = Math.max(1, Math.round(count * 0.4));
  const indices = Array.from({ length: count }, (_, i) => i);
  const shuffled = shuffle(indices).slice(0, redCount);
  return shuffled.sort((a, b) => a - b);
}

export function redrawTurnOrder(teamIds: string[], previous: string[]): string[] {
  const next = shuffle(teamIds);
  const repeats = (order: string[]) =>
    order.length === previous.length && order.every((id, index) => id === previous[index]);
  if (next.length < 2 || !repeats(next)) return next;
  // Swap a random pair only when the draw would repeat the currently displayed queue.
  const first = Math.floor(Math.random() * next.length);
  const second = (first + 1 + Math.floor(Math.random() * (next.length - 1))) % next.length;
  [next[first], next[second]] = [next[second], next[first]];
  return next;
}

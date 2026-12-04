'use client';

import { usePersistentState } from "@/hooks/usePersistentState";
import {
  LEGACY_TURN_STATE_STORAGE_KEY,
  TURN_STATE_STORAGE_KEY,
} from "@/lib/storage";
import type { TurnState } from "@/lib/types";

export function useTurnState() {
  const [turnState, setTurnState, hydrated] = usePersistentState<TurnState>(
    TURN_STATE_STORAGE_KEY,
    {
      order: [],
      boardIndex: 0,
      lyricsIndex: 0,
      revealedCategories: [],
      dismissedHostMessageIds: [],
      resolvedHostMessages: {},
      audioPlaybackCounts: {},
      audioReplayValues: {},
      imageRevealProgress: {},
      lyricsRevealProgress: {},
      mcqProgress: {},
      connectionsProgress: {},
      scoresHidden: false,
      hiddenScoreOrder: [],
    },
    [LEGACY_TURN_STATE_STORAGE_KEY],
  );

  const setOrder = (order: string[]) =>
    setTurnState((previous) => ({
      ...previous,
      order,
      boardIndex: 0,
      lyricsIndex: 0,
    }));

  const advanceBoard = () =>
    setTurnState((prev) => {
      if (!prev.order.length) return prev;
      const len = prev.order.length;
      return { ...prev, boardIndex: (prev.boardIndex + 1) % len };
    });

  const advanceLyrics = () =>
    setTurnState((prev) => {
      if (!prev.order.length) return prev;
      const len = prev.order.length;
      return { ...prev, lyricsIndex: (prev.lyricsIndex + 1) % len };
    });

  const reset = () =>
    setTurnState({
      order: [],
      boardIndex: 0,
      lyricsIndex: 0,
      revealedCategories: [],
      dismissedHostMessageIds: [],
      resolvedHostMessages: {},
      audioPlaybackCounts: {},
      audioReplayValues: {},
      imageRevealProgress: {},
      lyricsRevealProgress: {},
      mcqProgress: {},
      connectionsProgress: {},
      scoresHidden: false,
      hiddenScoreOrder: [],
    });

  return { turnState, setTurnState, setOrder, advanceBoard, advanceLyrics, reset, hydrated };
}

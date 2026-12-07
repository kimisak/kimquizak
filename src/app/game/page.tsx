'use client';

import { TeamEmoji } from "@/components/game/TeamEmoji";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BoardGrid } from "@/components/game/BoardGrid";
import { FinalCelebration } from "@/components/game/FinalCelebration";
import { HostMessageOverlay } from "@/components/game/HostMessageOverlay";
import { Leaderboard } from "@/components/game/Leaderboard";
import { GeoguesserModal } from "@/components/game/modals/GeoguesserModal";
import {
  JokerModal,
  type JokerProgress,
  type JokerRound,
} from "@/components/game/modals/JokerModal";
import { ConnectionsModal } from "@/components/game/modals/ConnectionsModal";
import { advanceConnections, createConnectionsProgress, getConnectionsGrid, resumeConnectionsTimer, type ConnectionsAction } from "@/lib/connections";
import type { ConnectionsProgress } from "@/lib/types";
import { createMcqProgress, pickMcqOption, prepareMcqProgress } from "@/lib/mcq";
import type { McqProgress } from "@/lib/types";
import { McqModal } from "@/components/game/modals/McqModal";
import { OrderingModal } from "@/components/game/modals/OrderingModal";
import { LyricsModal } from "@/components/game/modals/LyricsModal";
import { StandardModal } from "@/components/game/modals/StandardModal";
import { getPartialCreditAward, type PartialCreditSelection } from "@/lib/standardScoring";
import { AudioModal } from "@/components/game/modals/AudioModal";
import { BoobyModal } from "@/components/game/modals/BoobyModal";
import { TurnOrderRail } from "@/components/game/TurnOrderRail";
import { useAudioCue } from "@/hooks/useAudioCue";
import { useFinaleSoundtrack } from "@/hooks/useFinaleSoundtrack";
import { usePersistentState } from "@/hooks/usePersistentState";
import { usePersistentQuestions } from "@/hooks/usePersistentQuestions";
import { useSettings } from "@/hooks/useSettings";
import { useLiveMode } from "@/hooks/useLiveMode";
import { useHostProfile } from "@/hooks/useHostProfile";
import { useTurnState } from "@/hooks/useTurnState";
import { generateRedPattern, redrawTurnOrder, shuffle } from "@/lib/redPattern";
import { getTextGridRevealState } from "@/lib/textGridScoring";
import {
  LEGACY_TEAM_STORAGE_KEY,
  SCORE_HISTORY_STORAGE_KEY,
  TEAM_STORAGE_KEY,
} from "@/lib/storage";
import { type GameAction, type Question, type ScoreTransaction, type Team } from "@/lib/types";
import { buildDefaultTeams, makeId } from "@/lib/defaultData";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { resolveHostMessageTemplate } from "@/lib/hostMessageTemplates";
import { isQuestionReady } from "@/lib/questionValidation";
import { getTeamAccent, reconcileTeamTheme } from "@/lib/teamPresentation";
import { advanceTimelineQueue, allocateTimelinePoints, type TimelinePlacementOutcome } from "@/lib/timelineScoring";
import { getTimelineRound } from "@/lib/timeline";
import { getSortCards, isOrderingPlacementCorrect, type OrderingCard, type OrderingSlot } from "@/lib/ordering";
import { getAudioAvailablePoints } from "@/lib/audioScoring";
import { getImageRevealLevels, getImageRevealPoints, getImageAreaRewards, chooseImageArea, missImageArea, canGuessImageArea } from "@/lib/imageReveal";
import { getFinaleRevealPlan } from "@/lib/finaleReveal";
import { ImageRevealModal } from "@/components/game/modals/ImageRevealModal";
import { TriviaModal } from "@/components/game/modals/TriviaModal";
import { getTriviaResults, getTriviaTeamIds, isTriviaReviewed, type TriviaMarks } from "@/lib/trivia";
import { getGeoExploreValue } from "@/lib/geoguesser";
import { getVisibleBoardQuestions } from "@/lib/boardReveal";
import { changeJokerLevel, getJokerLevelPoints, JOKER_MAX_LEVEL } from "@/lib/jokerScoring";

type ActiveQuestion = Question & { category: string };
const CONNECTIONS_GROUP_SCORE = " · Connections · Group found";
const actionStamp = () => ({ id: makeId("action"), createdAt: new Date().toISOString() });
type OrderingScoreResult = {
  teamId: string;
  teamName: string;
  teamColor: string;
  teamEmoji?: string | null;
  correctCount: number;
  wrongCount: number;
  points: number;
};

export default function GameBoardPage() {
  const [liveMode, toggleLiveMode] = useLiveMode();
  const [settings, , settingsHydrated] = useSettings();
  const [hostProfile, , hostHydrated] = useHostProfile();
  const {
    playSadBlip,
    playCountdownBeep,
    playFinalAlarm,
    playSuccessChime,
    playDownbeat,
    playBigWin,
    playSlotResolve,
    playJokerSparkle,
    startSlotSpinLoop,
    stopSlotSpinLoop,
    startFinaleDrumroll,
    stopFinaleDrumroll,
    playPodiumReveal,
  } = useAudioCue();
  const [storedTeams, setTeams, teamsHydrated] = usePersistentState<Team[]>(
    TEAM_STORAGE_KEY,
    [],
    [LEGACY_TEAM_STORAGE_KEY],
  );
  const teamPaletteReady = settingsHydrated && teamsHydrated;
  // Resolve saved team identities before rendering; an effect alone paints the
  // previous palette for one frame and can create defaults before storage loads.
  const teams = useMemo(() => {
    if (!teamPaletteReady) return [];
    if (storedTeams.length === 0) return buildDefaultTeams(settings.themeId);
    return storedTeams.map(team => reconcileTeamTheme(team, settings.themeId));
  }, [storedTeams, settings.themeId, teamPaletteReady]);
  const [questions, setQuestions, questionsHydrated] = usePersistentQuestions();
  const [scoreHistory, setScoreHistory, scoresHydrated] = usePersistentState<ScoreTransaction[]>(
    SCORE_HISTORY_STORAGE_KEY,
    [],
  );
  const [activeQuestion, setActiveQuestion] = useState<ActiveQuestion | null>(
    null,
  );
  const [lyricsRevealed, setLyricsRevealed] = useState<boolean[]>([]);
  const [lyricsPattern, setLyricsPattern] = useState<number[]>([]);
  const [showAnswer, setShowAnswer] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  const [lastGuessTeamId, setLastGuessTeamId] = useState<string>("");
  const [mapLocked, setMapLocked] = useState(true);
  const [geoCountdown, setGeoCountdown] = useState<number | null>(null);
  const [geoTimerUsed, setGeoTimerUsed] = useState(false);
  const [geoPotential, setGeoPotential] = useState<number>(0);
  const [geoCostApplied, setGeoCostApplied] = useState(false);
  const [jokerRound, setJokerRound] = useState<JokerRound | null>(null);
  const [jokerProgress, setJokerProgress] = useState<JokerProgress | null>(null);
  const [showJokerConfetti, setShowJokerConfetti] = useState(false);
  const [orderingAnchor, setOrderingAnchor] = useState<OrderingCard | null>(null);
  const [orderingQueue, setOrderingQueue] = useState<OrderingCard[]>([]);
  const [orderingPlaced, setOrderingPlaced] = useState<OrderingCard[]>([]);
  const [orderingItemCount, setOrderingItemCount] = useState(0);
  const [orderingTeamIndex, setOrderingTeamIndex] = useState(0);
  const [orderingOutcomes, setOrderingOutcomes] = useState<TimelinePlacementOutcome[]>([]);
  const [orderingScoreResults, setOrderingScoreResults] = useState<OrderingScoreResult[]>([]);
  const [showFinalLeaderboard, setShowFinalLeaderboard] = useState(false);
  const [finalLeaderboardShown, setFinalLeaderboardShown] = useState(false);
  const [isFinalePreview, setIsFinalePreview] = useState(false);
  const [finaleRevealed, setFinaleRevealed] = useState(false);
  const [finaleDrumrollStarted, setFinaleDrumrollStarted] = useState(false);
  const [finaleDrumrollFinished, setFinaleDrumrollFinished] = useState(false);
  const [finalePodiumRevealCount, setFinalePodiumRevealCount] = useState(0);
  const connectionsProgressRef = useRef<ConnectionsProgress | null>(null);
  const [connectionsTeamChanged, setConnectionsTeamChanged] = useState(false);
  const mcqProgressRef = useRef<McqProgress>(createMcqProgress());
  const markingQuestionRef = useRef<string | null>(null);
  const prevAnsweringTeamRef = useRef<string | null>(null);
  const [slotFaces, setSlotFaces] = useState<Team[]>([]);
  const [slotSpinning, setSlotSpinning] = useState(false);
  const slotIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const slotTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slotSpinStopRef = useRef<(() => void) | null>(null);
  const gameModalRef = useRef<HTMLDivElement | null>(null);
  const questionTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("previewFinale") !== "1") return;
    setIsFinalePreview(true);
    setShowFinalLeaderboard(true);
  }, []);

  useEffect(() => {
    if (!teamPaletteReady || (teams.length === storedTeams.length && teams.every((team, index) => team === storedTeams[index]))) return;
    setTeams(teams);
  }, [setTeams, storedTeams, teams, teamPaletteReady]);

  const { turnState, advanceLyrics, setTurnState, hydrated: turnHydrated } = useTurnState();
  const gameActions = turnState.gameActions ?? [];
  const latestTurnAction = gameActions.find(action => !action.undone && (action.kind === "round" || action.kind === "draw"));
  const latestVisibilityAction = gameActions.find(action => !action.undone && action.kind === "visibility");
  const turnOrder = turnState.order;
  const boardTurnIndex = turnState.boardIndex;
  const lyricsTurnIndex = turnState.lyricsIndex;
  const scoresHidden = turnState.scoresHidden === true;
  const hiddenScoreTeams = useMemo(() => {
    const byId = new Map(teams.map((team) => [team.id, team]));
    const ordered = (turnState.hiddenScoreOrder ?? [])
      .map((id) => byId.get(id))
      .filter((team): team is Team => Boolean(team));
    const included = new Set(ordered.map((team) => team.id));
    return [...ordered, ...teams.filter((team) => !included.has(team.id))];
  }, [teams, turnState.hiddenScoreOrder]);
  const revealedCategories = useMemo(
    () => new Set(turnState.revealedCategories ?? []),
    [turnState.revealedCategories],
  );
  const activeQuestionSpent = activeQuestion
    ? Boolean(questions.find((question) => question.id === activeQuestion.id)?.answered)
    : false;
  const activeCategoryConcealed = Boolean(
    activeQuestion &&
    settings.hideCategoryHeadersAtStart !== false &&
    !revealedCategories.has(activeQuestion.category),
  );

  const visibleQuestions = useMemo(
    () => getVisibleBoardQuestions(questions, settings.boardRevealRules),
    [questions, settings.boardRevealRules],
  );
  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    visibleQuestions.forEach((q) => {
      if (!seen.has(q.category)) {
        seen.add(q.category);
        ordered.push(q.category);
      }
    });
    return ordered;
  }, [visibleQuestions]);

  const sortedTeams = useMemo(
    () => [...teams].sort((a, b) => b.score - a.score),
    [teams],
  );
  const boardComplete = useMemo(
    () => {
      const playable = visibleQuestions.filter(isQuestionReady);
      return playable.length > 0 && playable.every((question) => question.answered);
    },
    [visibleQuestions],
  );
  const playableQuestionCount = useMemo(
    () => visibleQuestions.filter(isQuestionReady).length,
    [visibleQuestions],
  );
  const answeredQuestionCount = useMemo(
    () => visibleQuestions.filter((question) => isQuestionReady(question) && question.answered).length,
    [visibleQuestions],
  );
  const remainingQuestionCount = Math.max(0, playableQuestionCount - answeredQuestionCount);
  const activeHostMessage = useMemo(() => {
    const dismissed = new Set(turnState.dismissedHostMessageIds ?? []);
    return (settings.hostMessages ?? [])
      .map((message, index) => ({ message, index }))
      .filter(({ message }) =>
        message.text.trim()
        && message.afterQuestionCount > 0
        && message.afterQuestionCount <= answeredQuestionCount
        && !dismissed.has(message.id),
      )
      .sort((left, right) =>
        left.message.afterQuestionCount - right.message.afterQuestionCount
        || left.index - right.index,
      )[0]?.message ?? null;
  }, [answeredQuestionCount, settings.hostMessages, turnState.dismissedHostMessageIds]);
  const activeHostMessageResolution = activeHostMessage
    ? turnState.resolvedHostMessages?.[activeHostMessage.id]
    : undefined;
  useEffect(() => {
    if (!activeHostMessage || activeHostMessageResolution) return;
    const resolution = resolveHostMessageTemplate(activeHostMessage.text, teams);
    setTurnState((previous) => {
      if (previous.resolvedHostMessages?.[activeHostMessage.id]) return previous;
      return {
        ...previous,
        resolvedHostMessages: {
          ...(previous.resolvedHostMessages ?? {}),
          [activeHostMessage.id]: resolution,
        },
      };
    });
  }, [activeHostMessage, activeHostMessageResolution, setTurnState, teams]);
  const boardProgressPercent = playableQuestionCount > 0
    ? (answeredQuestionCount / playableQuestionCount) * 100
    : 0;
  const finaleMusicStartSeconds = settings.finaleMusicStartSeconds
    ?? DEFAULT_SETTINGS.finaleMusicStartSeconds;
  const finaleMusicEndSeconds = settings.finaleMusicEndSeconds
    ?? (finaleMusicStartSeconds + (
      settings.finaleMusicDurationSeconds
      ?? (DEFAULT_SETTINGS.finaleMusicEndSeconds - DEFAULT_SETTINGS.finaleMusicStartSeconds)
    ));
  const stagedPodiumReveal = settings.stagedPodiumReveal !== false;
  const finaleSoundtrack = useFinaleSoundtrack({
    enabled: settings.finaleMusicEnabled ?? DEFAULT_SETTINGS.finaleMusicEnabled,
    url: settings.finaleMusicUrl ?? DEFAULT_SETTINGS.finaleMusicUrl,
    startSeconds: finaleMusicStartSeconds,
    endSeconds: finaleMusicEndSeconds,
    volume: settings.finaleMusicVolume ?? DEFAULT_SETTINGS.finaleMusicVolume,
    prepare: (playableQuestionCount > 0 && remainingQuestionCount <= 1) || showFinalLeaderboard,
  });
  useEffect(() => {
    if (!showFinalLeaderboard || finaleRevealed || !finaleDrumrollFinished) return;
    stopFinaleDrumroll();
    if (stagedPodiumReveal) {
      setFinalePodiumRevealCount(0);
      setFinaleRevealed(true);
      return;
    }
    setFinalePodiumRevealCount(getFinaleRevealPlan(teams).steps.length);
    if (finaleSoundtrack.status !== "error") finaleSoundtrack.requestPlay();
    setFinaleRevealed(true);
  }, [
    finaleDrumrollFinished,
    finaleRevealed,
    finaleSoundtrack,
    showFinalLeaderboard,
    stagedPodiumReveal,
    stopFinaleDrumroll,
    teams,
  ]);
  const activeTurnOrder = useMemo(
    () => turnOrder.filter((id) => teams.some((t) => t.id === id)),
    [turnOrder, teams],
  );

  const slotCollapsed = !slotSpinning && activeTurnOrder.length > 0;

  const orderTeamsById = useCallback(
    (ids: string[]) =>
      ids
        .map((id) => teams.find((t) => t.id === id))
        .filter((t): t is Team => Boolean(t)),
    [teams],
  );

  const rotateTeams = useCallback(
    (list: Team[], startIndex: number) => {
      if (!list.length) return list;
      const idx = ((startIndex % list.length) + list.length) % list.length;
      return [...list.slice(idx), ...list.slice(0, idx)];
    },
    [],
  );

  const boardTurnOrderTeams = useMemo(
    () => rotateTeams(orderTeamsById(activeTurnOrder), boardTurnIndex),
    [activeTurnOrder, boardTurnIndex, orderTeamsById, rotateTeams],
  );
  const turnOrderRosterChanged =
    turnOrder.length > 0 && teams.some((team) => !activeTurnOrder.includes(team.id));

  useEffect(() => {
    if (!teamPaletteReady || !turnHydrated || !turnOrder.length) return;
    const teamIds = new Set(teams.map((team) => team.id));
    const filteredOrder = turnOrder.filter((id) => teamIds.has(id));
    if (filteredOrder.length === turnOrder.length) return;

    setTurnState((previous) => ({
      ...previous,
      order: filteredOrder,
      boardIndex: filteredOrder.length ? previous.boardIndex % filteredOrder.length : 0,
      lyricsIndex: filteredOrder.length ? previous.lyricsIndex % filteredOrder.length : 0,
    }));
  }, [setTurnState, teamPaletteReady, teams, turnHydrated, turnOrder]);
  const getBoardTeamId = () =>
    activeTurnOrder.length > 0
      ? activeTurnOrder[boardTurnIndex % activeTurnOrder.length]
      : "";
  const nextRoundTeam = (teamId: string) => {
    const order = activeTurnOrder.length ? activeTurnOrder : teams.map(team => team.id);
    return order[(order.indexOf(teamId) + 1) % order.length] ?? "";
  };
  const completeBoardQuestion = (question: Question) => {
    setQuestions(previous => previous.map(item => item.id === question.id ? { ...item, answered: true } : item));
    setTurnState(previous => ({
      ...previous,
      boardIndex: previous.order.length ? (previous.boardIndex + 1) % previous.order.length : 0,
      gameActions: [{
        ...actionStamp(), kind: "round",
        label: `${question.category} · ${question.points} · Question completed`,
        questionId: question.id, boardIndex: previous.boardIndex,
      }, ...(previous.gameActions ?? [])],
    }));
  };
  const paidLyrics = activeQuestion?.type === "lyrics" && activeQuestion.lyricsPlayStyle === "paid-reveals";
  const lyricsTileCount = activeQuestion?.lyricsSegments?.length ?? 0;
  const paidLyricsProgress = paidLyrics ? turnState.lyricsRevealProgress?.[activeQuestion.id] : undefined;
  const getLyricsTeamId = () => {
    if (paidLyrics) {
      const savedTeamId = paidLyricsProgress?.teamId;
      return savedTeamId && teams.some(team => team.id === savedTeamId) ? savedTeamId : getBoardTeamId();
    }
    return activeTurnOrder.length > 0
      ? activeTurnOrder[lyricsTurnIndex % activeTurnOrder.length]
      : "";
  };

  const displayTeamId =
    activeQuestion?.type === "lyrics" ? getLyricsTeamId() : getBoardTeamId();
  const currentTeam = teams.find((t) => t.id === displayTeamId);
  const answeringTeamId =
    activeQuestion?.type === "lyrics"
      ? getLyricsTeamId()
      : lastGuessTeamId || selectedTeamId || getBoardTeamId();
  const answeringTeam = teams.find((t) => t.id === answeringTeamId);
  const currentTeamColor = currentTeam ? getTeamAccent(currentTeam).base : "#c99c4a";
  const currentTeamEmoji = currentTeam?.badgeEmoji || "⭐️";
  const answeringTeamColor = answeringTeam ? getTeamAccent(answeringTeam).base : "#3e7959";
  const answeringTeamEmoji = answeringTeam?.badgeEmoji || "⭐️";

  const visibleLyrics = paidLyrics
    ? Array.from({ length: lyricsTileCount }, (_, index) => paidLyricsProgress?.revealed.includes(index) ?? false)
    : lyricsRevealed;
  const allLyricsRevealed = lyricsTileCount > 0 && visibleLyrics.length === lyricsTileCount && visibleLyrics.every(Boolean);

  const isRedLyric = (idx: number) =>
    activeQuestion?.type === "lyrics" && lyricsPattern.includes(idx);

  useEffect(() => {
    if (slotSpinning) return;
    if (!teams.length) {
      setSlotFaces([]);
      return;
    }
    const orderedTeams =
      activeTurnOrder.length > 0
        ? rotateTeams(orderTeamsById(activeTurnOrder), boardTurnIndex)
        : [...teams];
    setSlotFaces(orderedTeams);
  }, [teams, activeTurnOrder, slotSpinning, orderTeamsById, rotateTeams, boardTurnIndex]);

  useEffect(() => {
    return () => {
      if (slotIntervalRef.current) {
        clearInterval(slotIntervalRef.current);
      }
      if (slotTimeoutRef.current) {
        clearTimeout(slotTimeoutRef.current);
      }
      if (slotSpinStopRef.current) {
        slotSpinStopRef.current();
        slotSpinStopRef.current = null;
      }
    };
  }, []);

  const startTurnOrder = () => {
    if (teams.length === 0 || slotSpinning || slotTimeoutRef.current !== null || activeQuestion) return;
    setSlotSpinning(true);
    if (slotSpinStopRef.current) {
      slotSpinStopRef.current();
      slotSpinStopRef.current = null;
    }
    slotSpinStopRef.current = startSlotSpinLoop();
    const spinDuration = 1800 + Math.random() * 600;
    const tick = setInterval(() => {
      setSlotFaces((prev) => {
        if (!teams.length) return prev;
        return shuffle([...teams]);
      });
    }, 90);
    slotIntervalRef.current = tick;

    if (slotTimeoutRef.current) {
      clearTimeout(slotTimeoutRef.current);
    }
    slotTimeoutRef.current = setTimeout(() => {
      if (slotIntervalRef.current) {
        clearInterval(slotIntervalRef.current);
        slotIntervalRef.current = null;
      }
      const shuffled = redrawTurnOrder(teams.map(team => team.id), boardTurnOrderTeams.map(team => team.id));
      const orderedTeams = orderTeamsById(shuffled);
      setTurnState(previous => ({
        ...previous,
        order: shuffled,
        boardIndex: 0,
        lyricsIndex: 0,
        gameActions: [{
          ...actionStamp(), kind: "draw",
          label: "Draw turn order",
          drawnTeams: orderedTeams.map(({ id, name }) => ({ id, name })),
          order: previous.order, boardIndex: previous.boardIndex, lyricsIndex: previous.lyricsIndex,
        }, ...(previous.gameActions ?? [])],
      }));
      setSelectedTeamId("");
      setSlotFaces(orderedTeams);
      setSlotSpinning(false);
      if (slotSpinStopRef.current) {
        slotSpinStopRef.current();
        slotSpinStopRef.current = null;
      } else {
        stopSlotSpinLoop();
      }
      playSlotResolve();
      slotTimeoutRef.current = null;
    }, spinDuration);
  };

  const requestTurnOrderDraw = () => {
    if (
      activeTurnOrder.length > 0 &&
      answeredQuestionCount > 0 &&
      !window.confirm(
        "Redrawing replaces the current team order and makes the first newly drawn team current. Scores and played questions are unchanged.",
      )
    ) {
      return;
    }
    startTurnOrder();
  };

  const resetOrderingState = () => {
    setOrderingAnchor(null);
    setOrderingQueue([]);
    setOrderingPlaced([]);
    setOrderingItemCount(0);
    setOrderingTeamIndex(0);
    setOrderingOutcomes([]);
    setOrderingScoreResults([]);
  };

  const getActiveOrderingTeamId = () => {
    const orderList =
      turnOrder.length > 0 ? activeTurnOrder : teams.map((t) => t.id);
    if (!orderList.length) return "";
    return orderList[orderingTeamIndex % orderList.length];
  };

  const advanceOrderingTeam = () => {
    const orderList =
      turnOrder.length > 0 ? activeTurnOrder : teams.map((t) => t.id);
    if (!orderList.length) return;
    setOrderingTeamIndex((idx) => (idx + 1) % orderList.length);
  };

  const openQuestion = (question: Question) => {
    if (slotTimeoutRef.current !== null) return;
    if (question.type === "connections") {
      const saved = turnState.connectionsProgress?.[question.id];
      const { columns, rows } = getConnectionsGrid(question.connectionsGrid);
      const progress = saved?.order.length === columns * rows
        ? resumeConnectionsTimer(saved, Date.now())
        : createConnectionsProgress(getBoardTeamId(), Math.random, question.connectionsGrid);
      connectionsProgressRef.current = progress;
      setTurnState(previous => ({ ...previous, connectionsProgress: { ...previous.connectionsProgress, [question.id]: progress } }));
    }
    const storedMcqProgress = turnState.mcqProgress?.[question.id] ?? createMcqProgress();
    const mcqProgress = question.type === "mcq"
      ? prepareMcqProgress(question, storedMcqProgress)
      : storedMcqProgress;
    mcqProgressRef.current = mcqProgress;
    if (question.type === "mcq") {
      setTurnState(previous => ({
        ...previous,
        mcqProgress: { ...previous.mcqProgress, [question.id]: mcqProgress },
      }));
    }
    questionTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setJokerRound(null);
    setJokerProgress(null);
    resetOrderingState();
    let normalized = question;
    if (question.type === "lyrics" && question.lyricsPlayStyle === "paid-reveals") {
      normalized = { ...question, lyricsSegments: question.lyricsSegments?.filter(line => line.trim()) };
      setLyricsPattern([]);
    } else if (question.type === "lyrics") {
      const pattern = generateRedPattern(question.lyricsSegments?.length ?? 0);
      normalized = { ...question, lyricsRedPattern: pattern };
      setLyricsPattern(pattern);
      setTurnState((prev) => ({ ...prev, lyricsIndex: prev.boardIndex }));
    }
    if (question.type === "geoguesser") {
      const duration = question.geoTimerSeconds ?? 10;
      normalized = { ...question, geoTimerSeconds: duration };
      setGeoPotential(question.points ?? 0);
      setGeoCostApplied(false);
    }
    if (question.type === "joker") {
      const count = Math.max(3, Math.min(9, question.jokerCount ?? 5));
      const minVal = Number.isFinite(question.jokerMin) ? Number(question.jokerMin) : 1;
      let maxVal = Number.isFinite(question.jokerMax) ? Number(question.jokerMax) : 9;
      if (minVal >= maxVal) {
        maxVal = minVal + 1;
      }
      playJokerSparkle();
      const maximumReward = Math.max(0, question.points ?? 0);
      const rand = (min: number, max: number) =>
        Math.floor(Math.random() * (max - min + 1)) + min;
      const numbers = Array.from({ length: count }, () => rand(minVal, maxVal));
      const targets = numbers.map((num) => {
        let target = rand(minVal, maxVal);
        let attempts = 0;
        while (target === num && attempts < 10) {
          target = rand(minVal, maxVal);
          attempts += 1;
        }
        if (target === num) {
          target = num === maxVal ? num - 1 : num + 1;
        }
        return target;
      });
      const correctDirs = targets.map((target, idx) =>
        target > numbers[idx] ? "above" : "below",
      );
      const jokerIndex = Math.floor(Math.random() * numbers.length);
      const jokerPosition = Math.random() < 0.5 ? "above" : "below";
      setJokerRound({
        numbers,
        targets,
        correctDirs,
        jokerIndex,
        jokerPosition,
      });
      setJokerProgress({
        currentIndex: 0,
        results: new Array(numbers.length).fill("pending"),
        level: 1,
        score: getJokerLevelPoints(maximumReward, 1),
        finished: false,
        chosenPositions: new Array(numbers.length).fill(null),
      });
    }
    if (question.type === "timeline" || question.type === "sort") {
      setOrderingTeamIndex(activeTurnOrder.length ? boardTurnIndex % activeTurnOrder.length : 0);
      if (question.type === "sort") {
        const cards = shuffle(getSortCards(question));
        const anchor = cards.find((card) => card.revealedText === question.sortStartingItem) ?? cards[0];
        setOrderingAnchor(anchor ?? null);
        const playableCards = cards.filter((card) => card !== anchor);
        setOrderingQueue(playableCards);
        setOrderingItemCount(playableCards.length);
      } else {
        const { anchor, cards } = getTimelineRound(question);
        setOrderingAnchor(anchor);
        setOrderingQueue(shuffle(cards));
        setOrderingItemCount(cards.length);
      }
      const orderingTeamOrder = activeTurnOrder.length > 0
        ? activeTurnOrder
        : teams.map((team) => team.id);
      setOrderingScoreResults(orderingTeamOrder.flatMap((teamId) => {
        const team = teams.find((candidate) => candidate.id === teamId);
        if (!team) return [];
        return [{
          teamId: team.id,
          teamName: team.name,
          teamColor: getTeamAccent(team).base,
          teamEmoji: team.badgeEmoji,
          correctCount: 0,
          wrongCount: 0,
          points: 0,
        }];
      }));
      const boardId =
        activeTurnOrder.length > 0
          ? activeTurnOrder[boardTurnIndex % activeTurnOrder.length]
          : teams[0]?.id ?? "";
      setSelectedTeamId(boardId);
    }
    if (question.type === "audio") {
      const duration = Math.max(1, question.audioStopSeconds ?? 10);
      normalized = { ...question, audioStopSeconds: duration };
    }
    markingQuestionRef.current = null;
    setActiveQuestion(normalized);
    setShowAnswer(false);
    setGeoTimerUsed(false);
    setGeoCountdown(null);
    setMapLocked(true);
    if (normalized.type === "lyrics") {
      const len = normalized.lyricsSegments?.length ?? 0;
      setLyricsRevealed(new Array(len).fill(false));
      const boardId =
        activeTurnOrder.length > 0
          ? activeTurnOrder[boardTurnIndex % activeTurnOrder.length]
          : "";
      setSelectedTeamId(boardId);
    } else {
      setLyricsRevealed([]);
      const boardId =
        activeTurnOrder.length > 0
          ? activeTurnOrder[boardTurnIndex % activeTurnOrder.length]
          : "";
      setSelectedTeamId(boardId);
    }
  };

  const dismissQuestion = (finalized = false) => {
    if (activeQuestion?.type === "connections" && connectionsProgressRef.current) {
      const progress = connectionsProgressRef.current;
      connectionsProgressRef.current = null;
      setConnectionsTeamChanged(false);
      if (!progress.finished) {
        const questionId = activeQuestion.id;
        setTurnState(previous => {
          const connectionsProgress = { ...previous.connectionsProgress };
          delete connectionsProgress[questionId];
          return {
            ...previous,
            connectionsProgress,
          };
        });
        if (Object.keys(progress.pointsByTeam).length) {
          setTeams(previous => previous.map(team => {
            const points = progress.pointsByTeam[team.id];
            return points ? { ...team, score: team.score - points } : team;
          }));
          setScoreHistory(previous => previous.filter(entry =>
            entry.questionId !== questionId || !entry.reason.endsWith(CONNECTIONS_GROUP_SCORE)));
        }
      }
    }
    if (activeQuestion?.type === "imageReveal" && !activeQuestion.answered && !finalized) {
      const questionId = activeQuestion.id;
      setTurnState(previous => {
        const progress = { ...previous.imageRevealProgress };
        delete progress[questionId];
        return { ...previous, imageRevealProgress: progress };
      });
    }
    mcqProgressRef.current = createMcqProgress();
    setActiveQuestion(null);
    setShowAnswer(false);
    setSelectedTeamId("");
    setLyricsRevealed([]);
    setLastGuessTeamId("");
    setMapLocked(true);
    setLyricsPattern([]);
    setGeoCountdown(null);
    setGeoTimerUsed(false);
    setGeoPotential(0);
    setGeoCostApplied(false);
    setJokerRound(null);
    setJokerProgress(null);
    setShowJokerConfetti(false);
    resetOrderingState();
  };
  const closeModal = () => dismissQuestion();

  useEffect(() => {
    if (!activeQuestion || !gameModalRef.current) return;
    const dialog = gameModalRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => dialog.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dialog.querySelector<HTMLButtonElement>(".game-modal-close")?.click();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )).filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      requestAnimationFrame(() => questionTriggerRef.current?.focus());
    };
  }, [activeQuestion]);

  const revealPaidLyrics = (indexes: number[]) => {
    if (!activeQuestion || !paidLyrics || showAnswer) return;
    const questionId = activeQuestion.id;
    const teamId = getLyricsTeamId();
    if (!teamId) return;
    setTurnState(previous => {
      const saved = previous.lyricsRevealProgress?.[questionId];
      const revealed = [...new Set([...(saved?.revealed ?? []), ...indexes])];
      if (revealed.length === saved?.revealed.length) return previous;
      return {
        ...previous,
        lyricsRevealProgress: { ...previous.lyricsRevealProgress, [questionId]: { teamId, revealed } },
      };
    });
  };

  const handleRevealLine = (idx: number) => {
    if (paidLyrics) {
      revealPaidLyrics([idx]);
      return;
    }
    setLyricsRevealed((prev) => {
      if (prev[idx]) return prev;
      const next = [...prev];
      next[idx] = true;
      return next;
    });
    const guessTeamId =
      activeTurnOrder.length > 0
        ? activeTurnOrder[lyricsTurnIndex % activeTurnOrder.length]
        : selectedTeamId;
    if (guessTeamId) {
      setLastGuessTeamId(guessTeamId);
      setSelectedTeamId(guessTeamId);
    }
    if (isRedLyric(idx)) {
      playSadBlip();
      advanceLyrics();
    }
  };

  const handleLyricsNextTeam = () => {
    if (!activeQuestion || activeQuestion.type !== "lyrics") return;
    playSadBlip();
    advanceLyrics();
  };

  useEffect(() => {
    if (!activeQuestion || activeQuestion.type !== "geoguesser") return;
    if (showAnswer) return;
    if (mapLocked || geoCountdown === null) return;
    if (geoCountdown <= 3 && geoCountdown > 0) {
      playCountdownBeep(780 + geoCountdown * 80);
    }
    if (geoCountdown <= 0) return;
    const id = setTimeout(() => {
      setGeoCountdown((prev) => (prev !== null ? prev - 1 : prev));
    }, 1000);
    return () => clearTimeout(id);
  }, [geoCountdown, mapLocked, activeQuestion, playCountdownBeep, showAnswer]);

  useEffect(() => {
    if (!activeQuestion || activeQuestion.type !== "geoguesser") return;
    if (mapLocked || showAnswer) return;
    if (geoCountdown === 0) {
      playFinalAlarm();
    }
    if (geoCountdown === 0) {
      setMapLocked(true);
      setGeoCountdown(null);
    }
  }, [geoCountdown, mapLocked, activeQuestion, playFinalAlarm, showAnswer]);

  useEffect(() => {
    // reset tracking when question changes
    setGeoTimerUsed(false);
    setGeoCountdown(null);
    setMapLocked(true);
  }, [activeQuestion?.id]);

  useEffect(() => {
    if (activeQuestion?.type === "geoguesser" && showAnswer) {
      setGeoCountdown(null);
      setMapLocked(true);
    }
    prevAnsweringTeamRef.current = answeringTeamId ?? null;
  }, [answeringTeamId, activeQuestion?.id, activeQuestion?.type, showAnswer]);

  useEffect(() => {
    if (activeQuestion) return;
    if (activeHostMessage) return;
    if (showFinalLeaderboard) return;
    if (finalLeaderboardShown) return;
    if (questions.length === 0) return;
    const playable = questions.filter(isQuestionReady);
    const allAnswered = playable.length > 0 && playable.every((q) => q.answered);
    if (allAnswered) {
      setFinaleRevealed(false);
      setShowFinalLeaderboard(true);
      setFinalLeaderboardShown(true);
    }
  }, [questions, activeQuestion, activeHostMessage, showFinalLeaderboard, finalLeaderboardShown]);

  const toggleGeoLock = () => {
    if (!activeQuestion || activeQuestion.type !== "geoguesser") return;
    if (geoTimerUsed && mapLocked) return;
    if (mapLocked) {
      if (!geoCostApplied) {
        const levels = activeQuestion.geoUnlockLevels === 2 ? 2 : 1;
        setGeoPotential(getGeoExploreValue(
          activeQuestion.points,
          levels,
          questions.map((question) => question.points),
        ));
        setGeoCostApplied(true);
      }
      const duration = Math.max(3, Math.min(90, activeQuestion.geoTimerSeconds ?? 10));
      setGeoTimerUsed(true);
      setGeoCountdown(duration);
      setMapLocked(false);
    } else {
      setMapLocked(true);
      setGeoCountdown(null);
    }
  };

  const applyScoreChange = (
    teamId: string,
    delta: number,
    reason: string,
    questionId?: string,
  ) => {
    if (!teamId || !Number.isFinite(delta) || delta === 0) return;
    const team = teams.find((candidate) => candidate.id === teamId);
    if (!team) return;
    setTeams((previous) =>
      previous.map((candidate) =>
        candidate.id === teamId
          ? { ...candidate, score: candidate.score + delta }
          : candidate,
      ),
    );
    setScoreHistory((previous) => [
      {
        id: makeId("score"),
        teamId,
        teamName: team.name,
        delta,
        reason,
        createdAt: new Date().toISOString(),
        questionId,
      },
      ...previous,
    ]);
  };

  const undoScoreChange = (transactionId: string) => {
    const transaction = scoreHistory.find((entry) => entry.id === transactionId);
    if (!transaction) return;
    setTeams((previous) =>
      previous.map((team) =>
        team.id === transaction.teamId
          ? { ...team, score: team.score - transaction.delta }
          : team,
      ),
    );
    setScoreHistory((previous) =>
      previous.filter((entry) => entry.id !== transactionId),
    );
    setTurnState(previous => ({
      ...previous,
      gameActions: [{
        ...actionStamp(), kind: "note",
        label: "Undid score change", score: transaction,
      }, ...(previous.gameActions ?? [])],
    }));
    const questionId = transaction.questionId;
    if (questionId && transaction.reason.endsWith(CONNECTIONS_GROUP_SCORE)) {
      setTurnState(previous => {
        const progress = previous.connectionsProgress?.[questionId];
        if (!progress || progress.finished) return previous;
        const pointsByTeam = { ...progress.pointsByTeam };
        pointsByTeam[transaction.teamId] = Math.max(0, (pointsByTeam[transaction.teamId] ?? 0) - transaction.delta);
        return { ...previous, connectionsProgress: { ...previous.connectionsProgress, [questionId]: { ...progress, pointsByTeam } } };
      });
    }
  };

  const canUndoGameAction = (action: GameAction) => {
    if (action.undone || action.kind === "note" || activeQuestion || slotSpinning) return false;
    if (action.kind === "round" || action.kind === "draw") return action.id === latestTurnAction?.id;
    if (action.kind === "visibility") return action.id === latestVisibilityAction?.id;
    return true;
  };

  const undoGameAction = (action: GameAction) => {
    if (!canUndoGameAction(action)) return;
    if (action.kind === "round") {
      const scores = scoreHistory.filter(entry => entry.questionId === action.questionId);
      const deltas = new Map<string, number>();
      for (const entry of scores) deltas.set(entry.teamId, (deltas.get(entry.teamId) ?? 0) + entry.delta);
      setTeams(previous => previous.map(team => deltas.has(team.id)
        ? { ...team, score: team.score - (deltas.get(team.id) ?? 0) } : team));
      setScoreHistory(previous => previous.filter(entry => entry.questionId !== action.questionId));
      setQuestions(previous => previous.map(question => question.id === action.questionId
        ? { ...question, answered: false } : question));
      setFinalLeaderboardShown(false);
    }
    setTurnState(previous => {
      const next = {
        ...previous,
        gameActions: (previous.gameActions ?? []).map(entry => entry.id === action.id ? { ...entry, undone: true } : entry),
      };
      switch (action.kind) {
        case "round": {
          const withoutQuestion = <T,>(records?: Record<string, T>) => {
            const remaining = { ...records };
            delete remaining[action.questionId];
            return remaining;
          };
          return {
            ...next, boardIndex: action.boardIndex,
            audioPlaybackCounts: withoutQuestion(next.audioPlaybackCounts),
            audioReplayValues: withoutQuestion(next.audioReplayValues),
            imageRevealProgress: withoutQuestion(next.imageRevealProgress),
            lyricsRevealProgress: withoutQuestion(next.lyricsRevealProgress),
            mcqProgress: withoutQuestion(next.mcqProgress),
            connectionsProgress: withoutQuestion(next.connectionsProgress),
          };
        }
        case "draw":
          return { ...next, order: action.order, boardIndex: action.boardIndex, lyricsIndex: action.lyricsIndex };
        case "category":
          return { ...next, revealedCategories: next.revealedCategories?.filter(category => category !== action.category) };
        case "visibility":
          return { ...next, scoresHidden: action.scoresHidden, hiddenScoreOrder: action.hiddenScoreOrder };
        case "host-message":
          return { ...next, dismissedHostMessageIds: next.dismissedHostMessageIds?.filter(id => id !== action.messageId) };
        case "note":
          return previous;
      }
    });
  };

  const awardTrivia = (marks: TriviaMarks, reviewed: string[], selectedTeamId?: string) => {
    if (!activeQuestion || activeQuestion.type !== "trivia" || activeQuestion.answered ||
      markingQuestionRef.current === activeQuestion.id || !isTriviaReviewed(activeQuestion, reviewed) || !teams.length) return;
    markingQuestionRef.current = activeQuestion.id;
    const triviaTeamIds = getTriviaTeamIds(activeQuestion, teams.map(team => team.id), selectedTeamId);
    const results = getTriviaResults(activeQuestion, triviaTeamIds, marks);
    const createdAt = new Date().toISOString();
    setTeams(previous => previous.map(team => ({
      ...team, score: team.score + (results.find(result => result.teamId === team.id)?.points ?? 0),
    })));
    setScoreHistory(previous => [...results.map(result => ({
      id: makeId("score"), teamId: result.teamId,
      teamName: teams.find(team => team.id === result.teamId)!.name,
      delta: result.points, questionId: activeQuestion.id, createdAt,
      reason: `${activeQuestion.category} · Trivia round · ${result.correct}/${activeQuestion.triviaItems?.length} correct`,
    })), ...previous]);
    if (remainingQuestionCount === 1) {
      setFinaleRevealed(false); setFinaleDrumrollStarted(false);
      setFinaleDrumrollFinished(false); setFinalePodiumRevealCount(0);
    }
    completeBoardQuestion(activeQuestion);
    setLastGuessTeamId("");
    dismissQuestion(true);
  };

  const markAnswered = (isCorrect: boolean, stageResult?: { points: number; distanceKm: number | null }, partialSelection?: PartialCreditSelection) => {
    if (!activeQuestion || activeQuestion.answered || markingQuestionRef.current === activeQuestion.id) return;
    const questionType = activeQuestion.type ?? "standard";
    const basePoints = activeQuestion.points ?? 0;
    const audioPointLimit = questionType === "audio" ? getAudioAvailablePoints(
      basePoints,
      turnState.audioPlaybackCounts?.[activeQuestion.id] ?? 0,
      questions.map((question) => question.points),
      turnState.audioReplayValues?.[activeQuestion.id],
    ) : basePoints;
    const partialAward = partialSelection === undefined ? null : getPartialCreditAward(activeQuestion, partialSelection, audioPointLimit);
    if (partialSelection !== undefined && ((questionType !== "standard" && questionType !== "booby" && questionType !== "audio") || !partialAward)) return;
    const correct = partialAward ? partialAward.points > 0 : isCorrect;
    markingQuestionRef.current = activeQuestion.id;
    if (remainingQuestionCount === 1 && isQuestionReady(activeQuestion) && !activeQuestion.answered) {
      setFinaleRevealed(false);
      setFinaleDrumrollStarted(false);
      setFinaleDrumrollFinished(false);
      setFinalePodiumRevealCount(0);
    }
    const teamIdToScore =
      activeQuestion.type === "lyrics"
        ? getLyricsTeamId()
        : (activeQuestion.type === "imageReveal" ? turnState.imageRevealProgress?.[activeQuestion.id]?.teamId : undefined) || lastGuessTeamId || selectedTeamId || getBoardTeamId();

    if (activeQuestion.type === "booby" && !correct && teamIdToScore) {
      const team = teams.find((candidate) => candidate.id === teamIdToScore);
      if (team) {
        setScoreHistory((previous) => previous.some((entry) => entry.questionId === activeQuestion.id)
          ? previous
          : [{
              id: makeId("score"),
              teamId: team.id,
              teamName: team.name,
              delta: 0,
              reason: `${activeQuestion.category} · ${activeQuestion.points} · Challenge not completed · 0 pts`,
              createdAt: new Date().toISOString(),
              questionId: activeQuestion.id,
            }, ...previous]);
      }
    }

    const rewardPoints = activeQuestion.type === "geoguesser"
      ? stageResult ? Math.max(0, stageResult.points) : Math.max(0, geoPotential)
      : activeQuestion.type === "imageReveal"
        ? turnState.imageRevealProgress?.[activeQuestion.id]?.points ?? basePoints
        : paidLyrics
          ? getTextGridRevealState(activeQuestion, lyricsTileCount, visibleLyrics.filter(Boolean).length).remainingPoints
          : partialAward?.points ?? audioPointLimit;

    if (teamIdToScore && correct && rewardPoints > 0) {
      applyScoreChange(
        teamIdToScore,
        rewardPoints,
        `${activeQuestion.category} · ${activeQuestion.points} · ${partialAward?.reason ?? (stageResult ? `Pin the Globe · ${stageResult.distanceKm === null ? "No pin" : `${stageResult.distanceKm.toFixed(1)} km away`}` : activeQuestion.type === "booby" ? "Challenge completed" : "Correct")}${audioPointLimit < basePoints ? ` after replay (${rewardPoints} awarded)` : ""}`,
        activeQuestion.id,
      );
    }
    if (activeQuestion.type === "geoguesser" && teamIdToScore && (!correct || rewardPoints === 0)) {
      const team = teams.find((candidate) => candidate.id === teamIdToScore);
      if (team) setScoreHistory((previous) => [{
        id: makeId("score"), teamId: team.id, teamName: team.name, delta: 0,
        reason: `${activeQuestion.category} · ${activeQuestion.points} · ${stageResult ? `Pin the Globe · ${stageResult.distanceKm === null ? "No pin" : `${stageResult.distanceKm.toFixed(1)} km away`}` : correct ? "Correct · no points remaining" : "Wrong"} · 0 pts`,
        createdAt: new Date().toISOString(), questionId: activeQuestion.id,
      }, ...previous]);
    }
    completeBoardQuestion(activeQuestion);
    setLastGuessTeamId("");
    dismissQuestion(true);
  };

  const getJokerMaximumReward = () => {
    return Math.max(0, activeQuestion?.points ?? 0);
  };

  const handleJokerGuess = (position: "above" | "below") => {
    if (!activeQuestion || activeQuestion.type !== "joker") return;
    if (!jokerRound || !jokerProgress || jokerProgress.finished) return;
    const step = jokerProgress.currentIndex;
    const total = jokerRound.numbers.length;
    const idx = total - 1 - step; // start from rightmost, move left
    if (idx < 0 || idx >= total) return;

    const nextResults = [...jokerProgress.results];
    const nextChosen = [...jokerProgress.chosenPositions];
    nextChosen[idx] = position;

    const rotate = activeQuestion.jokerRotateOnMiss ?? true;

    if (
      jokerRound.jokerIndex === idx &&
      jokerRound.jokerPosition === position
    ) {
      nextResults[idx] = "joker";
      playBigWin();
      setShowJokerConfetti(true);
      setJokerProgress({
        currentIndex: step + 1,
        results: nextResults,
        level: JOKER_MAX_LEVEL,
        score: getJokerLevelPoints(getJokerMaximumReward(), JOKER_MAX_LEVEL),
        finished: true,
        chosenPositions: nextChosen,
      });
      return;
    }

    const correct = jokerRound.correctDirs[idx] === position;
    nextResults[idx] = correct ? "correct" : "wrong";
    if (correct) {
      playSuccessChime();
    } else {
      playDownbeat();
    }
    const nextLevel = changeJokerLevel(jokerProgress.level, correct);
    const updatedScore = getJokerLevelPoints(getJokerMaximumReward(), nextLevel);
    const nextIndex = step + 1;
    setJokerProgress({
      currentIndex: nextIndex,
      results: nextResults,
      level: nextLevel,
      score: updatedScore,
      finished: nextIndex >= total,
      chosenPositions: nextChosen,
    });

    if (!correct && rotate && nextIndex < total) {
      setSelectedTeamId(nextRoundTeam(answeringTeamId));
    }
  };

  const finishJokerQuestion = () => {
    if (!activeQuestion || activeQuestion.type !== "joker") return;
    if (!jokerProgress || activeQuestion.answered || markingQuestionRef.current === activeQuestion.id) return;
    markingQuestionRef.current = activeQuestion.id;
    const teamId = answeringTeamId;
    if (teamId) {
      applyScoreChange(
        teamId,
        Math.max(0, jokerProgress.score),
        `${activeQuestion.category} · ${jokerProgress.results.includes("joker") ? "Joker found" : "Joker result"}`,
        activeQuestion.id,
      );
    }
    completeBoardQuestion(activeQuestion);
    setLastGuessTeamId("");
    closeModal();
  };

  const handleConnectionsAction = (action: ConnectionsAction) => {
    if (!activeQuestion || activeQuestion.type !== "connections" || activeQuestion.answered || !connectionsProgressRef.current) return;
    const order = activeTurnOrder.length ? activeTurnOrder : teams.map(team => team.id);
    const result = advanceConnections(activeQuestion, connectionsProgressRef.current, action, order, Date.now());
    if (!result) return;
    const { progress, correct, points, awardedTeamId } = result;
    setConnectionsTeamChanged(progress.teamId !== connectionsProgressRef.current.teamId);
    connectionsProgressRef.current = progress;
    if (correct) {
      playSuccessChime();
      applyScoreChange(awardedTeamId, points, `${activeQuestion.category}${CONNECTIONS_GROUP_SCORE}`, activeQuestion.id);
    } else if (action.type === "guess" || action.type === "timeout") playDownbeat();
    setTurnState(previous => ({ ...previous,
      connectionsProgress: { ...previous.connectionsProgress, [activeQuestion.id]: progress },
    }));
    if (progress.finished) {
      if (remainingQuestionCount === 1) {
        setFinaleRevealed(false); setFinaleDrumrollStarted(false);
        setFinaleDrumrollFinished(false); setFinalePodiumRevealCount(0);
      }
      completeBoardQuestion(activeQuestion);
    }
  };

  const handleMcqSelect = (idx: number) => {
    if (!activeQuestion || activeQuestion.type !== "mcq" || activeQuestion.answered) return;
    const currentTeamId = mcqProgressRef.current.teamId || lastGuessTeamId || selectedTeamId || getBoardTeamId();
    if (!teams.some(team => team.id === currentTeamId)) return;
    const result = pickMcqOption(activeQuestion, mcqProgressRef.current, idx, currentTeamId);
    if (!result) return;
    const { progress, correct, points } = result;
    // Update the guard before any state writes so duplicate clicks cannot award twice.
    mcqProgressRef.current = progress;
    if (correct) {
      playSuccessChime();
      applyScoreChange(currentTeamId, points,
        `${activeQuestion.category} · Multiple choice · ${String.fromCharCode(65 + idx)} correct`, activeQuestion.id);
      setLastGuessTeamId(currentTeamId);
    } else {
      playDownbeat();
      if (!progress.finished) {
        progress.teamId = nextRoundTeam(currentTeamId);
        setSelectedTeamId(progress.teamId);
        setLastGuessTeamId("");
      }
    }
    setTurnState(previous => ({ ...previous, mcqProgress: { ...previous.mcqProgress, [activeQuestion.id]: progress } }));
    if (progress.finished) {
      if (remainingQuestionCount === 1) {
        setFinaleRevealed(false); setFinaleDrumrollStarted(false);
        setFinaleDrumrollFinished(false); setFinalePodiumRevealCount(0);
      }
      completeBoardQuestion(activeQuestion);
    }
  };

  const handleOrderingPlace = (slot: OrderingSlot) => {
    if (!activeQuestion || (activeQuestion.type !== "timeline" && activeQuestion.type !== "sort")) return;
    if (markingQuestionRef.current === activeQuestion.id || !orderingAnchor) return;
    const currentTeamId = getActiveOrderingTeamId();
    const current = orderingQueue[0];
    if (!current || !currentTeamId) return;

    const positions = [orderingAnchor, ...orderingPlaced].map((card) => card.position).sort((a, b) => a - b);
    const correct = isOrderingPlacementCorrect(positions, current.position, slot);
    const rotateOnMiss = (activeQuestion.type === "sort"
      ? activeQuestion.sortRotateOnMiss
      : activeQuestion.timelineRotateOnMiss) ?? true;
    const remaining = advanceTimelineQueue(orderingQueue, correct, rotateOnMiss);
    if (correct) setOrderingPlaced((prev) => [...prev, current]);

    const outcomesForSettlement = [...orderingOutcomes, { teamId: currentTeamId, correct }];
    const teamOrderForSettlement =
      activeTurnOrder.length > 0 ? activeTurnOrder : teams.map((team) => team.id);
    const allocations = allocateTimelinePoints(
      activeQuestion.points,
      orderingItemCount,
      outcomesForSettlement,
      teamOrderForSettlement,
    );
    const results = allocations.flatMap((allocation) => {
      const team = teams.find((candidate) => candidate.id === allocation.teamId);
      if (!team) return [];
      return [{
        teamId: team.id,
        teamName: team.name,
        teamColor: getTeamAccent(team).base,
        teamEmoji: team.badgeEmoji,
        correctCount: allocation.correctCount,
        wrongCount: allocation.wrongCount,
        points: allocation.points,
      }];
    });
    setOrderingOutcomes(outcomesForSettlement);
    setOrderingScoreResults(results);

    if (correct) {
      playSuccessChime();
    } else {
      playDownbeat();
    }

    setOrderingQueue(remaining);
    if (!correct && remaining.length > 0 && rotateOnMiss) {
      advanceOrderingTeam();
    }

    if (remaining.length === 0) {
      markingQuestionRef.current = activeQuestion.id;
      results.forEach((result) => {
        applyScoreChange(
          result.teamId,
          result.points,
          `${activeQuestion.category} · ${activeQuestion.type === "sort" ? "Sort" : "Timeline"} · ${result.correctCount} correct · ${result.wrongCount} wrong`,
          activeQuestion.id,
        );
      });
      completeBoardQuestion(activeQuestion);
      // Keep the modal open for review.
    }
  };

  const adjustScore = (teamId: string, delta: number, reason = "Host adjustment") => {
    applyScoreChange(teamId, delta, reason);
  };

  const setScore = (teamId: string, value: number) => {
    const team = teams.find((candidate) => candidate.id === teamId);
    if (!team || !Number.isFinite(value)) return;
    applyScoreChange(teamId, value - team.score, "Host set score directly");
  };

  const renderModal = () => {
    if (!activeQuestion) return null;
    const modalQuestion = activeCategoryConcealed
      ? { ...activeQuestion, category: "" }
      : activeQuestion;
    if (activeQuestion.type === "lyrics") {
      return (
        <LyricsModal
          question={modalQuestion}
          lyricsRevealed={visibleLyrics}
          isRed={isRedLyric}
          onRevealLine={handleRevealLine}
          onRevealAll={() => {
            if (paidLyrics) revealPaidLyrics(Array.from({ length: lyricsTileCount }, (_, index) => index));
            else setLyricsRevealed(new Array(lyricsTileCount).fill(true));
          }}
          allRevealed={allLyricsRevealed}
          onRevealAnswer={() => setShowAnswer(true)}
          showAnswer={showAnswer}
          currentTeamName={currentTeam?.name}
          currentTeamColor={currentTeamColor}
          currentTeamEmoji={currentTeamEmoji}
          answeringTeamName={answeringTeam?.name}
          answeringTeamColor={answeringTeamColor}
          answeringTeamEmoji={answeringTeamEmoji}
          answerVideoUrl={activeQuestion.answerVideoUrl}
          answerVideoAutoplay={activeQuestion.answerVideoAutoplay ?? true}
          onNextTeam={paidLyrics ? undefined : handleLyricsNextTeam}
          onCorrect={() => markAnswered(true)}
          onWrong={() => markAnswered(false)}
          disableActions={!answeringTeam}
        />
      );
    }
    if (activeQuestion.type === "geoguesser") {
      return (
        <GeoguesserModal
          question={modalQuestion}
          boardValues={questions.map((question) => question.points)}
          currentTeamName={currentTeam?.name}
          currentTeamColor={currentTeamColor}
          currentTeamEmoji={currentTeamEmoji}
          answeringTeamColor={answeringTeamColor}
          answeringTeamName={answeringTeam?.name}
          answeringTeamEmoji={answeringTeamEmoji}
          mapLocked={mapLocked}
          onToggleLock={toggleGeoLock}
          onRevealAnswer={() => setShowAnswer(true)}
          showAnswer={showAnswer}
          onCorrect={() => markAnswered(true)}
          onWrong={() => markAnswered(false)}
          disableActions={!answeringTeam}
          countdownSeconds={geoCountdown}
          timerUsed={geoTimerUsed}
          potentialPoints={geoPotential}
          onStageFinish={(points, distanceKm) => markAnswered(points > 0, { points, distanceKm })}
        />
      );
    }
    if (activeQuestion.type === "connections") {
      const progress = turnState.connectionsProgress?.[activeQuestion.id];
      if (!progress) return null;
      return <ConnectionsModal key={activeQuestion.id} question={modalQuestion} progress={progress} teams={teams}
        teamChanged={connectionsTeamChanged} onAction={handleConnectionsAction} onContinue={closeModal} />;
    }
    if (activeQuestion.type === "mcq") {
      const progress = turnState.mcqProgress?.[activeQuestion.id] ?? createMcqProgress();
      const team = teams.find(team => team.id === progress.teamId) ?? answeringTeam ?? currentTeam;
      return <McqModal
        key={activeQuestion.id}
        question={modalQuestion}
        currentTeamName={team?.name}
        currentTeamColor={team ? getTeamAccent(team).base : currentTeamColor}
        currentTeamEmoji={team?.badgeEmoji}
        progress={progress}
        teams={teams}
        onSelect={handleMcqSelect}
        onContinue={closeModal}
        onMediaWidthChange={width => {
          const id = activeQuestion.id;
          setQuestions(previous => previous.map(question => question.id === id ? { ...question, mcqImageWidthPercent: width } : question));
          setActiveQuestion(previous => previous?.id === id ? { ...previous, mcqImageWidthPercent: width } : previous);
        }}
      />;
    }
    if (activeQuestion.type === "joker" && jokerRound && jokerProgress) {
      return (
        <JokerModal
          question={modalQuestion}
          currentTeamName={currentTeam?.name}
          currentTeamColor={currentTeamColor}
          currentTeamEmoji={currentTeamEmoji}
          answeringTeamName={answeringTeam?.name}
          answeringTeamColor={answeringTeamColor}
          answeringTeamEmoji={answeringTeamEmoji}
          round={jokerRound}
          progress={jokerProgress}
          onGuess={handleJokerGuess}
          onFinish={finishJokerQuestion}
          disableActions={!answeringTeam}
          maximumReward={getJokerMaximumReward()}
          rotateInfo={activeQuestion.jokerRotateOnMiss ?? true}
        />
      );
    }
    if ((activeQuestion.type === "timeline" || activeQuestion.type === "sort") && orderingAnchor) {
      const isSort = activeQuestion.type === "sort";
      const orderingTeamId = getActiveOrderingTeamId();
      const orderingTeam = teams.find((team) => team.id === orderingTeamId);
      return (
        <OrderingModal
          category={modalQuestion.category}
          kind={activeQuestion.type}
          anchor={orderingAnchor}
          currentTeamId={orderingTeamId}
          currentTeamName={orderingTeam?.name}
          currentTeamColor={orderingTeam ? getTeamAccent(orderingTeam).base : "#c99c4a"}
          currentTeamEmoji={orderingTeam?.badgeEmoji || "⭐️"}
          queue={orderingQueue}
          placed={orderingPlaced}
          totalCount={orderingItemCount}
          onPlace={handleOrderingPlace}
          lastPlacementCorrect={orderingOutcomes.at(-1)?.correct}
          onClose={closeModal}
          disableActions={!orderingTeamId}
          scoreResults={orderingScoreResults}
          points={activeQuestion.points}
          rotateInfo={(isSort ? activeQuestion.sortRotateOnMiss : activeQuestion.timelineRotateOnMiss) ?? true}
          title={isSort ? activeQuestion.prompt : activeQuestion.timelineTitle}
          isExactDate={activeQuestion.timelinePrecision === "date"}
        />
      );
    }
    if (activeQuestion.type === "trivia") {
      return <TriviaModal key={activeQuestion.id} question={modalQuestion} teams={teams} defaultTeamId={getBoardTeamId()} onAward={awardTrivia} />;
    }
    if (activeQuestion.type === "imageReveal") {
      const questionId = activeQuestion.id;
      const isAreas = activeQuestion.imageRevealStyle === "areas";
      const limitedAreas = isAreas && activeQuestion.imageRevealAreaMode === "limited";
      const savedProgress = turnState.imageRevealProgress?.[questionId] ?? { step: 0, points: activeQuestion.points };
      const progress = isAreas && !limitedAreas ? { ...savedProgress, points: activeQuestion.points } : savedProgress;
      const levels = getImageRevealLevels(activeQuestion.imageRevealLevels);
      const nextStep = Math.min(levels.length - 1, progress.step + 1);
      const boardValues = questions.map(q => q.points);
      const areaRewards = isAreas ? getImageAreaRewards(activeQuestion, boardValues) : [];
      const nextPoints = isAreas ? areaRewards[Math.min(areaRewards.length - 1, progress.revealedAreas?.length ?? 0)] ?? activeQuestion.points
        : Math.min(progress.points, getImageRevealPoints(activeQuestion.points, nextStep, boardValues, activeQuestion.imageRevealCostsPoints ?? true));
      const team = teams.find(t => t.id === (progress.teamId || answeringTeamId));
      return <ImageRevealModal question={modalQuestion} progress={progress} team={team} nextPoints={nextPoints}
        onChooseArea={area => setTurnState(previous => {
          const saved = previous.imageRevealProgress?.[questionId] ?? progress;
          if (!isAreas) return previous;
          const next = chooseImageArea(activeQuestion, saved, area, boardValues, team?.id);
          return next === saved ? previous : { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: next } };
        })}
        onReveal={answerRevealed => setTurnState(previous => {
          const saved = previous.imageRevealProgress?.[questionId] ?? progress;
          if (saved.outcome) return previous;
          return { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: { ...saved, answerRevealed } } };
        })}
        onMore={() => setTurnState(previous => {
          const saved = previous.imageRevealProgress?.[questionId] ?? progress;
          if (saved.outcome) return previous;
          return { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: { ...saved, step: nextStep, points: nextPoints } } };
        })}
        onWrong={() => {
          if (progress.outcome) return;
          if (isAreas && !canGuessImageArea(activeQuestion, progress)) return;
          const rollover = isAreas ? !limitedAreas : activeQuestion.imageRevealRotateOnMiss !== false;
          setTurnState(previous => {
            const saved = previous.imageRevealProgress?.[questionId] ?? progress;
            if (saved.outcome) return previous;
            if (isAreas) {
              const next = missImageArea(activeQuestion, saved);
              return next === saved ? previous : { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: next } };
            }
            return { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: rollover
              ? { ...saved, answerRevealed: false, areaChosenThisTurn: false }
              : { ...saved, answerRevealed: true, outcome: "skipped", teamId: answeringTeamId } } };
          });
          if (!rollover) return;
          setLastGuessTeamId("");
          setSelectedTeamId(nextRoundTeam(answeringTeamId));
        }}
        onResolve={correct => setTurnState(previous => {
          const saved = previous.imageRevealProgress?.[questionId] ?? progress;
          if (saved.outcome || (isAreas && correct && !canGuessImageArea(activeQuestion, saved))) return previous;
          return { ...previous, imageRevealProgress: { ...previous.imageRevealProgress, [questionId]: { ...saved, points: isAreas && !limitedAreas ? activeQuestion.points : saved.points, outcome: correct ? "correct" : "skipped", teamId: saved.teamId ?? answeringTeamId } } };
        })}
        onFinish={() => markAnswered(progress.outcome === "correct")}
      />;
    }
    if (activeQuestion.type === "audio") {
      return (
        <AudioModal
          question={modalQuestion}
          boardValues={questions.map((question) => question.points)}
          recordedPlaybackCount={turnState.audioPlaybackCounts?.[activeQuestion.id] ?? 0}
          lockedReplayValue={turnState.audioReplayValues?.[activeQuestion.id]}
          onPlaybackStarted={(mode, replayValue) => {
            const questionId = activeQuestion.id;
            const targetCount = mode === "replay" ? 2 : 1;
            setTurnState((previous) => ({
              ...previous,
              audioPlaybackCounts: {
                ...previous.audioPlaybackCounts,
                [questionId]: Math.max(previous.audioPlaybackCounts?.[questionId] ?? 0, targetCount),
              },
              audioReplayValues: replayValue === null
                ? previous.audioReplayValues
                : {
                    ...previous.audioReplayValues,
                    [questionId]: previous.audioReplayValues?.[questionId] ?? replayValue,
                  },
            }));
          }}
          currentTeamName={currentTeam?.name}
          currentTeamColor={currentTeamColor}
          currentTeamEmoji={currentTeamEmoji}
          answeringTeamName={answeringTeam?.name}
          answeringTeamColor={answeringTeamColor}
          answeringTeamEmoji={answeringTeamEmoji}
          onRevealAnswer={() => setShowAnswer(true)}
          showAnswer={showAnswer}
          onCorrect={() => markAnswered(true)}
          onWrong={() => markAnswered(false)}
          onMarkAnswers={selection => markAnswered(false, undefined, selection)}
          disableActions={!answeringTeam}
        />
      );
    }
    if (activeQuestion.type === "booby") {
      return (
        <BoobyModal
          key={activeQuestion.id}
          question={modalQuestion}
          showMessage={showAnswer}
          onReveal={() => setShowAnswer(true)}
          onWon={() => markAnswered(true)}
          onLost={() => markAnswered(false)}
          onMarkAnswers={selection => markAnswered(false, undefined, selection)}
          disableActions={!answeringTeam}
          teamName={answeringTeam?.name ?? currentTeam?.name}
          teamColor={answeringTeam ? answeringTeamColor : currentTeamColor}
          teamEmoji={answeringTeam ? answeringTeamEmoji : currentTeamEmoji}
        />
      );
    }
    return (
      <StandardModal
        key={activeQuestion.id}
        question={modalQuestion}
        currentTeamName={currentTeam?.name}
        currentTeamColor={currentTeamColor}
        currentTeamEmoji={currentTeamEmoji}
        answeringTeamName={answeringTeam?.name}
        answeringTeamColor={answeringTeamColor}
        answeringTeamEmoji={answeringTeamEmoji}
        onRevealAnswer={() => setShowAnswer(true)}
        showAnswer={showAnswer}
        onCorrect={() => markAnswered(true)}
        onWrong={() => markAnswered(false)}
        onMarkAnswers={selection => markAnswered(false, undefined, selection)}
        disableActions={!answeringTeam}
      />
    );
  };

  if (!teamPaletteReady || !hostHydrated || !questionsHydrated || !scoresHydrated || !turnHydrated) {
    return (
      <main className="game-page" aria-busy="true">
        <section className="game-board-panel board-viewport-panel game-board-loading">
          <p role="status">Loading game…</p>
        </section>
      </main>
    );
  }

  return (
    <main className="game-page" style={{ display: "grid", gap: "14px" }}>
      <div className="game-stage">
      <section
        className="game-board-panel board-viewport-panel"
        id="game-board-stage"
        style={{ padding: "6px" }}
      >
        <div
          className="game-command-bar"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            marginBottom: "10px",
            flexWrap: "wrap",
          }}
        >
          <div className={`board-progress${boardComplete ? " complete" : ""}`}>
            <div className="board-progress-heading">
              <span>
                {playableQuestionCount === 0
                  ? "Board not ready"
                  : boardComplete
                    ? "Board complete"
                    : "Board progress"}
              </span>
              <span className="board-progress-heading-actions">
                {playableQuestionCount > 0 && boardComplete && <span aria-hidden="true">✓</span>}
                {process.env.NODE_ENV === "development" && (
                  <button
                    className="finale-preview-trigger"
                    type="button"
                    onClick={() => {
                      setIsFinalePreview(true);
                      setFinaleRevealed(false);
                      setFinaleDrumrollStarted(false);
                      setFinaleDrumrollFinished(false);
                      setFinalePodiumRevealCount(0);
                      setShowFinalLeaderboard(true);
                    }}
                  >
                    Preview finale
                  </button>
                )}
              </span>
            </div>
            <div className="board-progress-counts">
              {playableQuestionCount === 0 ? (
                <span className="board-progress-empty">Add questions to begin</span>
              ) : (
                <>
                  <span><strong>{answeredQuestionCount}</strong> played</span>
                  <span aria-hidden="true">·</span>
                  <span><strong>{remainingQuestionCount}</strong> remaining</span>
                </>
              )}
              <button
                type="button"
                className="live-mode-sign"
                aria-label="Live mode"
                aria-pressed={liveMode}
                title={liveMode ? "Turn off Live mode and unlock Questions" : "Turn on Live mode and lock Questions"}
                onClick={toggleLiveMode}
              >
                {liveMode ? "LIVE" : "OFF AIR"}
              </button>
            </div>
            <div
              className="board-progress-track"
              role="progressbar"
              aria-label="Questions played"
              aria-valuemin={0}
              aria-valuemax={playableQuestionCount || 1}
              aria-valuenow={answeredQuestionCount}
              aria-valuetext={
                playableQuestionCount > 0
                  ? `${answeredQuestionCount} of ${playableQuestionCount} questions played`
                  : "No playable questions"
              }
            >
              <span style={{ width: `${boardProgressPercent}%` }} />
            </div>
          </div>
          <div className={`turn-draw${slotSpinning ? " spinning" : ""}${slotCollapsed && !slotSpinning ? " resolved" : ""}`}>
            <div className="turn-draw-copy">
              <span>Turn draw</span>
              <small>{slotSpinning ? "Drawing…" : slotCollapsed ? "On the board" : "Pick the opening team"}</small>
            </div>
            <div className="turn-reel" aria-live="off">
              {teams.length === 0 ? (
                <span className="turn-reel-empty">Add teams</span>
              ) : slotCollapsed && !slotSpinning ? (
                <TurnOrderRail teams={boardTurnOrderTeams} />
              ) : (
                <div className="turn-reel-window" aria-label="Teams in the turn draw">
                  {(slotSpinning && slotFaces.length > 0 ? slotFaces : teams).map((team, idx) => {
                    const accent = team ? getTeamAccent(team) : undefined;
                    return (
                      <div
                        className="turn-reel-token team-identity-surface"
                        key={team?.id ?? `slot-${idx}`}
                        data-emoji-surface={accent?.emojiSurface}
                        style={{
                          "--token-base": accent?.base ?? "#c99c4a",
                          "--token-color": accent?.onLight ?? "#76531a",
                          "--token-glow": accent?.glow ?? "#ead08d",
                          "--token-tint": accent?.tint ?? "#f8e9c7",
                          "--reel-delay": `${idx * 45}ms`,
                        } as React.CSSProperties}
                      >
                        <span className="turn-reel-token-emoji team-identity-emoji">
                          <span aria-hidden><TeamEmoji emoji={team?.badgeEmoji ?? "❔"} color={accent?.base} /></span>
                        </span>
                        <span className="turn-reel-token-name">{team?.name ?? "Team"}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              className="turn-spin-button"
              type="button"
              onClick={requestTurnOrderDraw}
              disabled={slotSpinning || teams.length === 0}
              data-roster-changed={turnOrderRosterChanged || undefined}
              title={turnOrderRosterChanged ? "Team list changed — redraw to include everyone" : undefined}
            >
              <span aria-hidden>{slotSpinning ? "•••" : "✦"}</span>
              {slotSpinning ? "Drawing" : activeTurnOrder.length ? "Redraw" : "Spin"}
            </button>
          </div>
        </div>

        {categories.length === 0 ? (
          <div className="card" style={{ padding: "16px", color: "var(--muted)" }}>
            Add categories and questions first in the config pages.
          </div>
        ) : (
          <>
          <div className="board-viewport-frame">
            <div className="board-viewport-grid" inert={slotSpinning || !activeTurnOrder.length || undefined} aria-hidden={!activeTurnOrder.length || undefined}>
              <BoardGrid
                categories={categories}
                questions={visibleQuestions}
                teams={teams}
                scoreHistory={scoreHistory}
                concealCategoryHeaders={settings.hideCategoryHeadersAtStart !== false}
                revealedCategories={revealedCategories}
                onRevealCategory={(category) =>
                  setTurnState((previous) => previous.revealedCategories?.includes(category) ? previous : ({
                    ...previous,
                    revealedCategories: [...(previous.revealedCategories ?? []), category],
                    gameActions: [{
                      ...actionStamp(), kind: "category", category, label: `Revealed category · ${category}`,
                    }, ...(previous.gameActions ?? [])],
                  }))
                }
                onOpen={openQuestion}
                scoresHidden={scoresHidden}
              />
            </div>
            {!activeTurnOrder.length && (
              <div className="board-opening-slate">
                <span className="board-opening-kicker">Tonight&apos;s quiz</span>
                <h2>{settings.quizTitle || DEFAULT_SETTINGS.quizTitle}</h2>
                <p>Draw the opening team to unlock the board.</p>
                <button className="button primary" onClick={startTurnOrder} disabled={slotSpinning || teams.length === 0}>
                  {slotSpinning ? "Drawing the turn…" : "Spin to begin"}
                </button>
              </div>
            )}
          </div>
          </>
        )}
      </section>

      <div className="game-leaderboard-panel" id="game-podium">
        <Leaderboard
          teams={scoresHidden ? hiddenScoreTeams : sortedTeams}
          hostProfile={hostProfile}
          onAdjust={adjustScore}
          onSet={setScore}
          history={scoreHistory}
          onUndo={undoScoreChange}
          actions={gameActions}
          canUndoAction={canUndoGameAction}
          onUndoAction={undoGameAction}
          compact
          currentTeamId={currentTeam?.id}
          scoresHidden={scoresHidden}
          onToggleScores={() => setTurnState(previous => ({
            ...previous,
            scoresHidden: !previous.scoresHidden,
            hiddenScoreOrder: previous.scoresHidden ? [] : redrawTurnOrder(
              teams.map(team => team.id), sortedTeams.map(team => team.id),
            ),
            gameActions: [{
              ...actionStamp(), kind: "visibility",
              label: previous.scoresHidden ? "Revealed scores" : "Hid scores",
              scoresHidden: previous.scoresHidden ?? false, hiddenScoreOrder: previous.hiddenScoreOrder ?? [],
            }, ...(previous.gameActions ?? [])],
          }))}
        />
      </div>
      </div>
      {boardComplete && finalLeaderboardShown && !showFinalLeaderboard && (
        <div style={{ display: "flex", justifyContent: "center" }}>
          <button
            className="button primary"
            onClick={() => {
              setFinalePodiumRevealCount(getFinaleRevealPlan(sortedTeams).steps.length);
              setFinaleRevealed(true);
              setShowFinalLeaderboard(true);
            }}
            style={{ marginTop: "-6px" }}
          >
            Show podium again
          </button>
        </div>
      )}

      {activeQuestion && (
        <div
          className={`game-modal-overlay${activeQuestionSpent ? " is-dismissible" : ""}`}
          onClick={activeQuestionSpent ? closeModal : undefined}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
            justifyContent: "center",
            alignItems: "flex-start",
            zIndex: 20,
            padding: "24px 20px 48px",
            pointerEvents: "auto",
            overflowY: "auto",
          }}
        >
          {showJokerConfetti && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                pointerEvents: "none",
                zIndex: 25,
              }}
              aria-hidden
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "radial-gradient(circle at 20% 20%, rgba(255,255,255,0.16), transparent 30%), radial-gradient(circle at 80% 30%, rgba(255,255,255,0.2), transparent 30%), radial-gradient(circle at 50% 60%, rgba(255,215,0,0.25), transparent 30%)",
                  animation: "joker-confetti 1.2s ease-out forwards",
                }}
              />
            </div>
          )}
          <div
            className={`game-modal-shell type-${activeQuestion.type ?? "standard"}${activeQuestion.type === "timeline" || activeQuestion.type === "sort" ? " ordering-modal-shell" : ""}`}
            ref={gameModalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={activeQuestion.type === "booby" && showAnswer
              ? `${activeCategoryConcealed ? "Hidden category" : activeQuestion.category}, challenge, ${activeQuestion.points} points at stake`
              : `${activeCategoryConcealed ? "Hidden category" : activeQuestion.category}, ${activeQuestion.points} point question`}
            style={{
              position: "relative",
              width: "min(900px, 100%)",
              perspective: "1200px",
              marginTop: "12px",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderModal()}
            <button
              className="game-modal-close"
              onClick={closeModal}
              style={{
                position: "absolute",
                top: "-10px",
                right: "-10px",
                borderRadius: "50%",
                width: "38px",
                height: "38px",
                border: "1px solid rgba(255,255,255,0.3)",
                background: "rgba(0,0,0,0.6)",
                color: "#fff",
                fontWeight: 800,
                cursor: "pointer",
              }}
              aria-label="Close modal"
            >
              ×
            </button>
          </div>
        </div>
      )}
      {showFinalLeaderboard && (
        <FinalCelebration
          teams={sortedTeams}
          preview={isFinalePreview}
          revealed={finaleRevealed}
          drumrollStarted={finaleDrumrollStarted}
          drumrollSeconds={4}
          stagedReveal={stagedPodiumReveal}
          revealedPlaceCount={finalePodiumRevealCount}
          onStartDrumroll={() => {
            if (finaleDrumrollStarted) return;
            setFinaleDrumrollStarted(true);
            setFinaleDrumrollFinished(false);
            startFinaleDrumroll(() => setFinaleDrumrollFinished(true));
          }}
          onReveal={() => {
            stopFinaleDrumroll();
            setFinaleDrumrollStarted(false);
            setFinaleDrumrollFinished(true);
            if (stagedPodiumReveal) {
              setFinalePodiumRevealCount(0);
            } else {
              setFinalePodiumRevealCount(getFinaleRevealPlan(sortedTeams).steps.length);
              if (finaleSoundtrack.status !== "error") finaleSoundtrack.requestPlay();
            }
            setFinaleRevealed(true);
          }}
          onRevealNextPlace={() => {
            stopFinaleDrumroll();
            const steps = getFinaleRevealPlan(sortedTeams).steps;
            const nextStep = steps[finalePodiumRevealCount];
            if (!nextStep) return;
            const nextRevealCount = finalePodiumRevealCount + 1;
            if (nextStep.final) {
              setFinalePodiumRevealCount(nextRevealCount);
              if (finaleSoundtrack.status !== "error") finaleSoundtrack.requestPlay();
              return;
            }
            playPodiumReveal(nextStep.ranks.includes(2) ? 2 : nextStep.ranks.includes(3) ? 3 : 4);
            setFinalePodiumRevealCount(nextRevealCount);
          }}
          onRevealCueStart={() => startFinaleDrumroll()}
          onRevealCueStop={stopFinaleDrumroll}
          music={{
            configured: finaleSoundtrack.configured,
            status: finaleSoundtrack.status,
            remaining: finaleSoundtrack.remaining,
            message: finaleSoundtrack.message,
            onStart: finaleSoundtrack.requestPlay,
          }}
          onClose={closeFinalLeaderboard}
        />
      )}
      {activeHostMessage && activeHostMessageResolution && !activeQuestion && !showFinalLeaderboard && (
        <HostMessageOverlay
          key={activeHostMessage.id}
          message={activeHostMessage}
          resolution={activeHostMessageResolution}
          teams={teams}
          answeredQuestionCount={answeredQuestionCount}
          playableQuestionCount={playableQuestionCount}
          onResolutionChange={(resolution) => {
            setTurnState((previous) => ({
              ...previous,
              resolvedHostMessages: {
                ...(previous.resolvedHostMessages ?? {}),
                [activeHostMessage.id]: resolution,
              },
            }));
          }}
          onDismiss={() => {
            setTurnState((previous) => previous.dismissedHostMessageIds?.includes(activeHostMessage.id) ? previous : ({
              ...previous,
              dismissedHostMessageIds: [...(previous.dismissedHostMessageIds ?? []), activeHostMessage.id],
              gameActions: [{
                ...actionStamp(), kind: "host-message", messageId: activeHostMessage.id,
                label: `Dismissed host message · after ${activeHostMessage.afterQuestionCount} questions`,
              }, ...(previous.gameActions ?? [])],
            }));
          }}
        />
      )}
      <div className="finale-soundtrack-player" aria-hidden="true">
        <div ref={finaleSoundtrack.playerHostRef} />
      </div>
      <style jsx global>{`
        .flip-inner.flipped {
          transform: rotateY(180deg);
        }
        @keyframes giggle {
          0% {
            transform: translateY(0) rotate(0deg);
          }
          20% {
            transform: translateY(-2px) rotate(-1deg);
          }
          40% {
            transform: translateY(2px) rotate(1deg);
          }
          60% {
            transform: translateY(-3px) rotate(-1.5deg);
          }
          80% {
            transform: translateY(1px) rotate(1deg);
          }
          100% {
            transform: translateY(0) rotate(0deg);
          }
        }
        .lyrics-tile {
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .lyrics-tile.concealed:hover {
          animation: giggle 0.7s ease-in-out infinite;
          box-shadow: 0 8px 18px rgba(0, 0, 0, 0.25);
        }
        @keyframes boom {
          0% {
            transform: scale(1);
            box-shadow: 0 0 0 rgba(255, 255, 255, 0.4);
          }
          30% {
            transform: scale(1.08);
            box-shadow: 0 0 30px rgba(255, 255, 255, 0.4);
          }
          60% {
            transform: scale(0.96);
            box-shadow: 0 0 18px rgba(255, 255, 255, 0.2);
          }
          100% {
            transform: scale(1);
            box-shadow: 0 0 0 rgba(255, 255, 255, 0);
          }
        }
        @keyframes vizPulse {
          0% { transform: scaleY(1); }
          40% { transform: scaleY(1.6); }
          70% { transform: scaleY(0.7); }
          100% { transform: scaleY(1); }
        }
        @keyframes pulse-ring {
          0% {
            box-shadow: 0 0 0 0 rgba(129, 230, 217, 0.4);
          }
          70% {
            box-shadow: 0 0 0 12px rgba(129, 230, 217, 0);
          }
          100% {
            box-shadow: 0 0 0 0 rgba(129, 230, 217, 0);
          }
        }
        @keyframes joker-confetti {
          0% {
            opacity: 1;
            transform: scale(1);
          }
          70% {
            opacity: 0.8;
            transform: scale(1.08);
          }
          100% {
            opacity: 0;
            transform: scale(1.16);
          }
        }
      `}</style>
    </main>
  );

  function closeFinalLeaderboard() {
    stopFinaleDrumroll();
    finaleSoundtrack.stop();
    setFinaleRevealed(false);
    setFinaleDrumrollStarted(false);
    setFinaleDrumrollFinished(false);
    setFinalePodiumRevealCount(0);
    setShowFinalLeaderboard(false);
    if (isFinalePreview) {
      setIsFinalePreview(false);
      return;
    }
    setFinalLeaderboardShown(true);
  }
}

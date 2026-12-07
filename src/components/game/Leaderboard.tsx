'use client';

import { TeamEmoji } from "./TeamEmoji";
import { TeamPill } from "./TeamPill";
import { PlayerPill } from "./PlayerPill";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { GameAction, HostProfile, PlayerBondKind, ScoreTransaction, Team } from "@/lib/types";
import { getTeamAccent, getTeamMarker } from "@/lib/teamPresentation";
import { normalizePlayerBondKind } from "@/lib/playerBonds";
import { createPortal, flushSync } from "react-dom";
import { getGestureShape, trackPocketShake, type GesturePoint, type PocketShake } from "@/lib/pocketShake";
import pocketStyles from "./PocketSpill.module.css";
import { HOST_HOME_ID, HOST_PROFILE_ID } from "@/lib/hostProfile";

type Props = {
  teams: Team[];
  hostProfile?: HostProfile;
  onAdjust: (teamId: string, delta: number, reason?: string) => void;
  onSet: (teamId: string, value: number) => void;
  history?: ScoreTransaction[];
  onUndo?: (transactionId: string) => void;
  actions?: GameAction[];
  canUndoAction?: (action: GameAction) => boolean;
  onUndoAction?: (action: GameAction) => void;
  compact?: boolean;
  currentTeamId?: string;
  scoresHidden?: boolean;
  onToggleScores?: () => void;
};

const DRAW_LABEL = "Draw turn order";

function getDrawnTeams(action: Extract<GameAction, { kind: "draw" }>): { id?: string; name: string }[] {
  if (action.drawnTeams?.length) return action.drawnTeams;
  const prefix = `${DRAW_LABEL} · `;
  if (!action.label.startsWith(prefix)) return [];
  return action.label.slice(prefix.length).split(" → ").filter(Boolean).map(name => ({ name }));
}

function getUndoneScore(action: Extract<GameAction, { kind: "note" }>): {
  teamId?: string; teamName: string; delta: number; reason: string;
} | undefined {
  if (action.score) return action.score;
  const match = /^Undid score change for (.+?) · ([+−-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?) pts · ([\s\S]+)$/i.exec(action.label);
  if (!match) return undefined;
  const [, teamName, amount, reason] = match;
  return { teamName, delta: Number(amount.replace("−", "-")), reason };
}

type ActiveDrag = {
  playerId: string;
  homeTeamId: string;
  pointerId: number;
  element: HTMLLIElement;
  startX: number;
  startY: number;
  scrollAnchor: HTMLElement;
  anchorX: number;
  anchorY: number;
  scrollX: number;
  scrollY: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  lastMoveAt: number;
  velocityX: number;
  velocityY: number;
  lastOrbitAngle: number | null;
  lastOrbitX: number;
  lastOrbitY: number;
  orbitDistance: number;
  orbitPoints: GesturePoint[];
  orbitAngle: number;
  isDizzy: boolean;
  shake: PocketShake | null;
  pocketSpilled: boolean;
  pocketTimer: number | null;
  origin: DOMRect;
  teammateRects: Map<string, { rect: DOMRect; index: number; teamId: string }>;
  collisions: Set<string>;
  removeListeners: () => void;
};

type TeamEffectKind = "beer" | "snow" | "confetti";
type PlayerEncounterKind = PlayerBondKind | "high-five";

const playgroundProps: Array<{ kind: TeamEffectKind; emoji: string; label: string }> = [
  { kind: "beer", emoji: "🍺", label: "Beer shower" },
  { kind: "snow", emoji: "❄️", label: "Snow flurry" },
  { kind: "confetti", emoji: "🎉", label: "Party burst" },
];

const playerTemperaments = ["bouncy", "cool", "shy", "dramatic"] as const;
const neutralMoods = ["🙂", "😌", "😐", "🤔", "🤓", "🧐", "😶", "😙", "🙃", "😴", "😊", "😗"] as const;
const scoreSuspenseMoods = ["😰", "😬", "🫣", "🤯", "😵‍💫", "😱", "🤞", "😶‍🌫️", "🫨", "😳", "🥶", "😈"] as const;
const PLAYER_LAUNCH_SPEED_THRESHOLD = 0.9;
const PLAYER_DROP_HEIGHT_THRESHOLD = 24;
const PLAYER_RELEASE_VELOCITY_DECAY_MS = 140;
const pocketContents = [["🪙", "💵", "🪙"], ["🧦", "🩲", "🧦"], ["🧻", "🧻", "🧻"], ["🦆", "🦆", "🦆"]];
type PocketParticle = { id: number; playerId: string; emoji: string; x: number; y: number; drift: number; turn: number };

const bondVisuals: Record<PlayerEncounterKind, { moods: readonly [string, string]; particles: readonly string[] }> = {
  sweethearts: { moods: ["😚", "🥰"], particles: ["💕", "❤️", "💖", "💗", "🫶", "💘", "❤️"] },
  engaged: { moods: ["😇", "😍"], particles: ["🍾", "🥂", "✨", "💍", "🥂", "🍾", "✨"] },
  married: { moods: ["🤗", "🥰"], particles: ["🥂", "💍", "💐", "🤍", "💝", "🥂", "💐"] },
  parents: { moods: ["🥹", "😴"], particles: ["👶", "🍼", "🧸", "💩", "👶", "🍼", "💛"] },
  "drinking-buddies": { moods: ["🥴", "🤪"], particles: ["🍻", "🍺", "🥂", "🍾", "🍻", "🍺", "🥂"] },
  "high-five": { moods: ["🙌", "🙌"], particles: ["✨", "✋", "💫", "🙌", "✨", "✋", "💥"] },
};

const getNeutralMood = (playerId: string) => {
  let hash = 2166136261;
  for (let index = 0; index < playerId.length; index += 1) {
    hash = Math.imul(hash ^ playerId.charCodeAt(index), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  return neutralMoods[(hash >>> 0) % neutralMoods.length];
};

const getScoreSuspenseMood = (playerId: string) => {
  let hash = 5381;
  for (let index = 0; index < playerId.length; index += 1) {
    hash = Math.imul(hash, 33) ^ playerId.charCodeAt(index);
  }
  hash ^= hash >>> 15;
  return scoreSuspenseMoods[(hash >>> 0) % scoreSuspenseMoods.length];
};

const getPlayerTemperament = (playerId: string) => {
  let hash = 0;
  for (let index = 0; index < playerId.length; index += 1) {
    hash = (hash * 31 + playerId.charCodeAt(index)) | 0;
  }
  return playerTemperaments[Math.abs(hash) % playerTemperaments.length];
};

export function Leaderboard({ teams, hostProfile, onAdjust, onSet, history = [], onUndo, actions = [], canUndoAction, onUndoAction, compact = false, currentTeamId, scoresHidden = false, onToggleScores }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const [heldStandings, setHeldStandings] = useState<Pick<Team, "id" | "score">[] | null>(null);
  const releaseOrder = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (releaseOrder.current !== null) clearTimeout(releaseOrder.current);
  }, []);
  const holdOrder = () => {
    setHeldStandings(previous => previous ?? teams.map(({ id, score }) => ({ id, score })));
    if (releaseOrder.current !== null) clearTimeout(releaseOrder.current);
    releaseOrder.current = setTimeout(() => setHeldStandings(null), 900);
  };
  const standings = heldStandings && !scoresHidden ? heldStandings : teams;
  const orderedTeams = standings !== teams
    ? [...teams].sort((left, right) => standings.findIndex(team => team.id === left.id) - standings.findIndex(team => team.id === right.id))
    : teams;
  const historyEntries = showHistory && !scoresHidden
    ? [...history, ...actions].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    : [];
  const historyTeamPill = (name: string, id?: string) => {
    const team = id ? teams.find(candidate => candidate.id === id) : teams.find(candidate => candidate.name === name);
    return <TeamPill name={name} color={team ? getTeamAccent(team).base : undefined}
      emoji={team ? getTeamMarker(team) : undefined} />;
  };
  const [toyDrag, setToyDrag] = useState<{ kind: TeamEffectKind; emoji: string; x: number; y: number; targetTeamId?: string } | null>(null);
  const [draggedPlayerId, setDraggedPlayerId] = useState<string | null>(null);
  const [angryPlayers, setAngryPlayers] = useState<Record<string, number>>({});
  const [travelMoods, setTravelMoods] = useState<Record<string, "nervous" | "dizzy" | "visiting" | "exhausted">>({});
  const playerElements = useRef(new Map<string, HTMLLIElement>());
  const activeDrag = useRef<ActiveDrag | null>(null);
  const angerTimers = useRef(new Map<string, number>());
  const returnAnimations = useRef(new Map<string, Animation>());
  const lineupAnimations = useRef(new Map<string, Animation>());
  const returnMoodTimers = useRef(new Map<string, number>());
  const [teamEffects, setTeamEffects] = useState<Record<string, { kind: TeamEffectKind; epoch: number; particleCount: number }>>({});
  const teamEffectTimers = useRef(new Map<string, number>());
  const effectEpoch = useRef(0);
  const toyDragCleanup = useRef<(() => void) | null>(null);
  const [teamVisits, setTeamVisits] = useState<Record<string, { visitorId: string; epoch: number }>>({});
  const visitTimers = useRef(new Map<string, number>());
  const teamElements = useRef(new Map<string, HTMLDivElement>());
  const hostBoothElement = useRef<HTMLDivElement | null>(null);
  const playerHomeElements = useRef(new Map<string, HTMLLIElement>());
  const playerHomeWidths = useRef(new Map<string, number>());
  const [returningGuest, setReturningGuest] = useState<{ playerId: string; width: number } | null>(null);
  const [hostGuestId, setHostGuestId] = useState<string | null>(null);
  const [hostPlayerList, setHostPlayerList] = useState<HTMLUListElement | null>(null);
  const hostGuest = teams.flatMap(team => team.players).find(player => player.id === hostGuestId && player.name.trim());
  const [bondReactions, setBondReactions] = useState<Record<string, { kind: PlayerEncounterKind; epoch: number; role: "dragged" | "target" }>>({});
  const bondTimers = useRef(new Map<string, number>());
  const [spectatorReactions, setSpectatorReactions] = useState<Record<string, number>>({});
  const spectatorTimers = useRef(new Map<string, number>());
  const playerPockets = useRef(new Map<string, string[]>());
  const pocketTimers = useRef(new Set<number>());
  const [pocketParticles, setPocketParticles] = useState<PocketParticle[]>([]);

  useEffect(() => () => {
    activeDrag.current?.removeListeners();
    if (activeDrag.current?.pocketTimer != null) window.clearTimeout(activeDrag.current.pocketTimer);
    pocketTimers.current.forEach((timer) => window.clearTimeout(timer));
    angerTimers.current.forEach((timer) => window.clearTimeout(timer));
    returnMoodTimers.current.forEach((timer) => window.clearTimeout(timer));
    returnAnimations.current.forEach((animation) => animation.cancel());
    lineupAnimations.current.forEach((animation) => animation.cancel());
    teamEffectTimers.current.forEach((timer) => window.clearTimeout(timer));
    visitTimers.current.forEach((timer) => window.clearTimeout(timer));
    bondTimers.current.forEach((timer) => window.clearTimeout(timer));
    spectatorTimers.current.forEach((timer) => window.clearTimeout(timer));
    toyDragCleanup.current?.();
  }, []);

  const spillPockets = (drag: ActiveDrag) => {
    const schedule = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        pocketTimers.current.delete(timer);
        callback();
      }, delay);
      pocketTimers.current.add(timer);
    };
    for (let index = 0; index < 8; index += 1) {
      schedule(() => {
        if (!drag.element.isConnected || drag.isDizzy) return;
        if (!playerPockets.current.has(drag.playerId)) {
          playerPockets.current.set(drag.playerId, pocketContents[Math.floor(Math.random() * pocketContents.length)]);
        }
        const contents = playerPockets.current.get(drag.playerId)!;
        const rect = drag.element.getBoundingClientRect();
        const id = ++effectEpoch.current;
        const side = index % 2 ? 0.8 : 0.2;
        setPocketParticles((current) => [...current, {
          id, playerId: drag.playerId, emoji: contents[index % contents.length],
          x: rect.left + rect.width * side, y: rect.bottom - 5,
          drift: (side < 0.5 ? -1 : 1) * (95 + Math.random() * 90),
          turn: (Math.random() - 0.5) * 300,
        }]);
        schedule(() => setPocketParticles((current) => current.filter((particle) => particle.id !== id)), 1450);
      }, index * 110);
    }
  };

  const wakeSpectators = (teamId: string, excludedPlayerIds: string[]) => {
    const spectatorIds = teams.find((team) => team.id === teamId)?.players
      .filter((player) => player.name.trim() && !excludedPlayerIds.includes(player.id))
      .map((player) => player.id) ?? [];
    if (spectatorIds.length === 0) return;
    effectEpoch.current += 1;
    const epoch = effectEpoch.current;
    setSpectatorReactions((current) => {
      const next = { ...current };
      spectatorIds.forEach((playerId) => {
        next[playerId] = epoch;
      });
      return next;
    });
    spectatorIds.forEach((playerId) => {
      const oldTimer = spectatorTimers.current.get(playerId);
      if (oldTimer) window.clearTimeout(oldTimer);
      spectatorTimers.current.set(playerId, window.setTimeout(() => {
        setSpectatorReactions((current) => {
          if (current[playerId] !== epoch) return current;
          const next = { ...current };
          delete next[playerId];
          return next;
        });
        spectatorTimers.current.delete(playerId);
      }, 6200));
    });
  };

  const triggerTeamEffect = (teamId: string, kind: TeamEffectKind) => {
    if (teamId !== HOST_HOME_ID && !teams.some((team) => team.id === teamId)) return;
    effectEpoch.current += 1;
    const epoch = effectEpoch.current;
    const particleCount = kind === "confetti" ? 18 : 16;
    setTeamEffects((current) => {
      return { ...current, [teamId]: { kind, epoch, particleCount } };
    });
    const oldTimer = teamEffectTimers.current.get(teamId);
    if (oldTimer) window.clearTimeout(oldTimer);
    teamEffectTimers.current.set(teamId, window.setTimeout(() => {
      setTeamEffects((current) => {
        if (current[teamId]?.epoch !== epoch) return current;
        const next = { ...current };
        delete next[teamId];
        return next;
      });
      teamEffectTimers.current.delete(teamId);
    }, kind === "beer" ? 15000 : 10500));
  };

  const startToyDrag = (event: ReactPointerEvent<HTMLButtonElement>, kind: TeamEffectKind, emoji: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    toyDragCleanup.current?.();
    const pointerId = event.pointerId;
    const findTarget = (x: number, y: number) => {
      const hostRect = hostBoothElement.current?.getBoundingClientRect();
      if (hostRect && x >= hostRect.left && x <= hostRect.right && y >= hostRect.top && y <= hostRect.bottom) {
        return HOST_HOME_ID;
      }
      return teams.find((team) => {
      const rect = teamElements.current.get(team.id)?.getBoundingClientRect();
      return rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      })?.id;
    };
    const move = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      pointerEvent.preventDefault();
      setToyDrag({
        kind,
        emoji,
        x: pointerEvent.clientX,
        y: pointerEvent.clientY,
        targetTeamId: findTarget(pointerEvent.clientX, pointerEvent.clientY),
      });
    };
    const finish = (pointerEvent: PointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      removeListeners();
      const targetTeamId = findTarget(pointerEvent.clientX, pointerEvent.clientY);
      setToyDrag(null);
      if (targetTeamId) triggerTeamEffect(targetTeamId, kind);
    };
    const removeListeners = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (toyDragCleanup.current === removeListeners) toyDragCleanup.current = null;
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    toyDragCleanup.current = removeListeners;
    setToyDrag({ kind, emoji, x: event.clientX, y: event.clientY, targetTeamId: findTarget(event.clientX, event.clientY) });
  };

  const triggerBondEncounter = (firstPlayerId: string, secondPlayerId: string, kind: PlayerEncounterKind) => {
    effectEpoch.current += 1;
    const epoch = effectEpoch.current;
    setBondReactions((current) => ({
      ...current,
      [firstPlayerId]: { kind, epoch, role: "dragged" },
      [secondPlayerId]: { kind, epoch, role: "target" },
    }));
    setTravelMoods((current) => {
      const next = { ...current };
      // A nearby friend can react without clearing an ongoing dizzy state.
      // Gesture detection keeps isDizzy set, so it will not reapply the eyes.
      for (const playerId of [firstPlayerId, secondPlayerId]) {
        if (next[playerId] !== "dizzy") delete next[playerId];
      }
      return next;
    });
    [firstPlayerId, secondPlayerId].forEach((playerId) => {
      const oldTimer = bondTimers.current.get(playerId);
      if (oldTimer) window.clearTimeout(oldTimer);
      bondTimers.current.set(playerId, window.setTimeout(() => {
        setBondReactions((current) => {
          if (current[playerId]?.epoch !== epoch) return current;
          const next = { ...current };
          delete next[playerId];
          return next;
        });
        bondTimers.current.delete(playerId);
      }, 8500));
    });
  };

  const findBondKind = (firstPlayerId: string, secondPlayerId: string) => {
    if (firstPlayerId === HOST_PROFILE_ID || secondPlayerId === HOST_PROFILE_ID) {
      const playerId = firstPlayerId === HOST_PROFILE_ID ? secondPlayerId : firstPlayerId;
      return normalizePlayerBondKind(
        hostProfile?.bonds?.find((bond) => bond.playerId === playerId)?.kind,
      );
    }
    const players = teams.flatMap((team) => team.players);
    const firstPlayer = players.find((player) => player.id === firstPlayerId);
    const secondPlayer = players.find((player) => player.id === secondPlayerId);
    const storedKind = firstPlayer?.bonds?.find((bond) => bond.playerId === secondPlayerId)?.kind
      ?? (firstPlayer?.bond?.playerId === secondPlayerId ? firstPlayer.bond.kind : undefined)
      ?? secondPlayer?.bonds?.find((bond) => bond.playerId === firstPlayerId)?.kind
      ?? (secondPlayer?.bond?.playerId === firstPlayerId ? secondPlayer.bond.kind : undefined);
    return normalizePlayerBondKind(storedKind);
  };

  const angerTeammate = (playerId: string, draggedRect: DOMRect, targetIndex: number, showAnger = true) => {
    const target = playerElements.current.get(playerId);
    if (!target) return;

    if (showAnger) {
      setAngryPlayers((current) => ({ ...current, [playerId]: (current[playerId] ?? 0) + 1 }));
      const existingTimer = angerTimers.current.get(playerId);
      if (existingTimer) window.clearTimeout(existingTimer);
      angerTimers.current.set(playerId, window.setTimeout(() => {
        setAngryPlayers((current) => {
          const next = { ...current };
          delete next[playerId];
          return next;
        });
        angerTimers.current.delete(playerId);
      }, 8000));
    }

    const targetRect = target.getBoundingClientRect();
    const dx = targetRect.left + targetRect.width / 2 - (draggedRect.left + draggedRect.width / 2);
    const dy = targetRect.top + targetRect.height / 2 - (draggedRect.top + draggedRect.height / 2);
    const magnitude = Math.max(1, Math.hypot(dx, dy));
    const pushX = dx / magnitude * (showAnger ? 34 : 12);
    const pushY = dy / magnitude * (showAnger ? 20 : 7);
    const restingY = targetIndex % 2 === 0 ? -4 : 4;
    target.animate([
      { translate: `0 ${restingY}px`, rotate: "0deg" },
      { translate: `${pushX}px ${restingY + pushY}px`, rotate: `${pushX > 0 ? 8 : -8}deg`, offset: 0.28 },
      { translate: `${pushX * 0.34}px ${restingY + pushY * 0.2}px`, rotate: `${pushX > 0 ? -4 : 4}deg`, offset: 0.55 },
      { translate: `${pushX * -0.16}px ${restingY - pushY * 0.12}px`, rotate: `${pushX > 0 ? 2 : -2}deg`, offset: 0.78 },
      { translate: `0 ${restingY}px`, rotate: "0deg" },
    ], { duration: 680, easing: "cubic-bezier(.18,.84,.24,1)" });
  };

  const syncPlayerDragScroll = () => {
    const drag = activeDrag.current;
    if (!drag) return;
    const anchor = drag.scrollAnchor.getBoundingClientRect();
    const scrollX = drag.anchorX - (anchor.left - drag.scrollAnchor.scrollLeft);
    const scrollY = drag.anchorY - (anchor.top - drag.scrollAnchor.scrollTop);
    const deltaX = scrollX - drag.scrollX;
    const deltaY = scrollY - drag.scrollY;
    if (deltaX === 0 && deltaY === 0) return;
    drag.scrollX = scrollX;
    drag.scrollY = scrollY;
    // Only rebase layout coordinates. Pointer gesture history and velocity must
    // not treat scrolling as shaking, spinning, or a throw.
    drag.x += deltaX;
    drag.y += deltaY;
    drag.origin = new DOMRect(drag.origin.x - deltaX, drag.origin.y - deltaY, drag.origin.width, drag.origin.height);
    drag.element.style.setProperty("--drag-x", `${drag.x}px`);
    drag.element.style.setProperty("--drag-y", `${drag.y}px`);
    drag.teammateRects.forEach((target, playerId) => {
      const element = playerElements.current.get(playerId);
      if (element) target.rect = element.getBoundingClientRect();
    });
  };

  const startPlayerDrag = (
    event: ReactPointerEvent<HTMLLIElement>,
    playerId: string,
    homeTeamId: string,
  ) => {
    if (event.button !== 0) return;
    if (activeDrag.current) return;
    event.preventDefault();
    const element = event.currentTarget;
    const returningAnimation = returnAnimations.current.get(playerId) ?? lineupAnimations.current.get(playerId);
    const visibleRect = returningAnimation ? element.getBoundingClientRect() : null;
    returningAnimation?.cancel();
    returnAnimations.current.delete(playerId);
    lineupAnimations.current.delete(playerId);
    if (returningGuest?.playerId === playerId) setReturningGuest(null);
    const origin = element.getBoundingClientRect();
    const scrollAnchor = element.parentElement!;
    const anchor = scrollAnchor.getBoundingClientRect();
    const initialX = visibleRect ? visibleRect.left - origin.left : 0;
    const initialY = visibleRect ? visibleRect.top - origin.top : 0;
    const teammateRects = new Map<string, { rect: DOMRect; index: number; teamId: string }>();
    teams.forEach((team) => {
      team.players.filter((player) => player.name.trim()).forEach((player, index) => {
        if (player.id === playerId) return;
        const playerElement = playerElements.current.get(player.id);
        if (playerElement) teammateRects.set(player.id, {
          rect: playerElement.getBoundingClientRect(),
          index,
          teamId: team.id,
        });
      });
    });
    if (hostProfile?.name.trim() && playerId !== HOST_PROFILE_ID) {
      const hostElement = playerElements.current.get(HOST_PROFILE_ID);
      if (hostElement) teammateRects.set(HOST_PROFILE_ID, {
        rect: hostElement.getBoundingClientRect(),
        index: 0,
        teamId: HOST_HOME_ID,
      });
    }
    const oldMoodTimer = returnMoodTimers.current.get(playerId);
    if (oldMoodTimer) window.clearTimeout(oldMoodTimer);
    returnMoodTimers.current.delete(playerId);
    setTravelMoods((current) => ({ ...current, [playerId]: "nervous" }));
    element.classList.add("is-dragging");
    element.style.setProperty("--drag-x", `${initialX}px`);
    element.style.setProperty("--drag-y", `${initialY}px`);
    element.setPointerCapture?.(event.pointerId);

    const move = (pointerEvent: PointerEvent) => movePlayerDrag(pointerEvent);
    const finish = (pointerEvent: PointerEvent) => finishPlayerDrag(
      pointerEvent.pointerId,
      pointerEvent.timeStamp,
      pointerEvent.clientX,
      pointerEvent.clientY,
    );
    const cancel = (pointerEvent: PointerEvent) => finishPlayerDrag(
      pointerEvent.pointerId,
      pointerEvent.timeStamp,
      pointerEvent.clientX,
      pointerEvent.clientY,
    );
    const scroll = () => syncPlayerDragScroll();
    const removeListeners = () => {
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
    };
    window.addEventListener("scroll", scroll, { capture: true, passive: true });
    window.addEventListener("resize", scroll);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);

    activeDrag.current = {
      playerId,
      homeTeamId,
      pointerId: event.pointerId,
      element,
      startX: event.clientX - initialX,
      startY: event.clientY - initialY,
      scrollAnchor,
      anchorX: anchor.left - scrollAnchor.scrollLeft,
      anchorY: anchor.top - scrollAnchor.scrollTop,
      scrollX: 0,
      scrollY: 0,
      x: initialX,
      y: initialY,
      lastX: initialX,
      lastY: initialY,
      lastMoveAt: event.timeStamp,
      velocityX: 0,
      velocityY: 0,
      lastOrbitAngle: null,
      lastOrbitX: initialX,
      lastOrbitY: initialY,
      orbitDistance: 0,
      orbitPoints: [],
      orbitAngle: 0,
      isDizzy: false,
      shake: trackPocketShake(null, initialX, initialY, event.timeStamp).state,
      pocketSpilled: false,
      pocketTimer: null,
      origin,
      teammateRects,
      collisions: new Set(),
      removeListeners,
    };
    setDraggedPlayerId(playerId);
  };

  const movePlayerDrag = (event: PointerEvent) => {
    const drag = activeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    syncPlayerDragScroll();
    const x = event.clientX - drag.startX;
    const y = event.clientY - drag.startY;
    const now = event.timeStamp;
    const elapsed = Math.max(8, now - drag.lastMoveAt);
    if (elapsed > 1200) {
      // A pause starts a fresh circle; the lift before the pause is not part of it.
      drag.lastOrbitAngle = null;
      drag.orbitAngle = 0;
      drag.orbitDistance = 0;
      drag.orbitPoints = [];
    }
    // Weight the newest movement heavily so a quick final flick actually feels
    // stronger than a slow placement over the same distance.
    drag.velocityX = drag.velocityX * 0.28 + ((x - drag.lastX) / elapsed) * 0.72;
    drag.velocityY = drag.velocityY * 0.28 + ((y - drag.lastY) / elapsed) * 0.72;
    drag.lastX = x;
    drag.lastY = y;
    drag.lastMoveAt = now;
    drag.x = x + drag.scrollX;
    drag.y = y + drag.scrollY;
    const shake = trackPocketShake(drag.shake, x, y, now);
    drag.shake = shake.state;
    if (shake.ready && drag.isDizzy) {
      drag.isDizzy = false;
      setTravelMoods((current) => ({ ...current, [drag.playerId]: "nervous" }));
    }
    const orbitDx = x - drag.lastOrbitX;
    const orbitDy = y - drag.lastOrbitY;
    const orbitStep = Math.hypot(orbitDx, orbitDy);
    // Measure turning along the pointer path, not around the player's home.
    // This also recognizes circles made after lifting or moving a player.
    if (orbitStep >= 8) {
      // Keep the geometry, even for a slow circle after holding the player still.
      drag.orbitPoints = drag.orbitPoints.slice(-120);
      drag.orbitPoints.push({ x, y, time: now });
      const angle = Math.atan2(orbitDy, orbitDx);
      if (drag.lastOrbitAngle !== null) {
        let angleDelta = angle - drag.lastOrbitAngle;
        if (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
        if (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
        if (Math.abs(angleDelta) < 1.2) {
          drag.orbitAngle += angleDelta;
          drag.orbitDistance += orbitStep;
        } else {
          // Abrupt reversals are shaking, not spinning.
          drag.orbitAngle = 0;
          drag.orbitDistance = 0;
        }
        if (!drag.isDizzy && !shake.ready
          && getGestureShape(drag.orbitPoints).roundness > 0.32
          && drag.orbitDistance >= 160 && Math.abs(drag.orbitAngle) >= Math.PI * 1.55) {
          drag.isDizzy = true;
          if (drag.pocketTimer !== null) {
            window.clearTimeout(drag.pocketTimer);
            pocketTimers.current.delete(drag.pocketTimer);
            drag.pocketTimer = null;
          }
          setPocketParticles((current) => current.filter((particle) => particle.playerId !== drag.playerId));
          setTravelMoods((current) => ({ ...current, [drag.playerId]: "dizzy" }));
        }
      }
      drag.lastOrbitAngle = angle;
      drag.lastOrbitX = x;
      drag.lastOrbitY = y;
    }
    if (!drag.pocketSpilled && drag.pocketTimer === null && !drag.isDizzy) {
      if (shake.ready) {
        drag.pocketTimer = window.setTimeout(() => {
          pocketTimers.current.delete(drag.pocketTimer!);
          drag.pocketTimer = null;
          if (!drag.element.isConnected || drag.isDizzy) return;
          drag.pocketSpilled = true;
          spillPockets(drag);
        }, 1000);
        pocketTimers.current.add(drag.pocketTimer);
      }
    }
    drag.element.style.setProperty("--drag-x", `${drag.x}px`);
    drag.element.style.setProperty("--drag-y", `${drag.y}px`);
    drag.element.style.setProperty("--drag-rotate", `${Math.max(-7, Math.min(7, x / 24))}deg`);

    const draggedRect = new DOMRect(
      drag.origin.x + drag.x,
      drag.origin.y + drag.y,
      drag.origin.width,
      drag.origin.height,
    );
    const collisions = new Set<string>();
    drag.teammateRects.forEach(({ rect: targetRect, index: targetIndex, teamId: targetTeamId }, teammateId) => {
      const overlapX = Math.min(draggedRect.right, targetRect.right) - Math.max(draggedRect.left, targetRect.left);
      const overlapY = Math.min(draggedRect.bottom, targetRect.bottom) - Math.max(draggedRect.top, targetRect.top);
      const gapX = Math.max(0, Math.max(targetRect.left - draggedRect.right, draggedRect.left - targetRect.right));
      const gapY = Math.max(0, Math.max(targetRect.top - draggedRect.bottom, draggedRect.top - targetRect.bottom));
      const bondKind = findBondKind(drag.playerId, teammateId);
      const movedEnoughToMeet = Math.hypot(x, y) >= 10;
      const isContact = bondKind
        ? movedEnoughToMeet && gapX <= 10 && gapY <= 10
        : overlapX >= 8 && overlapY >= 8;
      if (!isContact) return;
      collisions.add(teammateId);
      if (!drag.collisions.has(teammateId)) {
        wakeSpectators(targetTeamId, [drag.playerId, teammateId]);
        if (bondKind) {
          triggerBondEncounter(drag.playerId, teammateId, bondKind);
          angerTeammate(teammateId, draggedRect, targetIndex, false);
        } else if (targetTeamId === drag.homeTeamId
          || drag.playerId === HOST_PROFILE_ID
          || teammateId === HOST_PROFILE_ID) {
          triggerBondEncounter(drag.playerId, teammateId, "high-five");
          angerTeammate(teammateId, draggedRect, targetIndex, false);
        } else {
          angerTeammate(teammateId, draggedRect, targetIndex);
        }
      }
    });
    drag.collisions = collisions;
  };

  const movePlayerLineup = (update: () => void) => {
    const positions = [...playerElements.current.entries()]
      .filter(([id, element]) => id !== activeDrag.current?.playerId
        && !returnAnimations.current.has(id)
        && element.closest(".scoreboard-team"))
      .map(([id, element]) => ({ id, before: element.getBoundingClientRect() }));
    lineupAnimations.current.forEach(animation => animation.cancel());
    lineupAnimations.current.clear();
    flushSync(update);
    positions.forEach(({ id, before }) => {
      const element = playerElements.current.get(id);
      if (!element?.closest(".scoreboard-team")) return;
      const after = element.getBoundingClientRect();
      const x = before.left - after.left;
      const y = before.top - after.top;
      if (Math.hypot(x, y) < 1) return;
      const animation = element.animate([
        { transform: `translate(${x}px,${y}px)` },
        { transform: "translate(0,0)" },
      ], { duration: 450, easing: "cubic-bezier(.22,.61,.36,1)" });
      lineupAnimations.current.set(id, animation);
      void animation.finished.then(() => {
        if (lineupAnimations.current.get(id) === animation) lineupAnimations.current.delete(id);
      }).catch(() => undefined);
    });
  };

  const finishPlayerDrag = (
    pointerId: number,
    releasedAt: number,
    releaseClientX: number,
    releaseClientY: number,
  ) => {
    const drag = activeDrag.current;
    if (!drag || drag.pointerId !== pointerId) return;
    syncPlayerDragScroll();
    const releaseX = releaseClientX - drag.startX + drag.scrollX;
    const releaseY = releaseClientY - drag.startY + drag.scrollY;
    const finalMoveElapsed = releasedAt - drag.lastMoveAt;
    if (finalMoveElapsed > 0 && (releaseX !== drag.x || releaseY !== drag.y)) {
      const sampleElapsed = Math.max(4, finalMoveElapsed);
      drag.velocityX = drag.velocityX * 0.2 + ((releaseX - drag.x) / sampleElapsed) * 0.8;
      drag.velocityY = drag.velocityY * 0.2 + ((releaseY - drag.y) / sampleElapsed) * 0.8;
      drag.x = releaseX;
      drag.y = releaseY;
    }
    activeDrag.current = null;
    drag.removeListeners();
    setDraggedPlayerId(null);

    const element = drag.element;
    element.classList.remove("is-dragging");
    element.style.setProperty("--drag-x", "0px");
    element.style.setProperty("--drag-y", "0px");
    element.style.setProperty("--drag-rotate", "0deg");
    if (Math.hypot(drag.x, drag.y) < 4) {
      setTravelMoods((current) => {
        const next = { ...current };
        delete next[drag.playerId];
        delete next[HOST_PROFILE_ID];
        return next;
      });
      return;
    }
    const releaseCenter = {
      x: drag.origin.left + drag.x + drag.origin.width / 2,
      y: drag.origin.top + drag.y + drag.origin.height / 2,
    };
    const boothRect = hostBoothElement.current?.getBoundingClientRect();
    const visitedHostBooth = drag.playerId !== HOST_PROFILE_ID
      && boothRect
      && releaseClientX >= boothRect.left
      && releaseClientX <= boothRect.right
      && releaseClientY >= boothRect.top
      && releaseClientY <= boothRect.bottom;
    if (visitedHostBooth && boothRect) {
      setTravelMoods((current) => {
        const next = { ...current };
        delete next[drag.playerId];
        return next;
      });
      if (drag.playerId !== hostGuestId) playerHomeWidths.current.set(drag.playerId, drag.origin.width);
      movePlayerLineup(() => {
        setReturningGuest(null);
        setHostGuestId(drag.playerId);
      });
      return;
    }
    const returningToTeam = drag.playerId === hostGuestId;
    let homeX = 0;
    let homeY = 0;
    if (returningToTeam) {
      // Open the player's original slot before measuring the walking destination.
      movePlayerLineup(() => setReturningGuest({ playerId: drag.playerId, width: playerHomeWidths.current.get(drag.playerId) ?? drag.origin.width }));
      const home = playerHomeElements.current.get(drag.playerId)?.getBoundingClientRect();
      if (home) {
        homeX = home.left - drag.origin.left;
        homeY = home.top - drag.origin.top;
      }
    }
    const nearestBondedPlayer = [
      ...teams.flatMap((team) => team.players.map((player) => ({ player, teamId: team.id }))),
      ...(hostProfile?.name.trim() ? [{
        player: { id: HOST_PROFILE_ID, name: hostProfile.name },
        teamId: HOST_HOME_ID,
      }] : []),
    ]
      .map(({ player, teamId }) => {
        if (player.id === drag.playerId || !player.name.trim()) return null;
        const kind = findBondKind(drag.playerId, player.id);
        const rect = playerElements.current.get(player.id)?.getBoundingClientRect();
        if (!kind || !rect) return null;
        const distance = Math.hypot(
          releaseCenter.x - (rect.left + rect.width / 2),
          releaseCenter.y - (rect.top + rect.height / 2),
        );
        return distance <= 92 ? { playerId: player.id, teamId, kind, distance } : null;
      })
      .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
      .sort((first, second) => first.distance - second.distance)[0];
    if (nearestBondedPlayer) {
      triggerBondEncounter(drag.playerId, nearestBondedPlayer.playerId, nearestBondedPlayer.kind);
      wakeSpectators(nearestBondedPlayer.teamId, [drag.playerId, nearestBondedPlayer.playerId]);
    }
    const visitedTeam = teams.find((team) => {
      if (team.id === drag.homeTeamId) return false;
      const row = teamElements.current.get(team.id)?.getBoundingClientRect();
      return row
        && releaseCenter.x >= row.left
        && releaseCenter.x <= row.right
        && releaseCenter.y >= row.top
        && releaseCenter.y <= row.bottom;
    });
    if (visitedTeam) {
      effectEpoch.current += 1;
      const epoch = effectEpoch.current;
      if (!drag.isDizzy) {
        setTravelMoods((current) => ({ ...current, [drag.playerId]: "visiting" }));
      }
      setTeamVisits((current) => ({ ...current, [visitedTeam.id]: { visitorId: drag.playerId, epoch } }));
      const oldVisitTimer = visitTimers.current.get(visitedTeam.id);
      if (oldVisitTimer) window.clearTimeout(oldVisitTimer);
      visitTimers.current.set(visitedTeam.id, window.setTimeout(() => {
        setTeamVisits((current) => {
          if (current[visitedTeam.id]?.epoch !== epoch) return current;
          const next = { ...current };
          delete next[visitedTeam.id];
          return next;
        });
        visitTimers.current.delete(visitedTeam.id);
      }, 5200));
    }
    const releaseDistance = Math.hypot(drag.x, drag.y);
    const releaseIdleTime = Math.max(0, releasedAt - drag.lastMoveAt);
    const releaseVelocityDecay = Math.max(0, 1 - releaseIdleTime / PLAYER_RELEASE_VELOCITY_DECAY_MS);
    const releaseVelocityX = drag.velocityX * releaseVelocityDecay;
    const releaseVelocityY = drag.velocityY * releaseVelocityDecay;
    const releaseSpeed = Math.hypot(releaseVelocityX, releaseVelocityY);
    const wasLaunched = releaseDistance >= 24 && releaseSpeed >= PLAYER_LAUNCH_SPEED_THRESHOLD;
    const wasDroppedFromAbove = drag.y <= -PLAYER_DROP_HEIGHT_THRESHOLD;
    const shouldFall = wasLaunched || wasDroppedFromAbove;
    if (!returningToTeam && !visitedTeam && !shouldFall) {
      // A normal reposition is not a throw. Return from every direction without
      // the exaggerated walk/fall sequence (especially for horizontal moves).
      const gentleDuration = Math.max(280, Math.min(700, 260 + releaseDistance * 1.05));
      const gentleReturn = element.animate([
        { transform: `translate3d(${drag.x}px,${drag.y}px,0) scale(1.035) rotate(${Math.max(-3, Math.min(3, drag.x / 38))}deg)` },
        { transform: `translate3d(${drag.x * 0.3}px,${drag.y * 0.3}px,0) scale(1.01) rotate(0deg)`, offset: 0.7 },
        { transform: "translate3d(0,0,0) scale(1) rotate(0deg)" },
      ], { duration: gentleDuration, easing: "cubic-bezier(.2,.78,.22,1)", fill: "both" });
      returnAnimations.current.set(drag.playerId, gentleReturn);
      if (drag.isDizzy) {
        const dizzyTimer = window.setTimeout(() => {
          setTravelMoods((current) => {
            const next = { ...current };
            delete next[drag.playerId];
            return next;
          });
          returnMoodTimers.current.delete(drag.playerId);
        }, 2200);
        returnMoodTimers.current.set(drag.playerId, dizzyTimer);
      } else {
        setTravelMoods((current) => {
          const next = { ...current };
          delete next[drag.playerId];
          return next;
        });
      }
      void gentleReturn.finished.then(() => {
        if (returnAnimations.current.get(drag.playerId) !== gentleReturn) return;
        gentleReturn.cancel();
        returnAnimations.current.delete(drag.playerId);
      }).catch(() => undefined);
      return;
    }
    const rowRect = visitedTeam
      ? teamElements.current.get(visitedTeam.id)?.getBoundingClientRect()
      : teamElements.current.get(drag.homeTeamId)?.getBoundingClientRect();
    const launchFlightMs = Math.max(220, Math.min(620, 150 + releaseSpeed * 190));
    const maxHorizontalLaunch = Math.min(460, Math.max(210, window.innerWidth * 0.32));
    const launchTravelX = Math.max(
      -maxHorizontalLaunch,
      Math.min(maxHorizontalLaunch, releaseVelocityX * launchFlightMs * 0.62),
    );
    const projectedX = wasLaunched
      ? drag.x + launchTravelX
      : drag.x;
    const rowFloorY = rowRect ? rowRect.bottom - drag.origin.bottom - 8 : drag.y + 30;
    const projectedFall = Math.max(
      34,
      Math.min(190, 42 + releaseVelocityY * launchFlightMs * 0.34 + releaseSpeed * 24),
    );
    const groundY = shouldFall
      ? visitedTeam
        ? Math.max(rowFloorY, drag.y + 8)
        : Math.max(rowFloorY, drag.y + projectedFall)
      : drag.y;
    const homeDistance = Math.hypot(projectedX - homeX, groundY - homeY);
    const duration = visitedTeam
      ? Math.max(1450, Math.min(3400, 1050 + homeDistance * 3.2))
      : Math.max(1250, Math.min(3200, 900 + homeDistance * 3));
    const releaseRotation = Math.max(-11, Math.min(11, releaseVelocityX * 8 + drag.x / 30));
    const at = (progress: number, step: number) => {
      const remaining = 1 - progress;
      const x = homeX + (projectedX - homeX) * remaining;
      const y = homeY + (groundY - homeY) * remaining - Math.abs(Math.sin(progress * Math.PI * 8)) * 5;
      const rotation = step % 2 === 0 ? -4 : 4;
      return `translate3d(${x}px,${y}px,0) scale(1) rotate(${rotation}deg)`;
    };
    const launchArcHeight = Math.max(
      52,
      Math.min(170, 42 + releaseSpeed * 28 + Math.max(0, -releaseVelocityY) * 38),
    );
    const launchArcFrame = (progress: number, offset: number): Keyframe => {
      const x = drag.x + (projectedX - drag.x) * progress;
      const linearY = drag.y + (groundY - drag.y) * progress;
      const y = linearY - launchArcHeight * 4 * progress * (1 - progress);
      return {
        transform: `translate3d(${x}px,${y}px,0) scale(1.06) rotate(${releaseRotation * (.4 + progress * .6)}deg)`,
        offset,
        easing: "linear",
      };
    };
    const fallAndRecover: Keyframe[] = shouldFall ? [
      { transform: `translate3d(${drag.x}px,${drag.y}px,0) scale(1.06) rotate(${releaseRotation * 0.4}deg)`, offset: 0, easing: "cubic-bezier(.18,.62,.42,1)" },
      ...(wasLaunched ? [
        launchArcFrame(0.2, 0.034),
        launchArcFrame(0.4, 0.068),
        launchArcFrame(0.6, 0.102),
        launchArcFrame(0.8, 0.136),
      ] : []),
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(1.08,.86) rotate(${releaseRotation}deg)`, offset: 0.17, easing: "cubic-bezier(.22,.78,.3,1)" },
      { transform: `translate3d(${projectedX}px,${groundY - 14}px,0) scale(.98,1.05) rotate(${releaseRotation * -0.45}deg)`, offset: 0.22, easing: "ease-out" },
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(1.05,.91) rotate(${releaseRotation * 0.3}deg)`, offset: 0.27 },
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(.94,1.06) rotate(-8deg)`, offset: 0.32 },
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(1) rotate(0deg)`, offset: 0.38 },
    ] : [
      { transform: `translate3d(${drag.x}px,${drag.y}px,0) scale(1.035) rotate(${Math.max(-3, Math.min(3, drag.x / 38))}deg)`, offset: 0 },
      { transform: `translate3d(${drag.x}px,${drag.y}px,0) scale(1) rotate(0deg)`, offset: 0.38 },
    ];
    const visitPause: Keyframe[] = visitedTeam ? [
      { transform: `translate3d(${projectedX}px,${groundY - 2}px,0) scale(1) rotate(-3deg)`, offset: 0.46 },
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(1) rotate(3deg)`, offset: 0.54 },
      { transform: `translate3d(${projectedX}px,${groundY}px,0) scale(1) rotate(0deg)`, offset: 0.6 },
    ] : [];
    const walkingHome: Keyframe[] = [
      { transform: at(0.18, 0), offset: visitedTeam ? 0.68 : 0.48 },
      { transform: at(0.36, 1), offset: visitedTeam ? 0.75 : 0.58 },
      { transform: at(0.54, 2), offset: visitedTeam ? 0.82 : 0.68 },
      { transform: at(0.7, 3), offset: visitedTeam ? 0.89 : 0.78 },
      { transform: at(0.84, 4), offset: visitedTeam ? 0.95 : 0.88 },
      { transform: `translate3d(${homeX}px,${homeY}px,0) scale(1) rotate(0deg)`, offset: 1 },
    ];
    const animation = element.animate([
      ...fallAndRecover,
      ...visitPause,
      ...walkingHome,
    ], { duration, fill: "both" });
    returnAnimations.current.set(drag.playerId, animation);

    const moodTimer = window.setTimeout(() => {
      setTravelMoods((current) => ({ ...current, [drag.playerId]: "exhausted" }));
    }, drag.isDizzy
      ? Math.max(2200, duration * (visitedTeam ? 0.61 : 0.48))
      : duration * (visitedTeam ? 0.61 : 0.35));
    returnMoodTimers.current.set(drag.playerId, moodTimer);
    void animation.finished.then(() => {
      if (returnAnimations.current.get(drag.playerId) !== animation) return;
      animation.cancel();
      returnAnimations.current.delete(drag.playerId);
      returnMoodTimers.current.delete(drag.playerId);
      if (returningToTeam) {
        setHostGuestId(current => current === drag.playerId ? null : current);
        setReturningGuest(current => current?.playerId === drag.playerId ? null : current);
      }
      setTravelMoods((current) => {
        const next = { ...current };
        delete next[drag.playerId];
        return next;
      });
    }).catch(() => undefined);
  };

  const podiumMarkers = ["🥇", "🥈", "🥉"];
  const leadingMoods = ["🤩", "😎", "😊", "🫡"];
  const steadyMoods = ["😊", "🙂", "😌", "🤓"];
  const chasingMoods = ["🫡", "🤨", "😤", "😅"];
  const winningMoods = ["🥳", "😁", "🤩", "😎"];
  const setbackMoods = ["😮", "🫣", "😤", "😅"];
  const allScoresNeutral = scoresHidden || standings.every((team) => team.score === 0);

  return (
    <section className={`card scoreboard${compact ? " compact" : ""}`} style={{ padding: compact ? "12px" : "18px" }}>
      {pocketParticles.length > 0 && createPortal(pocketParticles.map((particle) => (
        <span key={particle.id} className={pocketStyles.particle} data-pocket-particle aria-hidden
          style={{ left: particle.x, top: particle.y, "--pocket-drift": `${particle.drift}px`, "--pocket-turn": `${particle.turn}deg` } as CSSProperties}>
          {particle.emoji}
        </span>
      )), document.body)}
      <div
        className="scoreboard-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "10px",
          gap: "10px",
        }}
      >
        <h2 style={{ margin: 0, fontSize: compact ? "1.2rem" : undefined }}>{compact ? "Podium" : "Scores"}</h2>
        <div className="scoreboard-header-actions">
          {compact && (
            <div className="scoreboard-prop-bank" role="group" aria-label="Drag an emoji onto a podium team or the host booth">
              {playgroundProps.map((prop) => (
                <button
                  key={prop.kind}
                  type="button"
                  title={`Drag ${prop.label} onto a team or the host`}
                  aria-label={`Drag ${prop.label} onto a team or the host`}
                  onPointerDown={(event) => startToyDrag(event, prop.kind, prop.emoji)}
                >
                  <span aria-hidden>{prop.emoji}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      {compact && hostProfile?.name.trim() && (() => {
        const hostTravelMood = travelMoods[HOST_PROFILE_ID];
        const hostTeamEffect = teamEffects[HOST_HOME_ID];
        const hostBondReaction = bondReactions[HOST_PROFILE_ID];
        const hostBondVisual = hostBondReaction ? bondVisuals[hostBondReaction.kind] : null;
        const hostMood = (hostTravelMood === "nervous"
          ? "😬"
          : hostTravelMood === "dizzy"
            ? "😵‍💫"
            : hostBondVisual
              ? hostBondVisual.moods[hostBondReaction?.role === "dragged" ? 0 : 1]
              : hostTravelMood === "visiting"
                ? "👋"
                : hostTravelMood === "exhausted"
                  ? "😮‍💨"
                    : angryPlayers[HOST_PROFILE_ID]
                    ? "😠"
                    : hostTeamEffect?.kind === "beer"
                      ? "🥴"
                      : hostTeamEffect?.kind === "snow"
                        ? "🥶"
                        : hostTeamEffect?.kind === "confetti" ? "🥳" : "😎");
        const hostMoodClass = hostTravelMood === "nervous" || hostTravelMood === "dizzy"
          ? hostTravelMood
          : hostBondReaction?.kind ?? hostTravelMood ?? (angryPlayers[HOST_PROFILE_ID]
              ? "angry"
              : hostTeamEffect?.kind === "beer"
                ? "tipsy"
                : hostTeamEffect?.kind === "snow"
                  ? "cold"
                  : hostTeamEffect?.kind === "confetti" ? "partying" : "leading");
        return (
          <div
            ref={hostBoothElement}
            data-guest-player-id={hostGuest?.id}
            className={`scoreboard-host-booth${hostGuest ? " has-guest" : ""}${draggedPlayerId && draggedPlayerId !== HOST_PROFILE_ID ? " is-ready" : ""}${toyDrag?.targetTeamId === HOST_HOME_ID ? " is-prop-target" : ""}`}
          >
            {hostTeamEffect && (
              <div key={`${hostTeamEffect.kind}-${hostTeamEffect.epoch}`} className={`scoreboard-emoji-shower is-${hostTeamEffect.kind}`} aria-hidden>
                {Array.from({ length: hostTeamEffect.particleCount }, (_, particleIndex) => (
                  <span
                    key={particleIndex}
                    style={{
                      "--beer-x": `${4 + ((particleIndex * 37) % 92)}%`,
                      "--beer-delay": `${(particleIndex % 9) * 0.16}s`,
                      "--beer-duration": `${2.45 + (particleIndex % 4) * 0.18}s`,
                      "--beer-spin": `${220 + (particleIndex % 5) * 72}deg`,
                    } as CSSProperties}
                  >
                    {hostTeamEffect.kind === "beer"
                      ? particleIndex % 4 === 0 ? "🍻" : "🍺"
                      : hostTeamEffect.kind === "snow"
                        ? particleIndex % 4 === 0 ? "🧊" : "❄️"
                        : particleIndex % 4 === 0 ? "🥳" : ["🎉", "✨", "🎊"][particleIndex % 3]}
                  </span>
                ))}
              </div>
            )}
            <span className="scoreboard-host-label">Host booth</span>
            <ul ref={setHostPlayerList} className="scoreboard-player-list" aria-label="Host and guest">
              <PlayerPill
                name={hostProfile.name.trim()}
                marker={hostProfile.emoji}
                mood={hostMood}
                ref={(node) => {
                  if (node) playerElements.current.set(HOST_PROFILE_ID, node);
                  else playerElements.current.delete(HOST_PROFILE_ID);
                }}
                className={`scoreboard-host-player temperament-cool${hostBondReaction ? " has-bond-reaction" : ""}${hostTeamEffect ? ` has-team-effect effect-${hostTeamEffect.kind}` : ""} mood-${hostMoodClass}${draggedPlayerId === HOST_PROFILE_ID ? " is-dragging" : ""}`}
                title={`${hostProfile.name.trim()} · drag to play`}
                style={{
                  "--team-base": "#c99c4a",
                  "--mood-delay": "-1.5s",
                  "--drag-x": "0px",
                  "--drag-y": "0px",
                  "--drag-rotate": "0deg",
                } as CSSProperties}
                onPointerDown={(event) => startPlayerDrag(event, HOST_PROFILE_ID, HOST_HOME_ID)}
              >
                {hostTeamEffect && (
                  <span className={`scoreboard-player-prop is-${hostTeamEffect.kind}`} aria-hidden>
                    {hostTeamEffect.kind === "beer" ? "🍺" : hostTeamEffect.kind === "snow" ? "❄️" : "🎉"}
                  </span>
                )}
                {hostBondReaction && (
                  <span className={`scoreboard-player-bond-effects is-${hostBondReaction.kind}`} aria-hidden>
                    {bondVisuals[hostBondReaction.kind].particles.map((particle, index) => (
                      <i
                        key={`${particle}-${index}`}
                        style={{
                          "--bond-left": `${12 + ((index * 19) % 78)}%`,
                          "--bond-delay": `${index * -0.31}s`,
                          "--bond-drift": `${[-13, 9, -6, 14, -10, 7, 12][index % 7]}px`,
                          "--bond-rotate": `${[-18, 14, -9, 20, -14, 8, 17][index % 7]}deg`,
                        } as CSSProperties}
                      >
                        {particle}
                      </i>
                    ))}
                  </span>
                )}

              </PlayerPill>
            </ul>
          </div>
        );
      })()}
        <div className="scoreboard-score-actions">
          <button
            className={`button ghost compact scoreboard-visibility-toggle${scoresHidden ? " active" : ""}`}
            type="button"
            aria-pressed={scoresHidden}
            onClick={() => {
              if (!scoresHidden) setShowHistory(false);
              setHeldStandings(null);
              onToggleScores?.();
            }}
            title={scoresHidden ? "Reveal the podium, score controls, and played-tile results" : "Hide standings and played-tile results"}
          >
            <span aria-hidden>{scoresHidden ? "👁" : "◉"}</span>
            {scoresHidden ? "Reveal scores" : "Hide scores"}
          </button>
        </div>
      </div>
      {toyDrag && (
        <div
          className={`scoreboard-prop-drag${toyDrag.targetTeamId ? " has-target" : ""}`}
          style={{ left: toyDrag.x, top: toyDrag.y }}
          aria-hidden
        >
          {toyDrag.emoji}
        </div>
      )}

      {teams.length === 0 ? (
        <div style={{ color: "var(--muted)" }}>
          Add teams first in the Teams page.
        </div>
      ) : (
        <div className="scoreboard-list">
          {orderedTeams.map((team) => {
            const accent = getTeamAccent(team);
            const marker = getTeamMarker(team);
            const isCurrentTurn = team.id === currentTeamId;
            const namedPlayers = team.players.filter((player) => player.name.trim());
            const rankScore = standings.find(candidate => candidate.id === team.id)?.score ?? team.score;
            const rank = allScoresNeutral
              ? 0
              : 1 + standings.filter(candidate => candidate.score > rankScore).length;
            const latestScore = allScoresNeutral
              ? undefined
              : history.find((entry) => entry.teamId === team.id);
            const moodSet = latestScore
              ? latestScore.delta > 0 ? winningMoods : setbackMoods
              : rank === 1 ? leadingMoods : rank === 2 ? steadyMoods : chasingMoods;
            const moodState = latestScore
              ? latestScore.delta > 0 ? "winning" : "setback"
              : rank === 1 ? "leading" : "steady";
            const teamEffect = teamEffects[team.id];
            const teamVisit = teamVisits[team.id];

            return (
              <div
                key={team.id}
                ref={(node) => {
                  if (node) teamElements.current.set(team.id, node);
                  else teamElements.current.delete(team.id);
                }}
                className={`card scoreboard-team${isCurrentTurn ? " current" : ""}${teamVisit ? " has-visitor" : ""}${toyDrag?.targetTeamId === team.id ? " is-prop-target" : ""}`}
                data-team-id={team.id}
                data-rank={rank}
                data-emoji-surface={accent.emojiSurface}
                style={{
                  "--team-accent": accent.onLight,
                  "--team-base": accent.base,
                  "--team-tint": accent.tint,
                  "--team-glow": accent.glow,
                } as CSSProperties}
              >
                {teamEffect && (
                  <div key={`${teamEffect.kind}-${teamEffect.epoch}`} className={`scoreboard-emoji-shower is-${teamEffect.kind}`} aria-hidden>
                    {Array.from({ length: teamEffect.particleCount }, (_, particleIndex) => (
                      <span
                        key={particleIndex}
                        style={{
                          "--beer-x": `${4 + ((particleIndex * 37) % 92)}%`,
                          "--beer-delay": `${(particleIndex % 9) * 0.16}s`,
                          "--beer-duration": `${2.45 + (particleIndex % 4) * 0.18}s`,
                          "--beer-spin": `${220 + (particleIndex % 5) * 72}deg`,
                        } as CSSProperties}
                      >
                        {teamEffect.kind === "beer"
                          ? particleIndex % 4 === 0 ? "🍻" : "🍺"
                          : teamEffect.kind === "snow"
                            ? particleIndex % 4 === 0 ? "🧊" : "❄️"
                            : particleIndex % 4 === 0 ? "🥳" : ["🎉", "✨", "🎊"][particleIndex % 3]}
                      </span>
                    ))}
                  </div>
                )}
      <div
        className="scoreboard-rank"
        role="img"
        aria-label={scoresHidden ? "Standing hidden" : rank === 0 ? "No ranking yet" : `Place ${rank}`}
        title={scoresHidden ? "Standing hidden" : rank === 0 ? "Scores are level at zero" : rank >= 4 ? `Place ${rank} · Better luck next round` : `Place ${rank}`}
        style={{
                    width: compact && rank === 1 ? "42px" : compact ? "36px" : "42px",
                    height: compact && rank === 1 ? "42px" : compact ? "36px" : "42px",
                    borderRadius: "12px",
                    background: `${accent.base}`,
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 800,
                    color: "#f8fafc",
                    border: `1px solid ${accent.glow}55`,
                    boxShadow: `0 3px 10px ${accent.base}45`,
                  }}
      >
        <span aria-hidden="true">{scoresHidden ? "?" : rank === 0 ? "•" : podiumMarkers[rank - 1] ?? "🧻"}</span>
      </div>
              <div className="scoreboard-profile">
                <div className="scoreboard-identity">
                  <span
                    className="scoreboard-team-pill team-identity-surface"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: compact ? "4px 8px" : "6px 10px",
                      borderRadius: "999px",
                      background: `${accent.base}22`,
                      border: `2px solid ${accent.base}55`,
                      color: "#f8fafc",
                      fontWeight: 900,
                      letterSpacing: "0.01em",
                      boxShadow: `0 1px 6px ${accent.base}44`,
                    }}
                  >
                    <span className="scoreboard-team-emoji team-identity-emoji" aria-hidden><TeamEmoji emoji={marker} color={accent.base} /></span>
                    <span className="scoreboard-team-name">{team.name}</span>
                    {isCurrentTurn && <span className="turn-badge">TURN</span>}
                  </span>
                </div>
                {namedPlayers.length > 0 && (
                  <div className="scoreboard-player-cluster">
                    {compact ? (
                      <ul className="scoreboard-player-list" aria-label={`Players in ${team.name}`}>
                        {namedPlayers.map((player, playerIndex) => {
                          const playerEffect = teamEffects[hostGuest?.id === player.id ? HOST_HOME_ID : team.id];
                          const travelMood = travelMoods[player.id];
                          const bondReaction = bondReactions[player.id];
                          const isSpectating = Boolean(spectatorReactions[player.id]);
                          const protectedTravelMood = travelMood === "nervous" || travelMood === "dizzy";
                          const activeMood = protectedTravelMood
                            ? travelMood
                            : bondReaction?.kind
                              ?? travelMood
                              ?? (angryPlayers[player.id]
                                ? "angry"
                                : teamVisit
                                  ? "suspicious"
                                  : isSpectating
                                    ? "watching"
                                  : playerEffect?.kind === "beer"
                                    ? "tipsy"
                                  : playerEffect?.kind === "snow"
                                    ? "cold"
                                    : playerEffect?.kind === "confetti"
                                      ? "partying"
                                      : scoresHidden ? "score-suspense" : moodState);
                          const bondVisual = bondReaction ? bondVisuals[bondReaction.kind] : null;
                          const moodEmoji = travelMood === "nervous"
                            ? "😬"
                            : travelMood === "dizzy"
                              ? "😵‍💫"
                              : bondVisual
                                ? bondVisual.moods[bondReaction?.role === "dragged" ? 0 : 1]
                                    : travelMood === "visiting"
                                      ? "👋"
                                      : travelMood === "exhausted"
                                        ? "😮‍💨"
                                        : angryPlayers[player.id]
                                          ? "😠"
                                          : teamVisit
                                            ? ["👀", "🤨", "😲", "😆"][playerIndex % 4]
                                            : isSpectating
                                              ? playerIndex % 2 ? "🤭" : "👀"
                                            : playerEffect?.kind === "beer"
                                              ? ["🥴", "😄", "😁", "🥳"][playerIndex % 4]
                                              : playerEffect?.kind === "snow"
                                                ? ["🥶", "🫨", "😬", "😮"][playerIndex % 4]
                                              : playerEffect?.kind === "confetti"
                                                  ? ["🥳", "🤩", "😁", "😄"][playerIndex % 4]
                                              : scoresHidden
                                                ? getScoreSuspenseMood(player.id)
                                              : allScoresNeutral
                                                ? getNeutralMood(player.id)
                                                : moodSet[playerIndex % moodSet.length];
                          const pill = (
                            <PlayerPill
                              name={player.name.trim()}
                              marker={<TeamEmoji emoji={marker} color={accent.base} />}
                              mood={moodEmoji}
                              key={player.id}
                              ref={(node) => {
                                if (node) playerElements.current.set(player.id, node);
                                else playerElements.current.delete(player.id);
                              }}
                              className={`temperament-${getPlayerTemperament(player.id)}${playerEffect ? ` has-team-effect effect-${playerEffect.kind}` : ""}${bondReaction ? " has-bond-reaction" : ""}${isSpectating ? " is-witnessing" : ""}${hostGuest?.id === player.id ? " scoreboard-guest-player" : ""} mood-${activeMood}${draggedPlayerId === player.id ? " is-dragging" : ""}`}
                              title={`${player.name.trim()} · ${hostGuest?.id === player.id ? "drag out to return to team" : "drag to play or join the host"}`}
                              style={{
                                "--player-layer": playerIndex + 1,
                                "--player-count": namedPlayers.length,
                                "--mood-delay": `${playerIndex * -0.85}s`,
                                "--drag-x": "0px",
                                "--drag-y": "0px",
                                "--drag-rotate": "0deg",
                                "--team-base": accent.base,
                              } as CSSProperties}
                              onPointerDown={(event) => startPlayerDrag(event, player.id, team.id)}
                            >
                              {playerEffect && (
                                <span className={`scoreboard-player-prop is-${playerEffect.kind}`} aria-hidden>
                                  {playerEffect.kind === "beer" ? "🍺" : playerEffect.kind === "snow" ? "❄️" : "🎉"}
                                </span>
                              )}
                              {!travelMood
                                && !bondReaction
                                && !angryPlayers[player.id]
                                && !isSpectating
                                && !teamVisit
                                && !playerEffect
                                && playerIndex % 2 === 0
                                && playerIndex < namedPlayers.length - 1 && (
                                  <span
                                    className="scoreboard-player-chatter"
                                    style={{ "--chatter-delay": `${(playerIndex * 3.7) - 8}s` } as CSSProperties}
                                    aria-hidden
                                  >
                                    {["…", "psst", "ha!"][playerIndex % 3]}
                                  </span>
                                )}
                              {bondReaction && (
                                <span className={`scoreboard-player-bond-effects is-${bondReaction.kind}`} aria-hidden>
                                  {bondVisuals[bondReaction.kind].particles.map((particle, index) => (
                                    <i
                                      key={`${particle}-${index}`}
                                      style={{
                                        "--bond-left": `${12 + ((index * 19) % 78)}%`,
                                        "--bond-delay": `${index * -0.31}s`,
                                        "--bond-drift": `${[-13, 9, -6, 14, -10, 7, 12][index % 7]}px`,
                                        "--bond-rotate": `${[-18, 14, -9, 20, -14, 8, 17][index % 7]}deg`,
                                      } as CSSProperties}
                                    >
                                      {particle}
                                    </i>
                                  ))}
                                </span>
                              )}
                            </PlayerPill>
                          );
                          return hostGuest?.id === player.id && hostPlayerList
                            ? <Fragment key={player.id}>
                              {returningGuest?.playerId === player.id && <li className="scoreboard-player-home" aria-hidden ref={node => {
                                if (node) playerHomeElements.current.set(player.id, node);
                                else playerHomeElements.current.delete(player.id);
                              }} style={{ width: returningGuest.width }} />}
                              {createPortal(pill, hostPlayerList, player.id)}
                            </Fragment>
                            : pill;
                        })}
                      </ul>
                    ) : (
                      <span className="scoreboard-player-names">
                        {namedPlayers.map((player) => player.name.trim()).join(", ")}
                      </span>
                    )}
                  </div>
                )}
              </div>
                {scoresHidden ? (
                  <div className="scoreboard-controls scoreboard-controls-concealed" aria-label={`${team.name} score hidden; correction controls remain available`}>
                    <button className="button ghost compact" type="button" onClick={() => onAdjust(team.id, -100)} aria-label={`Subtract 100 hidden points from ${team.name}`}>−100</button>
                    <span className="scoreboard-controls-hidden"><span aria-hidden>✦</span> Score hidden</span>
                    <button className="button ghost compact" type="button" onClick={() => onAdjust(team.id, 100)} aria-label={`Add 100 hidden points to ${team.name}`}>+100</button>
                  </div>
                ) : <div className="scoreboard-controls" style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginLeft: "auto", justifyContent: "flex-end" }}>
                  <button className="button ghost compact" type="button" aria-label={`Subtract 100 points from ${team.name}`} onClick={() => {
                    holdOrder();
                    onAdjust(team.id, -100);
                  }}>−100</button>
                  <div style={{ position: "relative" }}>
                    <input
                      key={`${team.id}-${team.score}`}
                      type="number"
                      defaultValue={team.score}
                      aria-label={`Set score for ${team.name}`}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (event.target.value === "" || !Number.isFinite(value) || value === team.score) return;
                        holdOrder();
                        onSet(team.id, value);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                      style={{
                        width: "116px",
                        padding: "7px 30px 7px 8px",
                        borderRadius: "10px",
                        border: `1px solid ${accent.base}80`,
                        background: "rgba(255,255,255,0.07)",
                        color: "#f8fafc",
                        textAlign: "right",
                        fontSize: compact && rank === 1 ? "1.45rem" : "1.2rem",
                        fontWeight: 900,
                      }}
                    />
                    <span style={{ position: "absolute", right: "7px", top: "50%", transform: "translateY(-50%)", color: "var(--muted)", fontSize: "0.62rem", fontWeight: 800, pointerEvents: "none" }}>PTS</span>
                  </div>
                  <button className="button ghost compact" type="button" aria-label={`Add 100 points to ${team.name}`} onClick={() => {
                    holdOrder();
                    onAdjust(team.id, 100);
                  }}>+100</button>
                </div>}
              </div>
            );
          })}
        </div>
      )}
      <div className="scoreboard-history">
        <button className="button ghost compact" type="button" aria-expanded={showHistory && !scoresHidden}
          aria-controls="scoreboard-history-entries" onClick={() => setShowHistory(value => !value)} disabled={scoresHidden}>
          {showHistory ? "Hide history" : `History${history.length + actions.length ? ` (${history.length + actions.length})` : ""}`}
        </button>
        <div id="scoreboard-history-entries" hidden={!showHistory || scoresHidden}>
          <p className="scoreboard-history-intro">Undo individual scores here. Undo the latest question or turn draw first to step back through board turns.</p>
          {historyEntries.length === 0 && <p className="scoreboard-history-empty">No game actions yet.</p>}
          {historyEntries.map(entry => {
            const action = "kind" in entry ? entry : undefined;
            const score = "kind" in entry ? (entry.kind === "note" ? getUndoneScore(entry) : undefined) : entry;
            const drawnTeams = action?.kind === "draw" ? getDrawnTeams(action) : [];
            const undo = action
              ? (canUndoAction?.(action) && onUndoAction ? () => onUndoAction(action) : undefined)
              : (onUndo ? () => onUndo(entry.id) : undefined);
            return (
              <div key={entry.id} className="scoreboard-history-entry">
                <div className="scoreboard-history-content">
                  {score ? (
                    <>
                      <div className="scoreboard-history-head">
                        {historyTeamPill(score.teamName, score.teamId)}
                        <span className="scoreboard-history-delta" data-result={score.delta > 0 ? "gain" : score.delta < 0 ? "loss" : "even"}>
                          {`${score.delta > 0 ? "+" : score.delta < 0 ? "−" : ""}${Math.abs(score.delta)} pts`}
                        </span>
                        {action && <span className="scoreboard-history-state">Undone</span>}
                      </div>
                      <div className="scoreboard-history-reason">{score.reason}</div>
                    </>
                  ) : action && (
                    <>
                      <div className="scoreboard-history-head">
                        <strong>{drawnTeams.length ? DRAW_LABEL : action.label}</strong>
                        {action.undone && <span className="scoreboard-history-state">Undone</span>}
                      </div>
                      {drawnTeams.length > 0 && (
                        <ol className="scoreboard-history-order" aria-label="Drawn team order">
                          {drawnTeams.map((team, index) => <li key={team.id ?? index}>{historyTeamPill(team.name, team.id)}</li>)}
                        </ol>
                      )}
                    </>
                  )}
                </div>
                {undo && <button className="button ghost compact" type="button" onClick={undo}>Undo</button>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

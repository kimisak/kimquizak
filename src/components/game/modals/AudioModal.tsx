'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Question } from "@/lib/types";
import { QuestionModalActions } from "./QuestionModalActions";
import { PartialCreditActions } from "./PartialCreditActions";
import { QuestionModalHeader } from "./QuestionModalHeader";
import { buildYouTubeEmbedUrl, extractYouTubeId, getYouTubeStartSeconds } from "@/lib/youtube";
import { loadYouTubePlayerApi, type YouTubePlayer } from "@/lib/youtubePlayer";
import { getAudioAvailablePoints, getAudioReplayMode, getAudioReplayValue } from "@/lib/audioScoring";
import { getStandardAnswerCount, usesCustomScoring, type PartialCreditSelection } from "@/lib/standardScoring";

type Props = {
  question: Question;
  boardValues: readonly number[];
  currentTeamName?: string;
  currentTeamColor?: string;
  currentTeamEmoji?: string | null;
  answeringTeamName?: string;
  answeringTeamColor?: string;
  answeringTeamEmoji?: string | null;
  showAnswer: boolean;
  onRevealAnswer: () => void;
  onCorrect: () => void;
  onWrong: () => void;
  onMarkAnswers: (selection: PartialCreditSelection) => void;
  disableActions?: boolean;
  recordedPlaybackCount: number;
  lockedReplayValue?: number;
  onPlaybackStarted: (mode: "first" | "replay", replayValue: number | null) => void;
};

const DEFAULT_STOP_SECONDS = 10;

function getTextDensity(value?: string | null) {
  const length = (value || "").trim().length;
  if (length > 280) return "text-density-xlong";
  if (length > 175) return "text-density-long";
  if (length > 95) return "text-density-medium";
  return "text-density-short";
}

export function AudioModal({
  question,
  boardValues,
  answeringTeamName,
  answeringTeamColor,
  answeringTeamEmoji,
  currentTeamName,
  currentTeamColor,
  currentTeamEmoji,
  showAnswer,
  onRevealAnswer,
  onCorrect,
  onWrong,
  onMarkAnswers,
  disableActions,
  recordedPlaybackCount,
  lockedReplayValue,
  onPlaybackStarted,
}: Props) {
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const playRequestedRef = useRef(false);
  const pendingModeRef = useRef<"first" | "replay" | null>(null);
  const pendingReplayValueRef = useRef<number | null>(null);
  const onPlaybackStartedRef = useRef(onPlaybackStarted);
  const playbackOriginRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerError, setPlayerError] = useState("");
  const [listenCount, setListenCount] = useState(0);
  const [lastAttemptMode, setLastAttemptMode] = useState<"first" | "replay">("first");
  const [remaining, setRemaining] = useState<number>(question.audioStopSeconds ?? DEFAULT_STOP_SECONDS);

  const stopAfter = useMemo(
    () => Math.max(1, question.audioStopSeconds ?? DEFAULT_STOP_SECONDS),
    [question.audioStopSeconds],
  );
  const startAt = useMemo(
    () => Math.max(0, question.audioStartSeconds ?? getYouTubeStartSeconds(question.audioUrl)),
    [question.audioStartSeconds, question.audioUrl],
  );
  const embedUrl = useMemo(
    () => buildYouTubeEmbedUrl(question.audioUrl, { startSeconds: startAt }),
    [question.audioUrl, startAt],
  );
  const videoId = useMemo(() => extractYouTubeId(question.audioUrl), [question.audioUrl]);
  const startAtRef = useRef(startAt);
  const stopAfterRef = useRef(stopAfter);
  useEffect(() => {
    startAtRef.current = startAt;
    stopAfterRef.current = stopAfter;
  }, [startAt, stopAfter]);

  useEffect(() => {
    onPlaybackStartedRef.current = onPlaybackStarted;
  }, [onPlaybackStarted]);

  const clearPlaybackMonitor = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback((keepRemaining = false) => {
    playRequestedRef.current = false;
    pendingModeRef.current = null;
    pendingReplayValueRef.current = null;
    clearPlaybackMonitor();
    playerRef.current?.pauseVideo();
    setIsPlaying(false);
    setIsLoading(false);
    if (!keepRemaining) setRemaining(0);
  }, [clearPlaybackMonitor]);

  const startPlaybackMonitor = useCallback(() => {
    clearPlaybackMonitor();
    tickRef.current = setInterval(() => {
      const player = playerRef.current;
      if (!player || !playRequestedRef.current) return;
      const origin = playbackOriginRef.current;
      if (origin == null) return;
      const played = Math.max(0, player.getCurrentTime() - origin);
      const left = Math.max(0, stopAfterRef.current - played);
      setRemaining(left);
      if (left <= 0.05) stopPlayback();
    }, 100);
  }, [clearPlaybackMonitor, stopPlayback]);

  const replayMode = getAudioReplayMode(question);
  const availablePoints = getAudioAvailablePoints(question.points, recordedPlaybackCount, boardValues, lockedReplayValue);
  const replayValue = replayMode === "free" ? availablePoints : lockedReplayValue ?? getAudioReplayValue(question.points, boardValues);
  const replayEnabled = replayMode !== "off" && replayValue !== null && !question.answered;
  const replayLabel = replayMode === "free" ? "Replay without cost" : `Replay for ${replayValue} pts`;
  const hasPlayed = listenCount > 0;
  const partialCredit = usesCustomScoring(question) || getStandardAnswerCount(question) > 1;
  const canReplay = replayEnabled && hasPlayed && (replayMode === "free" || listenCount === 1);

  const startPlayback = (mode: "first" | "replay") => {
    if (!videoId || !playerRef.current || !playerReady || isLoading || isPlaying) return;
    if (mode === "first" && hasPlayed) return;
    if (mode === "replay" && !canReplay) return;
    stopPlayback(true);
    setRemaining(stopAfter);
    setPlayerError("");
    setIsLoading(true);
    setLastAttemptMode(mode);
    playRequestedRef.current = true;
    pendingModeRef.current = mode;
    pendingReplayValueRef.current = mode === "replay" ? replayValue : null;
    playbackOriginRef.current = null;
    playerRef.current.loadVideoById({ videoId, startSeconds: startAt });
  };

  useEffect(() => {
    if (!videoId || !playerHostRef.current) return;
    let cancelled = false;
    let player: YouTubePlayer | null = null;

    loadYouTubePlayerApi()
      .then((YT) => {
        if (cancelled || !playerHostRef.current) return;
        player = new YT.Player(playerHostRef.current, {
          width: 200,
          height: 200,
          videoId,
          playerVars: {
            controls: 0,
            disablekb: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              playerRef.current = event.target;
              event.target.cueVideoById({ videoId, startSeconds: startAtRef.current });
              setPlayerReady(true);
            },
            onStateChange: (event) => {
              if (!playRequestedRef.current) return;
              if (event.data === YT.PlayerState.PLAYING) {
                if (pendingModeRef.current) {
                  setListenCount(pendingModeRef.current === "replay" ? 2 : 1);
                  onPlaybackStartedRef.current(pendingModeRef.current, pendingReplayValueRef.current);
                  pendingModeRef.current = null;
                  pendingReplayValueRef.current = null;
                }
                if (playbackOriginRef.current == null) playbackOriginRef.current = event.target.getCurrentTime();
                setIsLoading(false);
                setIsPlaying(true);
                startPlaybackMonitor();
              } else if (event.data === YT.PlayerState.BUFFERING) {
                setIsLoading(true);
                setIsPlaying(false);
              } else if (event.data === YT.PlayerState.ENDED) {
                stopPlayback();
              }
            },
            onError: () => {
              playRequestedRef.current = false;
              pendingModeRef.current = null;
              pendingReplayValueRef.current = null;
              clearPlaybackMonitor();
              setIsPlaying(false);
              setIsLoading(false);
              setPlayerError("YouTube could not play this clip. No value was lost unless playback had started.");
            },
            onAutoplayBlocked: () => {
              playRequestedRef.current = false;
              pendingModeRef.current = null;
              pendingReplayValueRef.current = null;
              clearPlaybackMonitor();
              setIsPlaying(false);
              setIsLoading(false);
              setPlayerError("YouTube blocked playback. Try again; no value was lost.");
            },
          },
        });
        // Playback methods are available only after onReady publishes the player.
      })
      .catch(() => {
        if (!cancelled) setPlayerError("Could not prepare the YouTube player.");
      });

    return () => {
      cancelled = true;
      playRequestedRef.current = false;
      pendingModeRef.current = null;
      pendingReplayValueRef.current = null;
      clearPlaybackMonitor();
      player?.destroy();
      playerRef.current = null;
    };
  }, [videoId, clearPlaybackMonitor, startPlaybackMonitor, stopPlayback]);

  useEffect(() => {
    const id = setTimeout(() => {
      if (showAnswer) stopPlayback();
    }, 0);
    return () => clearTimeout(id);
  }, [showAnswer, stopPlayback]);

  useEffect(() => {
    const id = setTimeout(() => {
      stopPlayback(true);
      setIsPlaying(false);
      setRemaining(question.audioStopSeconds ?? DEFAULT_STOP_SECONDS);
    }, 0);
    return () => clearTimeout(id);
  }, [embedUrl, question.audioStopSeconds, stopPlayback]);

  const teamName = answeringTeamName || currentTeamName;
  const teamColor = answeringTeamName ? answeringTeamColor : currentTeamColor;
  const teamEmoji = answeringTeamName ? answeringTeamEmoji : currentTeamEmoji;
  const playDisabled = !embedUrl || !playerReady || isLoading || isPlaying || hasPlayed;
  const progress = Math.max(0, Math.min(1, remaining / stopAfter));
  const playerState = playerError
    ? "error"
    : isPlaying
      ? "playing"
      : isLoading
        ? "loading"
        : hasPlayed
          ? "complete"
          : playerReady
            ? "ready"
            : "preparing";
  const statusCopy = playerError
    || (!embedUrl ? "No YouTube clip configured" : null)
    || (isPlaying ? `${remaining.toFixed(1)} seconds remaining` : null)
    || (isLoading ? lastAttemptMode === "replay" ? `Preparing replay · still worth ${availablePoints} pts` : "YouTube connected · timer waits for the first sound" : null)
    || (canReplay ? `Clip complete · ${replayLabel.toLowerCase()} or answer now` : null)
    || (listenCount >= 2 ? `Replay used · ${availablePoints} pts available` : null)
    || (hasPlayed ? "Clip complete · reveal when the team has answered" : null)
    || (playerReady ? "Clip loaded and ready" : "Preparing the clip in the background");

  return (
    <article className={`card round-stage round-audio question-modal-card audio-question-modal state-${playerState}${showAnswer ? " answer-visible" : ""}`}>
      <QuestionModalHeader
        category={question.category}
        typeLabel="Guess the audio"
        points={availablePoints}
        splitQuestion={showAnswer ? undefined : question}
        teamName={teamName}
        teamColor={teamColor}
        teamEmoji={teamEmoji}
        teamLabel={showAnswer ? "Answered by" : answeringTeamName ? "Answering" : "Current team"}
      />

      <div className="question-modal-scroll audio-modal-scroll">
        {!showAnswer ? (
          <section className="audio-question-stage">
            <div className={`audio-question-copy ${getTextDensity(question.prompt)}`}>
              <span className="question-modal-eyebrow">Listen closely</span>
              <h1 className={getTextDensity(question.prompt)}>{question.prompt || "What are you listening to?"}</h1>
              <p>{replayEnabled
                ? replayMode === "free"
                  ? "You can replay the clip as often as you like for the same point value."
                  : `One replay is available. A correct answer after replay is worth ${replayValue} points.`
                : "The clip can be played once."} Its timer begins only when YouTube starts playing.</p>
            </div>

            <div className="audio-console">
              <div className="audio-console-status">
                <span className="audio-status-light" aria-hidden />
                <strong>{playerState}</strong>
                <small>{startAt > 0 ? `From ${startAt}s` : "From the beginning"} · {stopAfter}s clip</small>
              </div>

              <div className="audio-waveform" aria-hidden>
                {new Array(32).fill(0).map((_, index) => (
                  <span
                    key={index}
                    style={{
                      "--audio-bar": `${24 + ((index * 17) % 70)}%`,
                      "--audio-delay": `${(index % 8) * -90}ms`,
                    } as CSSProperties}
                  />
                ))}
              </div>

              <div className="audio-play-cluster">
                <button
                  className="audio-play-control"
                  type="button"
                  onClick={() => startPlayback("first")}
                  disabled={playDisabled}
                  aria-label={isPlaying ? "Audio is playing" : hasPlayed ? "Audio clip has been played" : "Play audio clip"}
                  style={{ "--audio-progress": `${progress * 360}deg` } as CSSProperties}
                >
                  <span className="audio-play-control-core" aria-hidden>
                    {isLoading ? "···" : isPlaying ? "♫" : hasPlayed ? "✓" : "▶"}
                  </span>
                </button>
                <strong>{isLoading ? "Connecting" : isPlaying ? "Now playing" : listenCount >= 2 ? (canReplay ? "Ready to replay" : "Replay used") : hasPlayed ? "Played once" : "Play clip"}</strong>
                <small>{statusCopy}</small>
              </div>

              <div className="audio-console-footer">
                <span>{isPlaying ? `${remaining.toFixed(1)} / ${stopAfter.toFixed(1)} sec` : `${availablePoints} pts available${availablePoints < question.points ? ` · ${question.points} original` : ""}`}</span>
                <div className="audio-console-controls">
                  {canReplay && (
                    <button className="audio-replay-control" type="button" onClick={() => startPlayback("replay")} disabled={!playerReady || isLoading || isPlaying}>
                      ↻ {replayLabel}
                    </button>
                  )}
                  <button className="audio-stop-control" type="button" onClick={() => stopPlayback()} disabled={!isPlaying && !isLoading}>
                    ■ Stop
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="audio-answer-stage">
            <div className={`audio-answer-copy ${getTextDensity(`${question.answer ?? ""} ${question.prompt ?? ""}`)}`}>
              <span className="question-modal-eyebrow">Answer</span>
              <h1 className={getTextDensity(question.answer)}>{question.answer || "No answer provided."}</h1>
              {question.prompt && <p className={getTextDensity(question.prompt)}><span>Original prompt</span>{question.prompt}</p>}
            </div>
            <div className="audio-answer-video">
              {embedUrl ? (
                <iframe
                  title="Answer video"
                  src={embedUrl}
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <div>No video provided.</div>
              )}
            </div>
          </section>
        )}

        <div className="audio-player-host" aria-hidden>
          <div ref={playerHostRef} />
        </div>
      </div>

      {showAnswer && partialCredit ? (
        <PartialCreditActions question={question} availablePoints={availablePoints}
          onApply={onMarkAnswers} disabled={disableActions} />
      ) : <QuestionModalActions
        revealed={showAnswer}
        onReveal={onRevealAnswer}
        onCorrect={onCorrect}
        onWrong={onWrong}
        disabled={disableActions}
      />}
    </article>
  );
}

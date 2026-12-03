'use client';

import { useRef, useState, type CSSProperties } from "react";
import type { OrderingCard, OrderingSlot } from "@/lib/ordering";
import { useFitTimelineTrack } from "@/hooks/useFitTimelineTrack";
import { TeamPill } from "@/components/game/TeamPill";
import { QuestionModalHeader } from "./QuestionModalHeader";

type Props = {
  category?: string;
  kind: "timeline" | "sort";
  anchor: OrderingCard;
  isExactDate?: boolean;
  currentTeamId?: string;
  currentTeamName?: string;
  currentTeamColor?: string;
  currentTeamEmoji?: string | null;
  queue: OrderingCard[];
  placed: OrderingCard[];
  totalCount: number;
  onPlace: (slot: OrderingSlot) => void;
  lastPlacementCorrect?: boolean;
  onClose: () => void;
  disableActions?: boolean;
  scoreResults?: Array<{
    teamId: string;
    teamName: string;
    teamColor: string;
    teamEmoji?: string | null;
    correctCount: number;
    wrongCount: number;
    points: number;
  }>;
  points?: number;
  rotateInfo: boolean;
  title?: string | null;
};

export function OrderingModal({
  category,
  kind,
  anchor,
  isExactDate,
  currentTeamId,
  currentTeamName,
  currentTeamColor,
  currentTeamEmoji,
  queue,
  placed,
  totalCount,
  onPlace,
  lastPlacementCorrect,
  onClose,
  disableActions,
  scoreResults = [],
  points,
  rotateInfo,
  title,
}: Props) {
  const [isDragging, setIsDragging] = useState(false);
  const dragPreviewRef = useRef<HTMLDivElement | null>(null);
  const activeEvent = queue[0];
  const isSort = kind === "sort";
  const trackViewportRef = useFitTimelineTrack(!isSort, anchor, placed);
  const showTeams = isSort || rotateInfo;
  const typeLabel = isSort ? "Sort" : "Timeline";
  const itemLabel = isSort ? "item" : "event";
  const combined = [anchor, ...placed].sort((a, b) => a.position - b.position);

  const groups = combined.reduce<
    Array<{
      position: number;
      events: typeof combined;
      startIndex: number;
    }>
  >((accumulator, event, index) => {
    const previous = accumulator[accumulator.length - 1];
    if (previous && previous.position === event.position) {
      previous.events.push(event);
    } else {
      accumulator.push({ position: event.position, events: [event], startIndex: index });
    }
    return accumulator;
  }, []);

  const completedCount = totalCount - queue.length;
  const progressLabel = rotateInfo ? `${itemLabel}s placed` : `${itemLabel}s played`;
  const timelineDensity = groups.length > 12 ? "dense" : groups.length > 6 ? "compact" : "comfortable";
  const timelineCapacity = totalCount > 12 ? "dense" : totalCount > 6 ? "compact" : "comfortable";
  const largestStack = Math.max(1, ...groups.map((group) => group.events.length));
  const timelineStack = largestStack > 4 ? "deep" : largestStack > 1 ? "stacked" : "single";
  const isComplete = !activeEvent;
  const distributedPoints = scoreResults.reduce((sum, result) => sum + result.points, 0);
  const compactScores = showTeams && scoreResults.length >= 4;
  const scoreLabel = isComplete ? (showTeams ? "Final distribution" : "Final score") : `${typeLabel} score`;
  const hiddenAnswer = isSort ? "" : ` without revealing its ${isExactDate ? "date" : "year"}`;
  const missInstruction = rotateInfo
    ? `A missed card goes to the back of the deck${hiddenAnswer}. The next team takes the next card.`
    : "A missed card is discarded and its share goes unawarded. The same team takes the next card.";
  const instruction = `${isSort ? "The highlighted starting item is already placed. Drag the next card or choose a + slot. " : ""}A correct placement earns one share of the points. ${missInstruction}`;
  const cardStatus = lastPlacementCorrect === false && !rotateInfo
    ? "Incorrect · Card discarded"
    : isSort && lastPlacementCorrect !== undefined
      ? lastPlacementCorrect ? "Correct · Place this item" : "Incorrect · Place this item"
      : `Place this ${itemLabel}`;

  const Slot = isSort ? "button" : "div";
  const renderDropZone = (index: number, key: string) => {
    const neighbor = combined[index === 0 ? 0 : index - 1];
    return (
      <Slot
        key={key}
        type={isSort ? "button" : undefined}
        className={`timeline-drop-zone${disableActions ? " disabled" : ""}`}
        role={isSort ? undefined : "group"}
        disabled={isSort ? disableActions : undefined}
        aria-label={isSort
          ? `Place ${index === 0 ? "before" : "after"} ${neighbor.revealedText ?? neighbor.text}`
          : "Timeline placement slot"}
        onClick={isSort ? () => onPlace({ index }) : undefined}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (!disableActions) onPlace({ index });
        }}
      >
        <span aria-hidden>+</span>
      </Slot>
    );
  };

  return (
    <article className={`card round-stage round-timeline question-modal-card timeline-question-modal${isSort ? " sort-question-modal" : " timeline-viewport-fit"} timeline-density-${timelineDensity} timeline-capacity-${timelineCapacity} timeline-stack-${timelineStack}${isDragging ? " is-dragging" : ""}`}>
      <QuestionModalHeader
        category={category || ""}
        typeLabel={typeLabel}
        points={points ?? 0}
        teamName={showTeams && !isComplete ? currentTeamName : undefined}
        teamColor={currentTeamColor}
        teamEmoji={currentTeamEmoji}
        teamLabel="Placing now"
      />

      <div className="question-modal-scroll timeline-modal-scroll">
        <section className="timeline-stage">
          <header className="timeline-intro">
            <div className="timeline-intro-copy">
              <span className="question-modal-eyebrow">{isSort ? "Put the items in order" : "Build the chronology"}</span>
              <h1>{title || "Place each event where it belongs"}</h1>
              <p>{instruction}</p>
            </div>
            <div className="timeline-progress" aria-label={`${completedCount} of ${totalCount} ${progressLabel}`}>
              <strong>{completedCount}<span>/{totalCount}</span></strong>
              <small>{progressLabel}</small>
              <div aria-hidden><span style={{ width: `${totalCount ? (completedCount / totalCount) * 100 : 0}%` }} /></div>
            </div>
          </header>

          <section className={`timeline-live-scores${isComplete ? " final" : ""}${compactScores ? " compact-teams" : ""}`} aria-label={`Current ${typeLabel} scores`}>
            <div className="timeline-live-score-label">
              <small>{scoreLabel}</small>
              <strong>{distributedPoints}<span>/{points ?? 0}</span></strong>
            </div>
            {showTeams && (
              <div className="timeline-live-score-teams">
                {scoreResults.map((result) => {
                  const isAnswering = !isComplete && result.teamId === currentTeamId;
                  return (
                    <div
                      className={`timeline-live-score${isAnswering ? " is-answering" : ""}`}
                      key={result.teamId}
                      style={{ "--timeline-team-color": result.teamColor } as CSSProperties}
                      aria-current={isAnswering ? "true" : undefined}
                      title={isAnswering ? `${result.teamName} · Answering now` : compactScores ? result.teamName : undefined}
                    >
                      <TeamPill name={result.teamName} color={result.teamColor} emoji={result.teamEmoji || "⭐️"} />
                      <small>
                        {result.correctCount} correct
                        {!compactScores && result.wrongCount > 0 ? ` · ${result.wrongCount} wrong` : ""}
                      </small>
                      <strong>{result.points}<span> pts</span></strong>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="timeline-board">
            <div className="timeline-direction" aria-hidden>
              <span>{isSort ? "First" : "Earlier"}</span>
              <i />
              <span>{isSort ? "Last" : "Later"}</span>
            </div>
            <div className="timeline-track-scroll" ref={trackViewportRef}>
              <div className={`timeline-track density-${timelineDensity}${groups.length === 1 ? " is-starting" : ""}`}
                style={isSort ? undefined : { "--timeline-group-count": groups.length } as CSSProperties}>
                {(queue.length > 0 || !isSort) && renderDropZone(0, "timeline-start")}
                {groups.map((group) => {
                  const side = group.position === anchor.position ? "center" : group.position < anchor.position ? "left" : "right";
                  const status = group.events.some((event) => event !== anchor) ? "correct" : "pending";
                  const nextIndex = group.startIndex + group.events.length;

                  return (
                    <div className="timeline-track-step" key={group.position}
                      style={isSort ? undefined : { "--timeline-group-weight": Math.min(4, group.events.length) } as CSSProperties}>
                      <div
                        className={`timeline-year-card side-${side} status-${status}`}
                        onDragOver={isSort ? undefined : (event) => event.preventDefault()}
                        onDrop={isSort ? undefined : (event) => {
                          event.preventDefault();
                          setIsDragging(false);
                          if (!disableActions) onPlace({ index: group.startIndex, onPosition: group.position });
                        }}
                      >
                        {isSort && side === "center" && <strong className="sort-starting-label">Starting item</strong>}
                        {group.events[0].positionLabel && (
                          <strong className={isExactDate ? "timeline-year timeline-date" : "timeline-year"}>
                            {group.events[0].positionLabel}
                          </strong>
                        )}
                        <div className="timeline-year-events">
                          {group.events.map((event, eventIndex) => (
                            <div className={`timeline-year-event${event === anchor ? "" : " correct"}`} key={`${event.id}-${eventIndex}`}>
                              {event.revealedText ?? event.text}
                              {event !== anchor && <small>Correct</small>}
                            </div>
                          ))}
                        </div>
                      </div>
                      {(queue.length > 0 || !isSort) && renderDropZone(nextIndex, `timeline-slot-${group.position}`)}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer className={`timeline-event-dock${activeEvent ? " has-event" : " complete"}`}>
        {activeEvent ? (
          <div
            className="timeline-active-event"
            draggable={!disableActions}
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", activeEvent.id);
              event.dataTransfer.effectAllowed = "move";
              if (dragPreviewRef.current) {
                event.dataTransfer.setDragImage(dragPreviewRef.current, 24, 24);
              }
              setIsDragging(true);
            }}
            onDragEnd={() => setIsDragging(false)}
          >
            <span className="timeline-event-grip" aria-hidden>⠿</span>
            <div>
              <small role={isSort || !rotateInfo ? "status" : undefined}>{cardStatus}</small>
              <strong>{activeEvent.text || "(No description)"}</strong>
            </div>
            <span className="timeline-drag-cue">{isSort ? "Drag or choose a slot" : "Drag to the timeline"} <b aria-hidden>↑</b></span>
          </div>
        ) : distributedPoints > 0 ? (
          <div className="timeline-result winner">
            <span aria-hidden>✦</span>
            <strong>{typeLabel} complete</strong>
            <b>{distributedPoints} points distributed</b>
          </div>
        ) : (
          <div className="timeline-result no-winner">
            <span aria-hidden>◇</span>
            <strong>{typeLabel} complete</strong>
            <b>No points awarded</b>
          </div>
        )}
        {!activeEvent && (
          <button className="button primary timeline-close" type="button" onClick={onClose}>
            Close
          </button>
        )}
      </footer>

      {activeEvent && (
        <div ref={dragPreviewRef} className="timeline-drag-preview" aria-hidden>
          <span>⠿</span>
          <div>
            <small>{typeLabel} {itemLabel}</small>
            <strong>{activeEvent.text || "(No description)"}</strong>
          </div>
        </div>
      )}
    </article>
  );
}

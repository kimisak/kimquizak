'use client';

import { memo, type CSSProperties } from "react";
import { getAudioReplayMode, getAudioReplayValue } from "@/lib/audioScoring";
import { getConnectionsGrid } from "@/lib/connections";
import { getMcqRequiredCorrect } from "@/lib/mcq";
import { getSortCards } from "@/lib/ordering";
import { isQuestionReady } from "@/lib/questionValidation";
import { getStandardAnswerCount, usesCustomScoring } from "@/lib/standardScoring";
import { getTimelineEvents } from "@/lib/timeline";
import type { Question, QuestionKind } from "@/lib/types";

type TypeInfo = { label: string; accent: string };

function describeOptions(question: Question, pointValues: number[]): string {
  switch (question.type) {
    case "mcq": {
      const details = [`${question.mcqOptions?.filter(option => option.trim()).length ?? 0} choices`];
      const required = getMcqRequiredCorrect(question);
      if (required > 1) details.push(`${required} correct needed`);
      if (question.mcqShuffleOptions) details.push("Shuffled");
      return details.join(" · ");
    }
    case "timeline":
      return `${getTimelineEvents(question).length} events · ${question.timelinePrecision === "date" ? "Exact dates" : "Years"}`;
    case "sort":
      return `${getSortCards(question).length} items${question.sortItemDetails ? " · Values / clues" : ""}`;
    case "trivia":
      return `${question.triviaItems?.length ?? 0} questions · ${question.triviaMode === "single" ? "One team" : "All teams"}`;
    case "connections": {
      const { rows, columns } = getConnectionsGrid(question.connectionsGrid);
      return `${columns} × ${rows} grid`;
    }
    case "imageReveal":
      return { zoom: "Zoom", blur: "Blur", noise: "Pixelation", areas: "Areas" }[question.imageRevealStyle ?? "zoom"];
    case "lyrics":
      return `${question.lyricsSegments?.filter(line => line.trim()).length ?? 0} reveal lines · ${question.lyricsPlayStyle === "paid-reveals" ? "Paid reveals" : "Beat for Beat"}`;
    case "geoguesser":
      return { timed: "Timed", look: "Look and zoom", free: "Free explore", stage: "Explore and guess" }[question.geoExplorationMode ?? "timed"];
    case "joker":
      return `${question.jokerCount ?? 5} circles · ${question.jokerMin ?? 1}–${question.jokerMax ?? 9}`;
    case "audio":
    case "booby":
    case "standard":
    case undefined: {
      const details = [];
      const count = getStandardAnswerCount(question);
      if (usesCustomScoring(question)) details.push("Custom points");
      else if (count > 1) details.push(`${count} point splits`);
      if (question.type === "audio") {
        const replay = getAudioReplayMode(question);
        if (replay === "free") details.push("Free replay");
        if (replay === "reduced" && getAudioReplayValue(question.points, pointValues) !== null) details.push("Reduced replay");
      }
      if (question.type === "booby" && question.challengeTimerSeconds) {
        details.push(question.challengeTimerMode === "countup" ? "Count-up" : "Countdown");
      }
      return details.join(" · ");
    }
  }
}

export const QuestionOverview = memo(function QuestionOverview({ categories, questions, typeInfo, revealLabels }: {
  categories: string[];
  questions: Question[];
  typeInfo: Record<QuestionKind, TypeInfo>;
  revealLabels: ReadonlyMap<string, string>;
}) {
  if (!questions.length) return null;

  const pointValues = [...new Set(questions.map(question => question.points))].sort((a, b) => a - b);
  const availableTypes = Object.keys(typeInfo) as QuestionKind[];
  const categorySlots = new Map<string, Map<number, Question>>();
  const typeCounts = new Map<QuestionKind, number>();
  for (const question of questions) {
    const type = question.type ?? "standard";
    typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
    const slots = categorySlots.get(question.category) ?? new Map<number, Question>();
    slots.set(question.points, question);
    categorySlots.set(question.category, slots);
  }
  const readyCount = questions.filter(isQuestionReady).length;
  const breakdown = [...typeCounts].sort(([a, aCount], [b, bCount]) =>
    bCount - aCount || typeInfo[a].label.localeCompare(typeInfo[b].label),
  );
  const unusedTypes = availableTypes
    .filter(type => !typeCounts.has(type))
    .sort((a, b) => typeInfo[a].label.localeCompare(typeInfo[b].label));

  return (
    <section className="backup-drawer question-overview" aria-labelledby="question-overview-title">
      <h2 id="question-overview-title">Quiz overview</h2>
      <p>
        {questions.length} {questions.length === 1 ? "question" : "questions"} across {categories.length} {categories.length === 1 ? "category" : "categories"}.
        {" "}{readyCount} ready to play. {typeCounts.size} of {availableTypes.length} question types used.
      </p>
      <div className="question-overview-table-wrap" role="region" aria-label="Question types by category and points" tabIndex={0}>
        <table className="question-overview-table" aria-label="Board overview">
          <thead>
            <tr>
              <th scope="col">Points</th>
              {categories.map(category => {
                const slots = categorySlots.get(category);
                const typeCount = new Set(Array.from(slots?.values() ?? [], question => question.type ?? "standard")).size;
                return (
                  <th key={category} scope="col">
                    {category}<small>{typeCount} {typeCount === 1 ? "type" : "types"}</small>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pointValues.map(points => (
              <tr key={points}>
                <th scope="row">{points} pts</th>
                {categories.map(category => {
                  const question = categorySlots.get(category)?.get(points);
                  if (!question) return <td key={category} aria-label="Empty slot">—</td>;
                  const info = typeInfo[question.type ?? "standard"];
                  const details = describeOptions(question, pointValues);
                  const revealLabel = revealLabels.get(question.id);
                  return (
                    <td key={category}>
                      <span className="question-overview-type" style={{ "--overview-accent": info.accent } as CSSProperties}>
                        {info.label}
                      </span>
                      {details && <small>{details}</small>}
                      {revealLabel && <div className="question-overview-reveal"><span className="question-reveal-badge">{revealLabel}</span></div>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Questions by type</h3>
      <ul className="question-overview-counts">
        {breakdown.map(([type, count]) => <li key={type}>{typeInfo[type].label} <strong>{count}</strong></li>)}
      </ul>
      <h3 id="question-overview-unused">Unused question types</h3>
      {unusedTypes.length ? (
        <ul className="question-overview-counts" aria-labelledby="question-overview-unused">
          {unusedTypes.map(type => <li key={type}>{typeInfo[type].label}</li>)}
        </ul>
      ) : <p>All question types are used.</p>}
    </section>
  );
});

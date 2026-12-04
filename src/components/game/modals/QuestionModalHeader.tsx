'use client';

import { TeamPill } from "@/components/game/TeamPill";
import { getPointSplitShares } from "@/lib/standardScoring";
import type { Question } from "@/lib/types";

type Props = {
  category: string;
  typeLabel: string;
  points: number;
  splitQuestion?: Question;
  teamName?: string;
  teamColor?: string;
  teamEmoji?: string | null;
  teamLabel?: string;
};

export function QuestionModalHeader({
  category,
  typeLabel,
  points,
  splitQuestion,
  teamName,
  teamColor,
  teamEmoji,
  teamLabel = "Answering",
}: Props) {
  const splits = splitQuestion ? getPointSplitShares(splitQuestion, points) : [];
  return (
    <header className="question-modal-header">
      <div className="question-modal-heading">
        <span>{category ? `${category} · ${typeLabel}` : typeLabel}</span>
        <strong>{points}<small> pts</small></strong>
        {splits.length > 1 && (
          <span className="question-modal-point-splits">
            {splits.length} splits · {splits.join(" + ")} pts
          </span>
        )}
      </div>
      {teamName && (
        <div className="question-modal-team-context">
          <small>{teamLabel}</small>
          <TeamPill name={teamName} color={teamColor} emoji={teamEmoji} />
        </div>
      )}
    </header>
  );
}

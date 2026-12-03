'use client';

import { useState } from "react";
import type { Question } from "@/lib/types";
import { getCustomAnswerPoints, getPartialCreditAward, getStandardAnswerCount, getStandardPoints, usesCustomScoring, type PartialCreditSelection } from "@/lib/standardScoring";

export function PartialCreditActions({ question, availablePoints = question.points, onApply, disabled }: {
  question: Question;
  availablePoints?: number;
  onApply: (selection: PartialCreditSelection) => void;
  disabled?: boolean;
}) {
  const [correctCount, setCorrectCount] = useState(0);
  const [marked, setMarked] = useState<number[]>([]);
  const answerCount = getStandardAnswerCount(question);
  const awardedPoints = getStandardPoints({ ...question, points: availablePoints }, correctCount);

  if (usesCustomScoring(question) && question.customScoring) {
    const scoring = question.customScoring;
    const selection = { answers: marked };
    const shares = getCustomAnswerPoints(question, availablePoints);
    const award = getPartialCreditAward(question, selection, availablePoints);
    return (
      <footer className="question-modal-actions standard-marking-actions custom-marking-actions">
        <fieldset className="custom-marking-answers" disabled={disabled}>
          <legend>Mark correct answers</legend>
          <div className="custom-marking-picks">
            {scoring.answers.map((answer, index) => (
              <label key={index} className="custom-marking-choice">
                <input type="checkbox" checked={marked.includes(index)} onChange={event => {
                  const checked = event.target.checked;
                  setMarked(previous => checked ? [...previous, index] : previous.filter(item => item !== index));
                }} />
                <span>{answer.label}</span><strong>{shares[index]} pts</strong>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="standard-marking-controls">
          <output className="custom-marking-total" aria-live="polite">{award?.points ?? 0} pts</output>
          <button className="button question-reveal-answer standard-marking-award" type="button"
            disabled={disabled || !award} onClick={() => onApply(selection)}>Apply &amp; continue</button>
        </div>
      </footer>
    );
  }

  return (
    <footer className="question-modal-actions standard-marking-actions">
      <div className="standard-marking-summary">
        <div className="standard-marking-heading">
          <span className="question-modal-eyebrow">Host marking</span>
          <strong>How many answers were correct?</strong>
        </div>
        <p>{availablePoints} pts split across {answerCount} answers.</p>
      </div>
      <div className="standard-marking-controls" role="group" aria-label="Select score and apply">
        <button className="standard-marking-cycle" type="button"
          aria-label={`${awardedPoints} pts, ${correctCount} of ${answerCount} correct. Click to increase`}
          title="Click to add one correct answer; full marks wrap back to zero"
          disabled={disabled}
          onClick={() => setCorrectCount(count => (count + 1) % (answerCount + 1))}>
          <strong>{awardedPoints} pts</strong>
          <span>{correctCount} / {answerCount} correct <span aria-hidden>↻</span></span>
        </button>
        <button className="button question-reveal-answer standard-marking-award" type="button"
          disabled={disabled}
          onClick={() => onApply(correctCount)}>
          Apply &amp; continue
        </button>
      </div>
    </footer>
  );
}

import type { Question, ScoringAnswer } from "./types";

export const STANDARD_MAX_ANSWERS = 12;

type ScoredQuestion = Pick<Question, "points" | "standardAnswerCount" | "customScoring">;
export type PartialCreditSelection = number | { answers: number[] };

export function usesCustomScoring(question: Pick<Question, "customScoring">): boolean {
  return question.customScoring !== undefined && question.customScoring?.enabled !== false;
}

function isScoringAnswer(answer?: ScoringAnswer): boolean {
  return typeof answer?.label === "string" && !!answer.label.trim()
    && Number.isSafeInteger(answer.points) && answer.points > 0;
}

export function getCustomScoringIssues(question: ScoredQuestion): string[] {
  const scoring = question.customScoring;
  if (!usesCustomScoring(question)) return [];
  if (!Array.isArray(scoring?.answers) || scoring.answers.length < 1 || scoring.answers.length > STANDARD_MAX_ANSWERS) {
    return [`Add 1–${STANDARD_MAX_ANSWERS} answers for custom scoring`];
  }
  const issues: string[] = [];
  const assigned = scoring.answers.reduce((sum, answer) => sum
    + (Number.isSafeInteger(answer?.points) && answer.points > 0 ? answer.points : 0), 0);
  if (!scoring.answers.every(isScoringAnswer)) {
    issues.push("Give every scoring answer a label and positive whole-number points");
  }
  if (assigned > question.points) {
    issues.push(`Answer points exceed the ${question.points}-point tile value`);
  } else if (assigned !== question.points && issues.length === 0) {
    issues.push(`Regular answers must add up to ${question.points} points`);
  }
  return issues;
}

export function getPartialCreditAward(question: ScoredQuestion, selection: PartialCreditSelection) {
  const scoring = question.customScoring;
  if (typeof selection === "number") {
    const count = getStandardAnswerCount(question);
    if (usesCustomScoring(question) || !Number.isInteger(selection) || selection < 0 || selection > count) return null;
    return { points: getStandardPoints(question, selection), reason: `${selection}/${count} correct answers` };
  }
  if (!scoring || !usesCustomScoring(question) || getCustomScoringIssues(question).length) return null;
  const picked = new Set(selection.answers);
  if (picked.size !== selection.answers.length
    || [...picked].some(index => !Number.isInteger(index) || index < 0 || index >= scoring.answers.length)) return null;
  const points = scoring.answers.reduce((total, answer, index) => picked.has(index) ? total + answer.points : total, 0);
  return { points, reason: `${picked.size}/${scoring.answers.length} correct answers` };
}

export function getStandardAnswerCount(question: Pick<Question, "standardAnswerCount">): number {
  const count = question.standardAnswerCount ?? 1;
  return Number.isInteger(count) && count >= 1 && count <= STANDARD_MAX_ANSWERS ? count : 1;
}

export function getStandardPoints(question: Pick<Question, "standardAnswerCount" | "points">, correctCount: number): number {
  const count = getStandardAnswerCount(question);
  if (!Number.isInteger(correctCount) || correctCount < 0 || correctCount > count) return 0;
  return Math.floor(Math.max(0, Math.round(question.points)) * correctCount / count);
}

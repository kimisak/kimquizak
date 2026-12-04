import type { Question } from "@/lib/types";
import { isQuestionReady } from "@/lib/questionValidation";
import type { BoardRevealRule, BoardRevealRules } from "@/lib/settings";

export const OWN_CATEGORY = "__own_category__";

export function getQuestionRevealRules(
  question: Question,
  config?: BoardRevealRules,
  finalRowPoints?: number,
  finalCategoryPoints?: Map<string, number>,
): BoardRevealRule[] {
  const hasFinalRow = Boolean(finalRowPoints && config?.rows?.[String(finalRowPoints)]);
  const finalCategory = hasFinalRow ? undefined : Object.keys(config?.categories ?? {})[0];
  const questionRule = question.points === finalCategoryPoints?.get(question.category)
    ? config?.questions?.[question.id]
    : undefined;
  const normalizedQuestionRule: BoardRevealRule | undefined = questionRule?.when === "category-complete"
    ? { when: "category-complete", category: OWN_CATEGORY }
    : questionRule;
  const candidates: Array<BoardRevealRule | undefined> = [
    finalCategory === question.category ? { when: "board-complete" } : undefined,
    hasFinalRow && question.points === finalRowPoints && normalizedQuestionRule?.when !== "category-complete"
      ? { when: "board-complete" } : undefined,
    normalizedQuestionRule,
  ];
  return candidates.filter((rule): rule is BoardRevealRule => Boolean(rule));
}

export function getBoardRevealEntries(questions: Question[], config?: BoardRevealRules) {
  const finalRowPoints = Math.max(0, ...questions.map((question) => question.points));
  const finalCategoryPoints = new Map<string, number>();
  questions.forEach((question) => finalCategoryPoints.set(
    question.category,
    Math.max(question.points, finalCategoryPoints.get(question.category) ?? 0),
  ));
  return questions.map(question => {
    const rules = getQuestionRevealRules(question, config, finalRowPoints, finalCategoryPoints);
    const waitsForBoard = rules.some(rule => rule.when === "board-complete");
    return { question, rules, waitsForBoard };
  });
}

/** Board finales wait for every playable question outside the board finale. */
export function getVisibleBoardQuestions(questions: Question[], config?: BoardRevealRules): Question[] {
  const entries = getBoardRevealEntries(questions, config);
  const playable = entries.filter(entry => isQuestionReady(entry.question));
  const beforeBoardFinale = playable.filter(entry => !entry.waitsForBoard);
  const boardComplete = beforeBoardFinale.length > 0 && beforeBoardFinale.every(entry => entry.question.answered);

  return entries.filter(({ question, rules, waitsForBoard }) => rules.every(rule => {
    if (rule.when === "board-complete") return boardComplete;
    const source = rule.category === OWN_CATEGORY ? question.category : rule.category;
    // A question outside the board finale cannot depend on a tile in that finale.
    const candidates = waitsForBoard ? playable : beforeBoardFinale;
    const prerequisites = candidates.filter(entry => entry.question.category === source && entry.question.id !== question.id);
    return prerequisites.every(entry => entry.question.answered);
  })).map(entry => entry.question);
}

import { getConnectionsIssues } from "@/lib/connections";
import { MCQ_MIN_OPTIONS, MCQ_MAX_OPTIONS, getMcqCorrectIndexes, getMcqRequiredCorrect } from "@/lib/mcq";
import type { Question } from "@/lib/types";
import { parseStreetViewSource } from "@/lib/geoguesser";
import { extractYouTubeId } from "@/lib/youtube";
import { getImageRevealAreas, getImageAreaPlayableIndexes } from "@/lib/imageReveal";
import { getCustomScoringIssues, STANDARD_MAX_ANSWERS, usesCustomScoring } from "@/lib/standardScoring";
import { getTimelineAnchor, getTimelineEvents, getTimelinePosition } from "@/lib/timeline";
import { getSortCards } from "@/lib/ordering";

function hasText(value: string | null | undefined): boolean {
  return Boolean(value?.trim());
}

export function getQuestionIssues(question: Question): string[] {
  const type = question.type ?? "standard";
  const issues: string[] = [];

  if (type === "standard" || type === "booby" || type === "audio") {
    if (usesCustomScoring(question)) {
      issues.push(...getCustomScoringIssues(question));
    } else if (question.standardAnswerCount !== undefined && (!Number.isInteger(question.standardAnswerCount)
      || question.standardAnswerCount < 1 || question.standardAnswerCount > STANDARD_MAX_ANSWERS)) {
      issues.push(`Choose between 1 and ${STANDARD_MAX_ANSWERS} answers for split scoring`);
    }
  }

  if (type === "connections") return getConnectionsIssues(question);

  if (type === "joker") return issues;

  if (type === "trivia") {
    const items = question.triviaItems ?? [];
    if (items.length < 2) issues.push("Add at least two questions to the trivia round");
    if (items.some(item => !item.id || !hasText(item.prompt) || !hasText(item.answer))) issues.push("Every trivia question needs a question and answer");
    if (new Set(items.map(item => item.id)).size !== items.length) issues.push("Trivia questions must have unique IDs");
    return issues;
  }

  if (type === "imageReveal") {
    if (!question.imageData) issues.push("Add the image to reveal");
    if (!hasText(question.answer)) issues.push("Add the answer");
    if (question.imageRevealStyle === "areas") {
      const areas = getImageRevealAreas(question);
      if (areas.length < 2 || areas.some(tiles => !tiles.length)) issues.push("Paint at least two areas, with tiles in every numbered area");
      if (areas.some(tiles => tiles.length) && getImageAreaPlayableIndexes(question).length < areas.filter(tiles => tiles.length).length) issues.push("Each area must reveal a covered cell. Reduce opening clues or redraw the area");
      if (question.imageRevealAreaMode === "limited" && question.points < areas.length) issues.push("Use fewer areas or more points so every guess can have a lower positive reward");
    }
    return issues;
  }

  if (type === "booby") {
    if (!hasText(question.prompt)) issues.push("Add the challenge instructions");
    return issues;
  }

  if (type === "sort") {
    const cards = getSortCards(question);
    const normalize = (text: string) => text.normalize().toLowerCase().replace(/\s+/g, " ");
    if (!hasText(question.prompt)) issues.push("Add a prompt that explains how to sort the items");
    if (cards.length < 2) issues.push("Add at least two items to sort");
    if (cards.some(({ revealedText }) => !revealedText)) issues.push("Give every item a label");
    if (new Set(cards.map(({ revealedText }) => normalize(revealedText))).size !== cards.length) {
      issues.push("Use a distinct label for each item");
    } else if (new Set(cards.map(({ text }) => normalize(text))).size !== cards.length) {
      issues.push("Use a distinct clue or label on each card");
    }
    return issues;
  }

  if (type === "timeline") {
    const precision = question.timelinePrecision ?? "year";
    const events = getTimelineEvents(question);
    if (precision === "date" && getTimelinePosition(getTimelineAnchor(question), precision) === null) {
      issues.push("Enter a valid center date in YYYY-MM-DD format");
    }
    if (events.length < 2) issues.push("Add at least two timeline events");
    if (events.some((event) => !hasText(event.text) || getTimelinePosition(event, precision) === null)) {
      issues.push(precision === "date"
        ? "Every event needs a valid date in YYYY-MM-DD format and a prompt"
        : "Every event needs a year and prompt");
    }
    return issues;
  }

  if (type === "lyrics") {
    if (!(question.lyricsSegments ?? []).some(hasText)) issues.push("Add reveal lines");
    if (!hasText(question.answer)) issues.push("Add the answer");
    return issues;
  }

  if (type === "geoguesser") {
    if (!parseStreetViewSource(question.mapEmbedUrl)) {
      issues.push("Add a Google Street View link with coordinates");
    }
    if (!hasText(question.answer)) issues.push("Add the location answer");
    return issues;
  }

  if (type === "audio") {
    if (!hasText(question.prompt)) issues.push("Add a clue");
    if (!extractYouTubeId(question.audioUrl)) issues.push("Add a valid YouTube source");
    if (!hasText(question.answer)) issues.push("Add the answer");
    if ((question.audioStopSeconds ?? 10) < 1) issues.push("Set a clip length");
    return issues;
  }

  if (type === "mcq") {
    if (!hasText(question.prompt) && !question.imageData) issues.push("Add a question or image");
    const options = question.mcqOptions ?? [];
    if (options.length < MCQ_MIN_OPTIONS || options.length > MCQ_MAX_OPTIONS || options.some((option) => !hasText(option))) {
      issues.push("Complete between 2 and 12 answer options");
    }
    const correct = getMcqCorrectIndexes(question);
    if (!correct.length || new Set(correct).size !== correct.length || correct.some(index => !Number.isInteger(index) || index < 0 || index >= options.length)) issues.push("Choose the correct option");
    const required = getMcqRequiredCorrect(question);
    if (!Number.isInteger(required) || required < 1 || required > correct.length) issues.push("Choose how many correct answers must be found");
    return issues;
  }

  if (!hasText(question.prompt) && !question.imageData) issues.push("Add a question or image");
  if (!hasText(question.answer) && !question.answerImageData
    && (type !== "standard" || !usesCustomScoring(question))) issues.push("Add the answer");
  return issues;
}

export function isQuestionReady(question: Question | undefined): question is Question {
  return Boolean(question && getQuestionIssues(question).length === 0);
}

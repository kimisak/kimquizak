'use client';

import { useMemo, useState } from "react";
import type { Question } from "@/lib/types";
import { ExpandableImage } from "./ExpandableImage";
import { PartialCreditActions } from "./PartialCreditActions";
import { QuestionModalActions } from "./QuestionModalActions";
import { QuestionModalHeader } from "./QuestionModalHeader";
import { getStandardAnswerCount, usesCustomScoring, type PartialCreditSelection } from "@/lib/standardScoring";
import { useFitStandardText } from "@/hooks/useFitStandardText";

type Props = {
  question: Question;
  currentTeamName?: string;
  currentTeamEmoji?: string | null;
  answeringTeamName?: string;
  answeringTeamEmoji?: string | null;
  currentTeamColor?: string;
  answeringTeamColor?: string;
  onRevealAnswer: () => void;
  showAnswer: boolean;
  onCorrect: () => void;
  onWrong: () => void;
  onMarkAnswers: (selection: PartialCreditSelection) => void;
  disableActions?: boolean;
};

function getTextDensity(value?: string | null) {
  const length = (value || "").trim().length;
  if (length > 280) return "text-density-xlong";
  if (length > 175) return "text-density-long";
  if (length > 95) return "text-density-medium";
  return "text-density-short";
}

export function StandardModal({
  question,
  currentTeamName,
  currentTeamEmoji,
  answeringTeamName,
  answeringTeamEmoji,
  currentTeamColor,
  answeringTeamColor,
  onRevealAnswer,
  showAnswer,
  onCorrect,
  onWrong,
  onMarkAnswers,
  disableActions,
}: Props) {
  const [imageSide, setImageSide] = useState<"question" | "answer">("answer");
  const custom = usesCustomScoring(question);
  const answerCount = getStandardAnswerCount(question);
  const frontImage = useMemo(() => question.imageData
    ? { src: question.imageData, alt: question.imageName || "Question image" }
    : null, [question.imageData, question.imageName]);
  const answerImage = useMemo(() => question.answerImageData
    ? { src: question.answerImageData, alt: question.answerImageName || "Answer image" }
    : null, [question.answerImageData, question.answerImageName]);
  const teamName = answeringTeamName || currentTeamName;
  const teamColor = answeringTeamName ? answeringTeamColor : currentTeamColor;
  const teamEmoji = answeringTeamName ? answeringTeamEmoji : currentTeamEmoji;
  const showingAnswerImage = showAnswer && !!answerImage && (imageSide === "answer" || !frontImage);
  const displayedImage = showingAnswerImage ? answerImage : frontImage;
  const copyRef = useFitStandardText(question.prompt, question.answer, showAnswer, !!displayedImage);

  return (
    <article className={`card round-stage round-standard question-modal-card standard-question-modal${showAnswer ? " answer-visible" : ""}`}>
      <QuestionModalHeader
        category={question.category}
        typeLabel="Standard"
        points={question.points}
        splitQuestion={showAnswer ? undefined : question}
        teamName={teamName}
        teamColor={teamColor}
        teamEmoji={teamEmoji}
        teamLabel={showAnswer ? "Answered by" : answeringTeamName ? "Answering" : "Current team"}
      />

      <div className="question-modal-scroll standard-modal-scroll">
        <section className={`standard-fluid-stage${displayedImage ? " has-image" : ""}`}>
          <div className="standard-fluid-copy" ref={copyRef}>
            {!showAnswer ? (
              <>
              <span className="question-modal-eyebrow">Question</span>
              <h1 className={getTextDensity(question.prompt)}>{question.prompt || "No clue entered yet."}</h1>
              </>
            ) : (
              <>
              {(!custom || question.answer?.trim()) && <div className="standard-answer-reveal">
                <span className="question-modal-eyebrow">Answer</span>
                <h1 className={getTextDensity(question.answer)}>{question.answer || "No answer provided."}</h1>
              </div>}
              <div className="standard-answer-question">
                <span>Original question</span>
                <p className={getTextDensity(question.prompt)}>{question.prompt || "No clue entered yet."}</p>
              </div>
              </>
            )}
          </div>
          {displayedImage && <div className={`standard-image-panel${showAnswer && frontImage && answerImage ? " has-image-switch" : ""}`}>
            {showAnswer && frontImage && answerImage && <button
              className="standard-image-switch"
              type="button"
              aria-label={imageSide === "answer" ? "Show question image" : "Show answer image"}
              onClick={() => setImageSide(side => side === "answer" ? "question" : "answer")}
            >
              <span aria-hidden>⇄</span> {imageSide === "answer" ? "Question image" : "Answer image"}
            </button>}
            <ExpandableImage
              key={displayedImage.src}
              src={displayedImage.src}
              alt={displayedImage.alt}
              label={showingAnswerImage ? "Answer image" : "Question image"}
              presentation="fluid"
              className="standard-fluid-media"
            />
          </div>}
        </section>
      </div>

      {showAnswer && (custom || answerCount > 1) ? (
        <PartialCreditActions question={question} onApply={onMarkAnswers} disabled={disableActions} />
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

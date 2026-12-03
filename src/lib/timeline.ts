import type { Question, TimelineEvent, TimelinePrecision } from "@/lib/types";
import type { OrderingCard } from "@/lib/ordering";

export function getTimelineEvents(question?: Question | null): TimelineEvent[] {
  return (question?.timelinePrecision === "date"
    ? question.timelineDateEvents
    : question?.timelineEvents) ?? [];
}

export function getTimelineAnchor(question: Question): TimelineEvent {
  return {
    id: "__center",
    text: "Center",
    year: question.timelineCenterYear ?? 2000,
    date: question.timelineCenterDate,
  };
}

export function getTimelinePosition(event: TimelineEvent, precision: TimelinePrecision): number | null {
  if (precision === "year") return event.year ?? null;
  const date = event.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return null;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  // JavaScript normalizes some impossible days, such as February 30.
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date
    ? timestamp
    : null;
}

export function canHideTimelineDateYear(question?: Question | null): boolean {
  if (question?.timelinePrecision !== "date") return false;
  const anchor = getTimelinePosition(getTimelineAnchor(question), "date");
  if (anchor === null) return false;
  const year = new Date(anchor).getUTCFullYear();
  const events = getTimelineEvents(question);
  return events.length > 0 && events.every((event) => {
    const position = getTimelinePosition(event, "date");
    return position !== null && new Date(position).getUTCFullYear() === year;
  });
}

export function getTimelineRound(question: Question): {
  anchor: OrderingCard | null;
  cards: OrderingCard[];
} {
  const precision = question.timelinePrecision ?? "year";
  const monthName = precision === "date" && question.timelineDateDisplay === "norwegian";
  const numericDate = precision === "date" && question.timelineDateDisplay === "norwegian-numeric";
  const hideYear = (monthName || numericDate) && question.timelineHideDateYear && canHideTimelineDateYear(question);
  const dateFormatter = monthName
    ? new Intl.DateTimeFormat("nb-NO", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        year: hideYear ? undefined : "numeric",
      })
    : null;
  const toCard = (event: TimelineEvent): OrderingCard | null => {
    const position = getTimelinePosition(event, precision);
    if (position === null) return null;
    let positionLabel = precision === "date"
      ? dateFormatter?.format(position) ?? event.date
      : position < 0 ? `${Math.abs(position)} BC` : String(position);
    if (numericDate && event.date) {
      const [year, month, day] = event.date.split("-");
      positionLabel = hideYear ? `${day}.${month}` : `${day}.${month}.${year}`;
    }
    return {
      id: event.id,
      text: event.text,
      position,
      positionLabel,
      revealedText: event.timelineText ?? event.text,
    };
  };
  const anchor = toCard(getTimelineAnchor(question));
  if (anchor) {
    anchor.revealedText = question.timelineCenterLabel || (precision === "date" ? "Center date" : "Center year");
  }
  const cards = getTimelineEvents(question).map(toCard).filter((card) => card !== null);
  return { anchor, cards };
}

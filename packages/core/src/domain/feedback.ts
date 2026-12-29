import { isTeam, type Actor, type ProjectScope } from "./access";
import { DomainError } from "./errors";
import type { FeedbackId, MediaId, ProjectId } from "./ids";

export type FeedbackKind = "bug" | "ux" | "feature";
export type WorkStatus = "todo" | "in_progress";
/** A draft is still being recorded: only its reporter can touch it. */
export type FeedbackStatus = "draft" | WorkStatus | "question" | "done";

/** Stills are pictures of the screen taken at each click: what an agent looks at, as it cannot watch the video. */
export type MediaRole = "recording" | "still" | "before" | "after" | "demo";
const REPORTER_ROLES: readonly MediaRole[] = ["recording", "still"];

export interface Media {
  readonly id: MediaId;
  readonly role: MediaRole;
  readonly contentType: string;
  /** For a still: when it was taken, in milliseconds since the recording started. */
  readonly t?: number;
}

export interface Message {
  readonly author: Actor;
  readonly text: string;
  readonly at: Date;
}

export interface Feedback {
  readonly id: FeedbackId;
  readonly projectId: ProjectId;
  readonly reporter: Actor;
  /** Sorting is the team's job: the reporter is never asked. Absent until someone decides. */
  readonly kind?: FeedbackKind;
  readonly title: string;
  readonly pageUrl: string;
  readonly status: FeedbackStatus;
  /** Where the work resumes once the pending question is answered. */
  readonly resumeTo: WorkStatus;
  readonly messages: readonly Message[];
  readonly media: readonly Media[];
  /** Goes up by one at each change, so that two simultaneous changes cannot overwrite each other. */
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewFeedback {
  readonly id: FeedbackId;
  readonly pageUrl: string;
}

/** Opened when the recording starts, so that server logs already have somewhere to go. */
export function openDraft(scope: ProjectScope, input: NewFeedback, now: Date): Feedback {
  return {
    ...input,
    title: "",
    projectId: scope.projectId,
    reporter: scope.actor,
    status: "draft",
    resumeTo: "todo",
    messages: [],
    media: [],
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function submitDraft(
  feedback: Feedback,
  actor: Actor,
  title: string,
  now: Date,
): Feedback {
  if (isTeam(actor)) throw new DomainError("forbidden", "Only the reporter can submit");
  expectStatus(feedback, ["draft"]);
  return { ...feedback, title: required(title, "title"), status: "todo", updatedAt: now };
}

/** Cancelled recordings are erased, not hidden. */
export function assertDiscardable(feedback: Feedback, actor: Actor): void {
  if (isTeam(actor)) throw new DomainError("forbidden", "Only the reporter can discard");
  expectStatus(feedback, ["draft"]);
}

export function classify(feedback: Feedback, actor: Actor, kind: FeedbackKind, now: Date): Feedback {
  teamOnly(actor);
  return { ...feedback, kind, updatedAt: now };
}

/** A reporter sees their own feedback; the team sees the whole project, and nothing outside it. */
export function canSee(scope: ProjectScope, feedback: Feedback): boolean {
  if (feedback.projectId !== scope.projectId) return false;
  if (isTeam(scope.actor)) return feedback.status !== "draft";
  return feedback.reporter.id === scope.actor.id;
}

export function startWork(feedback: Feedback, actor: Actor, now: Date): Feedback {
  teamOnly(actor);
  expectStatus(feedback, ["todo"]);
  return { ...feedback, status: "in_progress", resumeTo: "in_progress", updatedAt: now };
}

export function askQuestion(feedback: Feedback, actor: Actor, text: string, now: Date): Feedback {
  teamOnly(actor);
  expectStatus(feedback, ["todo", "in_progress"]);
  return { ...addMessage(feedback, actor, text, now), status: "question" };
}

export function answerQuestion(feedback: Feedback, actor: Actor, text: string, now: Date): Feedback {
  if (actor.id !== feedback.reporter.id || isTeam(actor)) {
    throw new DomainError("forbidden", "Only the reporter can answer");
  }
  expectStatus(feedback, ["question"]);
  return { ...addMessage(feedback, actor, text, now), status: feedback.resumeTo };
}

export function complete(feedback: Feedback, actor: Actor, now: Date): Feedback {
  teamOnly(actor);
  expectStatus(feedback, ["in_progress"]);
  return { ...feedback, status: "done", updatedAt: now };
}

/** Recording and stills belong to the reporter; before, after and demo are the team's proof. */
export function attachMedia(feedback: Feedback, actor: Actor, media: Media, now: Date): Feedback {
  if (isTeam(actor) === REPORTER_ROLES.includes(media.role)) {
    throw new DomainError("forbidden", `A ${actor.kind} cannot attach "${media.role}"`);
  }
  // A second recording means the first upload failed.
  const kept = media.role === "recording" ? feedback.media.filter((item) => item.role !== "recording") : feedback.media;
  return { ...feedback, media: [...kept, media], updatedAt: now };
}

function addMessage(feedback: Feedback, author: Actor, text: string, at: Date): Feedback {
  const message: Message = { author, text: required(text, "message"), at };
  return { ...feedback, messages: [...feedback.messages, message], updatedAt: at };
}

function required(text: string, label: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw new DomainError("invalid", `The ${label} is empty`);
  return trimmed;
}

function teamOnly(actor: Actor): void {
  if (!isTeam(actor)) throw new DomainError("forbidden", "Reserved to the team");
}

function expectStatus(feedback: Feedback, allowed: readonly FeedbackStatus[]): void {
  if (!allowed.includes(feedback.status)) {
    throw new DomainError("conflict", `Not possible while the feedback is "${feedback.status}"`);
  }
}

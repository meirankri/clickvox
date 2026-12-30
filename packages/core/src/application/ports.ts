import type { ProjectScope } from "../domain/access";
import type { Feedback, FeedbackStatus, Media } from "../domain/feedback";
import type { FeedbackId } from "../domain/ids";
import type { TraceEvent } from "../domain/trace";

/** Every method takes the scope: an adapter has no way to read or write without knowing the project. */
export interface FeedbackRepository {
  find(scope: ProjectScope, id: FeedbackId): Promise<Feedback | undefined>;
  list(scope: ProjectScope, filter: { readonly status?: FeedbackStatus }): Promise<readonly Feedback[]>;
  insert(scope: ProjectScope, feedback: Feedback): Promise<void>;
  /** Erases the feedback and its trace. */
  remove(scope: ProjectScope, id: FeedbackId): Promise<void>;
  /** Fails with "conflict" when the stored version is no longer `previous.version`. */
  update(scope: ProjectScope, previous: Feedback, next: Feedback): Promise<void>;
}

export interface TraceRepository {
  append(scope: ProjectScope, id: FeedbackId, events: readonly TraceEvent[]): Promise<void>;
  read(scope: ProjectScope, id: FeedbackId): Promise<readonly TraceEvent[]>;
}

/** Short-lived links, on a path the adapter derives from the scope. No path ever comes from a caller. */
export interface MediaStorage {
  uploadUrl(scope: ProjectScope, id: FeedbackId, media: Media, sizeBytes: number): Promise<string>;
  downloadUrl(scope: ProjectScope, id: FeedbackId, media: Media): Promise<string>;
}

/** Tells the team. Never fails: a feedback counts more than the message about it. */
export interface Notifier {
  submitted(scope: ProjectScope, feedback: Feedback): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface Ports {
  readonly feedbacks: FeedbackRepository;
  readonly traces: TraceRepository;
  readonly media: MediaStorage;
  readonly notifier: Notifier;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

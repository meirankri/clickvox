import { isTeam, type ProjectScope } from "../domain/access";
import { DomainError } from "../domain/errors";
import {
  answerQuestion,
  askQuestion,
  assertDiscardable,
  attachMedia,
  canSee,
  classify,
  complete,
  openDraft,
  startWork,
  submitDraft,
  type Feedback,
  type FeedbackKind,
  type FeedbackStatus,
  type Media,
  type MediaRole,
} from "../domain/feedback";
import { feedbackId, mediaId, type FeedbackId } from "../domain/ids";
import { redactEvent, redactUrl } from "../domain/redaction";
import type { TraceEvent } from "../domain/trace";
import type { Ports } from "./ports";

const MAX_MEDIA_BYTES = 500 * 1024 * 1024;
const MEDIA_TYPES: Readonly<Record<MediaRole, RegExp>> = {
  recording: /^(video|audio)\/(webm|mp4)$/,
  still: /^image\/(png|jpeg|webp)$/,
  before: /^image\/(png|jpeg|webp)$/,
  after: /^image\/(png|jpeg|webp)$/,
  demo: /^video\/(webm|mp4)$/,
};

export interface FeedbackSummary extends Feedback {
  /** Last picture of the screen, or of the result once there is one. */
  readonly coverUrl?: string;
}

export interface FeedbackDetails {
  readonly feedback: Feedback;
  readonly trace: readonly TraceEvent[];
  readonly media: readonly (Media & { readonly url: string })[];
}

/** The same use cases serve the widget, both dashboards and the MCP server. */
export function feedbackUseCases(ports: Ports) {
  /** Someone else's feedback answers "not found": its existence is not revealed. */
  async function load(scope: ProjectScope, id: FeedbackId): Promise<Feedback> {
    const feedback = await ports.feedbacks.find(scope, id);
    if (!feedback || !canSee(scope, feedback)) throw new DomainError("not_found", "Feedback not found");
    return feedback;
  }

  async function change(
    scope: ProjectScope,
    id: FeedbackId,
    apply: (feedback: Feedback, now: Date) => Feedback,
  ): Promise<Feedback> {
    const previous = await load(scope, id);
    const next = { ...apply(previous, ports.clock.now()), version: previous.version + 1 };
    await ports.feedbacks.update(scope, previous, next);
    return next;
  }

  return {
    async open(scope: ProjectScope, input: { readonly pageUrl: string }): Promise<Feedback> {
      if (isTeam(scope.actor)) throw new DomainError("forbidden", "Reserved to reporters");
      const id = feedbackId(ports.ids.next());
      const feedback = openDraft(scope, { id, pageUrl: redactUrl(input.pageUrl) }, ports.clock.now());
      await ports.feedbacks.insert(scope, feedback);
      return feedback;
    },

    async list(scope: ProjectScope, filter: { readonly status?: FeedbackStatus } = {}): Promise<readonly FeedbackSummary[]> {
      const feedbacks = await ports.feedbacks.list(scope, filter);
      return Promise.all(
        feedbacks
          .filter((feedback) => canSee(scope, feedback) && feedback.status !== "draft")
          .map(async (feedback) => {
            const cover = lastOf(feedback, "after") ?? lastOf(feedback, "still");
            return cover ? { ...feedback, coverUrl: await ports.media.downloadUrl(scope, feedback.id, cover) } : feedback;
          }),
      );
    },

    async details(scope: ProjectScope, id: FeedbackId): Promise<FeedbackDetails> {
      const feedback = await load(scope, id);
      const [trace, media] = await Promise.all([
        ports.traces.read(scope, id),
        Promise.all(
          feedback.media.map(async (item) => ({ ...item, url: await ports.media.downloadUrl(scope, id, item) })),
        ),
      ]);
      return { feedback, trace: [...trace].sort((a, b) => a.t - b.t), media };
    },

    async appendTrace(scope: ProjectScope, id: FeedbackId, events: readonly TraceEvent[]): Promise<void> {
      await load(scope, id);
      await ports.traces.append(scope, id, events.map(redactEvent));
    },

    async addMedia(
      scope: ProjectScope,
      id: FeedbackId,
      input: { readonly role: MediaRole; readonly contentType: string; readonly sizeBytes: number; readonly t?: number },
    ): Promise<{ readonly media: Media; readonly uploadUrl: string }> {
      if (!MEDIA_TYPES[input.role].test(input.contentType)) throw new DomainError("invalid", "File type not accepted");
      if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_MEDIA_BYTES) {
        throw new DomainError("invalid", "File size not accepted");
      }
      const { role, contentType, t } = input;
      const media: Media = { id: mediaId(ports.ids.next()), role, contentType, ...(t === undefined ? {} : { t }) };
      await change(scope, id, (feedback, now) => attachMedia(feedback, scope.actor, media, now));
      return { media, uploadUrl: await ports.media.uploadUrl(scope, id, media, input.sizeBytes) };
    },

    async discard(scope: ProjectScope, id: FeedbackId): Promise<void> {
      assertDiscardable(await load(scope, id), scope.actor);
      await ports.feedbacks.remove(scope, id);
    },

    async submit(scope: ProjectScope, id: FeedbackId, title: string): Promise<Feedback> {
      const feedback = await change(scope, id, (draft, now) => submitDraft(draft, scope.actor, title, now));
      await ports.notifier.submitted(scope, feedback);
      return feedback;
    },
    classify: (scope: ProjectScope, id: FeedbackId, kind: FeedbackKind) =>
      change(scope, id, (feedback, now) => classify(feedback, scope.actor, kind, now)),
    start: (scope: ProjectScope, id: FeedbackId) =>
      change(scope, id, (feedback, now) => startWork(feedback, scope.actor, now)),
    ask: (scope: ProjectScope, id: FeedbackId, text: string) =>
      change(scope, id, (feedback, now) => askQuestion(feedback, scope.actor, text, now)),
    answer: (scope: ProjectScope, id: FeedbackId, text: string) =>
      change(scope, id, (feedback, now) => answerQuestion(feedback, scope.actor, text, now)),
    complete: (scope: ProjectScope, id: FeedbackId) =>
      change(scope, id, (feedback, now) => complete(feedback, scope.actor, now)),
  };
}

const lastOf = (feedback: Feedback, role: MediaRole): Media | undefined =>
  feedback.media.filter((item) => item.role === role).at(-1);

export type FeedbackUseCases = ReturnType<typeof feedbackUseCases>;

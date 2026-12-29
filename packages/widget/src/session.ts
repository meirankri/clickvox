import type { FeedbackApi, Wire } from "@clickvox/client";
import type { FeedbackSummary, TraceEvent } from "@clickvox/core";
import type { ObserveOptions } from "./observe";
import { RefusedError, type Recording, type Refused, type StartRecording } from "./recorder";

export type Stage =
  | { readonly name: "closed" | "ready" | "starting" | "sent" | "list" }
  | { readonly name: "refused"; readonly what: Refused }
  | { readonly name: "recording"; readonly startedAt: number; readonly microphone: boolean; readonly level: () => number }
  | { readonly name: "review"; readonly video?: Blob; readonly sending: boolean };

export interface State {
  readonly stage: Stage;
  readonly feedbacks: readonly Wire<FeedbackSummary>[];
  readonly problem?: "offline" | "not_sent";
}

export interface SessionPorts {
  readonly api: Pick<FeedbackApi, "open" | "discard" | "trace" | "submit" | "upload" | "list" | "answer">;
  readonly record: StartRecording;
  readonly observe: (options: Omit<ObserveOptions, "ignore">) => () => void;
  /** Current token, for the headers of the application's own requests. */
  readonly token: () => string;
  readonly now: () => number;
}

interface Still {
  readonly t: number;
  readonly image: Blob;
}

interface Draft {
  readonly id: string;
  readonly recording: Recording;
  readonly stopObserving: () => void;
  readonly timer: ReturnType<typeof setInterval>;
  readonly events: TraceEvent[];
  stills: Still[];
  /** Pictures being taken: a click just before stopping must not be lost. */
  readonly pictures: Promise<void>[];
  video?: Blob;
  /** What already arrived, so that trying again does not send it twice. */
  videoSent: boolean;
}

const FLUSH_MS = 2_000;
const BATCH = 200;
const MAX_STILLS = 10;

/** The widget's behaviour, without any display: every screen is a stage. */
export function createSession({ api, record, observe, token, now }: SessionPorts) {
  let state: State = { stage: { name: "closed" }, feedbacks: [] };
  let draft: Draft | undefined;
  const listeners = new Set<() => void>();

  const set = (change: Partial<State>): void => {
    state = { ...state, problem: undefined, ...change };
    for (const listener of listeners) listener();
  };

  async function flush(target: Draft): Promise<void> {
    while (target.events.length > 0) {
      const batch = target.events.slice(0, BATCH);
      await api.trace(target.id, batch);
      target.events.splice(0, batch.length);
    }
  }

  async function refresh(): Promise<void> {
    const feedbacks = await api.list();
    state = { ...state, feedbacks };
    for (const listener of listeners) listener();
  }

  async function start(microphone = true): Promise<void> {
    if (state.stage.name === "starting" || state.stage.name === "recording") return;
    await discard();
    set({ stage: { name: "starting" } });
    let recording: Recording;
    try {
      recording = await record({ microphone });
    } catch (error) {
      return set({ stage: { name: "refused", what: error instanceof RefusedError ? error.what : "screen" } });
    }
    let id: string;
    try {
      ({ id } = await api.open(location.href));
    } catch {
      await recording.stop();
      return set({ stage: { name: "ready" }, problem: "offline" });
    }
    const startedAt = now();
    const elapsed = (): number => now() - startedAt;
    const events: TraceEvent[] = [];
    const current: Draft = {
      id,
      recording,
      events,
      stills: [],
      pictures: [],
      videoSent: false,
      stopObserving: observe({
        elapsed,
        emit: (event) => events.push(event),
        onClick: () => void current.pictures.push(picture(current, elapsed())),
        requestHeaders: (requestId) => ({
          "x-clickvox-token": token(),
          "x-clickvox-feedback": id,
          "x-clickvox-request": requestId,
          "x-clickvox-t": String(Math.round(elapsed())),
        }),
      }),
      // A failed flush keeps its events: the next one, or the final one, sends them.
      timer: setInterval(() => void flush(current).catch(() => undefined), FLUSH_MS),
    };
    draft = current;
    recording.onEnded(() => void stop());
    set({ stage: { name: "recording", startedAt, microphone: recording.microphone, level: recording.level } });
  }

  async function picture(target: Draft, t: number): Promise<void> {
    const image = await target.recording.still();
    // The first ones show the way there, the last one shows the point: when full, drop the middle.
    if (image) target.stills = [...target.stills.slice(0, MAX_STILLS - 1), { t, image }];
  }

  async function stop(): Promise<void> {
    const current = draft;
    if (!current || state.stage.name !== "recording") return;
    const { startedAt } = state.stage;
    set({ stage: { name: "starting" } });
    clearInterval(current.timer);
    current.stopObserving();
    await Promise.all(current.pictures);
    if (current.stills.length === 0) await picture(current, now() - startedAt);
    current.video = await current.recording.stop();
    set({ stage: { name: "review", video: current.video, sending: false } });
  }

  async function send(title: string): Promise<void> {
    const current = draft;
    if (!current || state.stage.name !== "review" || state.stage.sending) return;
    const { video } = current;
    set({ stage: { name: "review", video, sending: true } });
    try {
      await flush(current);
      if (video && !current.videoSent) await api.upload(current.id, "recording", video);
      current.videoSent = true;
      for (const still of [...current.stills]) {
        await api.upload(current.id, "still", still.image, still.t);
        current.stills = current.stills.filter((other) => other !== still);
      }
      await api.submit(current.id, title);
    } catch {
      return set({ stage: { name: "review", video, sending: false }, problem: "not_sent" });
    }
    draft = undefined;
    set({ stage: { name: "sent" } });
    await refresh().catch(() => undefined);
  }

  /** Nothing is kept of a recording that was not sent. */
  async function discard(): Promise<void> {
    const current = draft;
    if (!current) return;
    draft = undefined;
    clearInterval(current.timer);
    current.stopObserving();
    await current.recording.stop();
    await api.discard(current.id).catch(() => undefined);
  }

  return {
    state: (): State => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show(name: "closed" | "ready" | "list"): void {
      set({ stage: { name } });
      void discard();
    },
    async answer(id: string, text: string): Promise<void> {
      try {
        await api.answer(id, text);
        await refresh();
      } catch {
        set({ problem: "not_sent" });
      }
    },
    start,
    stop,
    send,
    refresh,
  };
}

export type Session = ReturnType<typeof createSession>;

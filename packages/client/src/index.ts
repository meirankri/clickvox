import type { Feedback, FeedbackDetails, FeedbackKind, FeedbackSummary, Json, Media, MediaRole, TraceEvent } from "@clickvox/core";

/** What a value becomes once it has travelled as JSON. */
export type Wire<T> = T extends Date
  ? string
  : T extends Json | undefined
    ? T
    : { readonly [Key in keyof T]: Wire<T[Key]> };

export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface FeedbackApiOptions {
  /** Address of the feedback server; empty for the page's own. */
  readonly server: string;
  readonly headers: () => Promise<Readonly<Record<string, string>>>;
  readonly fetch: typeof fetch;
}

/** Shared by the widget and the dashboard. */
export function feedbackApi({ server, headers, fetch }: FeedbackApiOptions) {
  async function send(url: string, init: RequestInit): Promise<Response> {
    const response = await fetch(url, init).catch((error: unknown) => {
      throw new ApiError(0, String(error));
    });
    if (!response.ok) throw new ApiError(response.status, await response.text());
    return response;
  }
  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    return send(`${server}/api${path}`, {
      method,
      headers: { ...(await headers()), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const read = async <T>(response: Promise<Response>): Promise<Wire<T>> => (await response).json() as Promise<Wire<T>>;

  return {
    call,
    open: (pageUrl: string) => read<Feedback>(call("POST", "/feedbacks", { pageUrl })),
    discard: async (id: string) => void (await call("DELETE", `/feedbacks/${id}`)),
    trace: async (id: string, events: readonly TraceEvent[]) => void (await call("POST", `/feedbacks/${id}/trace`, { events })),
    submit: (id: string, title: string) => read<Feedback>(call("POST", `/feedbacks/${id}/submit`, { title })),
    list: () => read<readonly FeedbackSummary[]>(call("GET", "/feedbacks")),
    details: (id: string) => read<FeedbackDetails>(call("GET", `/feedbacks/${id}`)),
    start: (id: string) => read<Feedback>(call("POST", `/feedbacks/${id}/start`)),
    complete: (id: string) => read<Feedback>(call("POST", `/feedbacks/${id}/complete`)),
    ask: (id: string, text: string) => read<Feedback>(call("POST", `/feedbacks/${id}/question`, { text })),
    answer: (id: string, text: string) => read<Feedback>(call("POST", `/feedbacks/${id}/answer`, { text })),
    classify: (id: string, kind: FeedbackKind) => read<Feedback>(call("POST", `/feedbacks/${id}/kind`, { kind })),
    async upload(id: string, role: MediaRole, file: Blob, t?: number): Promise<void> {
      // "video/webm;codecs=vp9" → "video/webm": the storage link is signed for the bare type.
      const contentType = file.type.split(";")[0] ?? "";
      const { uploadUrl } = await read<{ media: Media; uploadUrl: string }>(
        call("POST", `/feedbacks/${id}/media`, { role, contentType, sizeBytes: file.size, ...(t === undefined ? {} : { t }) }),
      );
      await send(uploadUrl, { method: "PUT", headers: { "content-type": contentType }, body: file });
    },
  };
}

export type FeedbackApi = ReturnType<typeof feedbackApi>;

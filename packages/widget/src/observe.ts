import { redactEvent, type Json, type TraceEvent } from "@clickvox/core";
import { labelOf, selectorOf } from "./selector";

const MAX_TEXT = 5_000;
const MAX_BODY = 50_000;
const LEVELS = ["debug", "info", "log", "warn", "error"] as const;

export interface ObserveOptions {
  /** Milliseconds since the recording started. */
  readonly elapsed: () => number;
  readonly emit: (event: TraceEvent) => void;
  readonly onClick: () => void;
  /** Added to the application's own requests, so that its server knows it is being recorded. */
  readonly requestHeaders: (requestId: string) => Readonly<Record<string, string>>;
  /** The widget itself: what happens inside is not the application's behaviour. */
  readonly ignore: Element;
}

/** Watches the page until the returned function is called, then puts everything back as it was. */
export function observe(options: ObserveOptions): () => void {
  const { elapsed, ignore } = options;
  const emit = (event: TraceEvent): void => options.emit(redactEvent(event));
  const undo = [clicks(), navigation(), logs(), fetches(), xhrs()];
  return () => {
    for (const restore of undo.reverse()) restore();
  };

  function clicks() {
    const listener = (event: MouseEvent): void => {
      const target = event.composedPath()[0];
      if (!(target instanceof Element) || event.composedPath().includes(ignore)) return;
      const element = target.closest("a, button, input, select, textarea, label, [role], [data-testid]") ?? target;
      emit({ t: elapsed(), type: "click", selector: selectorOf(element), label: labelOf(element), x: event.clientX, y: event.clientY });
      options.onClick();
    };
    document.addEventListener("click", listener, true);
    return () => document.removeEventListener("click", listener, true);
  }

  function navigation() {
    let last = "";
    const check = (): void => {
      if (location.href === last) return;
      last = location.href;
      emit({ t: elapsed(), type: "navigation", url: last });
    };
    const { pushState, replaceState } = history;
    history.pushState = (...args) => {
      pushState.apply(history, args);
      check();
    };
    history.replaceState = (...args) => {
      replaceState.apply(history, args);
      check();
    };
    window.addEventListener("popstate", check);
    window.addEventListener("hashchange", check);
    check();
    return () => {
      Object.assign(history, { pushState, replaceState });
      window.removeEventListener("popstate", check);
      window.removeEventListener("hashchange", check);
    };
  }

  function logs() {
    const write = (level: (typeof LEVELS)[number], args: readonly unknown[]): void =>
      emit({ t: elapsed(), type: "console", level, text: args.map(printable).join(" ").slice(0, MAX_TEXT) });
    const originals = LEVELS.map((level) => [level, console[level]] as const);
    for (const [level, original] of originals) {
      console[level] = (...args: unknown[]) => {
        write(level, args);
        original.apply(console, args);
      };
    }
    const onError = (event: ErrorEvent): void => write("error", [event.error ?? event.message]);
    const onRejection = (event: PromiseRejectionEvent): void => write("error", ["Unhandled rejection:", event.reason]);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      for (const [level, original] of originals) console[level] = original;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }

  function fetches() {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const requestId = crypto.randomUUID();
      // Same origin only: another site must neither receive the token nor refuse an unknown header.
      if (new URL(request.url).origin === location.origin) {
        for (const [name, value] of Object.entries(options.requestHeaders(requestId))) request.headers.set(name, value);
      }
      const sent = jsonOf(request);
      const t = elapsed();
      const base = { t, type: "request", requestId, method: request.method, url: request.url } as const;
      try {
        const response = await original.call(window, request);
        const durationMs = elapsed() - t;
        // The application gets its answer now; reading our copy must not slow it down.
        void Promise.all([sent, jsonOf(response)]).then(([requestBody, responseBody]) =>
          emit({ ...base, status: response.status, durationMs, requestBody, responseBody }),
        );
        return response;
      } catch (error) {
        emit({ ...base, status: 0, durationMs: elapsed() - t });
        throw error;
      }
    };
    return () => {
      window.fetch = original;
    };
  }

  function xhrs() {
    const { open, send } = XMLHttpRequest.prototype;
    const targets = new WeakMap<XMLHttpRequest, { method: string; url: URL }>();
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      targets.set(this, { method: method.toUpperCase(), url: new URL(url, location.href) });
      Reflect.apply(open, this, [method, url, ...(rest.length ? rest : [true])]);
    };
    XMLHttpRequest.prototype.send = function (body) {
      const target = targets.get(this);
      if (target) {
        const requestId = crypto.randomUUID();
        if (target.url.origin === location.origin) {
          for (const [name, value] of Object.entries(options.requestHeaders(requestId))) this.setRequestHeader(name, value);
        }
        const t = elapsed();
        this.addEventListener("loadend", () =>
          emit({ t, type: "request", requestId, method: target.method, url: target.url.href, status: this.status, durationMs: elapsed() - t }),
        );
      }
      send.call(this, body);
    };
    return () => {
      Object.assign(XMLHttpRequest.prototype, { open, send });
    };
  }
}

/** JSON only, and not when it is long: files and streams are left alone. */
async function jsonOf(message: Request | Response): Promise<Json | undefined> {
  if (!message.headers.get("content-type")?.includes("json")) return undefined;
  if (Number(message.headers.get("content-length") ?? 0) > MAX_BODY) return undefined;
  try {
    const text = await message.clone().text();
    return text && text.length <= MAX_BODY ? (JSON.parse(text) as Json) : undefined;
  } catch {
    return undefined;
  }
}

function printable(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

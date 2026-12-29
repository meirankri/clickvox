import { feedbackApi } from "@clickvox/client";
import { sharedStyles } from "@clickvox/ui";
import { render } from "preact";
import { isolate } from "./isolate";
import { observe } from "./observe";
import { browserRecorder } from "./recorder";
import { createSession } from "./session";
import { widgetStyles } from "./styles";
import { Widget } from "./view";

export interface FeedbackOptions {
  /** Address of the feedback server. */
  readonly server: string;
  /**
   * Asks your own server for a token (`signReporter`). Answer nothing for people who are not invited:
   * the widget then does not appear.
   */
  readonly getToken: () => Promise<string | null | undefined>;
}

const TOKEN_LIFE_MS = 45 * 60_000;
const REFRESH_MS = 60_000;

/** Puts the widget on the page. Returns the function that removes it. */
export async function mountFeedback({ server, getToken }: FeedbackOptions): Promise<() => void> {
  // Kept before anything is watched, so that the widget never records itself.
  const nativeFetch = window.fetch.bind(window);
  let token = (await getToken()) ?? "";
  if (!token) return () => undefined;
  let receivedAt = Date.now();

  const api = feedbackApi({
    server: server.replace(/\/$/, ""),
    fetch: nativeFetch,
    headers: async () => {
      if (Date.now() - receivedAt > TOKEN_LIFE_MS) {
        token = (await getToken()) ?? "";
        receivedAt = Date.now();
      }
      return { authorization: `Bearer ${token}` };
    },
  });

  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  // Works under a strict content security policy, where a <style> element would be refused.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(sharedStyles + widgetStyles);
  root.adoptedStyleSheets = [sheet];
  document.body.append(host);
  const release = isolate(host);

  const session = createSession({
    api,
    record: browserRecorder,
    observe: (options) => observe({ ...options, ignore: host }),
    token: () => token,
    now: () => Date.now(),
  });
  render(<Widget session={session} proofs={async (id) => (await api.details(id)).media} />, root);

  const refresh = (): void => {
    if (!document.hidden) void session.refresh().catch(() => undefined);
  };
  const timer = setInterval(refresh, REFRESH_MS);
  document.addEventListener("visibilitychange", refresh);
  // Leaving the page would lose the recording: let the browser ask first.
  const onLeave = (event: BeforeUnloadEvent): void => {
    if (["recording", "review"].includes(session.state().stage.name)) event.preventDefault();
  };
  window.addEventListener("beforeunload", onLeave);
  refresh();

  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("beforeunload", onLeave);
    session.show("closed");
    release();
    render(null, root);
    host.remove();
  };
}

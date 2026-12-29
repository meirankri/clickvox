import type { Wire } from "@clickvox/client";
import type { TraceEvent } from "@clickvox/core";

export interface Line {
  readonly t: number;
  readonly label: string;
  readonly text: string;
  readonly failed: boolean;
  /** Enough to follow what the person did; the rest is one click away. */
  readonly essential: boolean;
}

export function lineOf(event: Wire<TraceEvent>): Line {
  const { t } = event;
  switch (event.type) {
    case "click":
      return { t, label: "Clic", text: event.label ? `${event.label}\n${event.selector}` : event.selector, failed: false, essential: true };
    case "navigation":
      return { t, label: "Page", text: event.url, failed: false, essential: true };
    case "console":
      return withLevel(t, "Console", event.level, event.text);
    case "server_log":
      return withLevel(t, "Serveur", event.level, event.text);
    case "query": {
      const rows = event.rowCount === undefined ? "" : `, ${event.rowCount} ligne${event.rowCount > 1 ? "s" : ""}`;
      return { t, label: "SQL", text: `${event.statement}\n${Math.round(event.durationMs)} ms${rows}`, failed: false, essential: false };
    }
    case "request": {
      const failed = event.status === 0 || event.status >= 400;
      const outcome = event.status === 0 ? "sans réponse" : String(event.status);
      const bodies = [event.requestBody, event.responseBody].filter((body) => body !== undefined).map((body) => `\n${JSON.stringify(body)}`);
      const text = `${event.method} ${event.url} → ${outcome} en ${Math.round(event.durationMs)} ms${bodies.join("")}`;
      return { t, label: failed ? "Erreur" : "Réseau", text, failed, essential: failed };
    }
  }
}

function withLevel(t: number, label: string, level: string, text: string): Line {
  const failed = level === "error";
  return { t, label: failed ? "Erreur" : label, text, failed, essential: failed };
}

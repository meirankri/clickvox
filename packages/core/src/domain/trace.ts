export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

interface At {
  /** Milliseconds since the recording started: lines the event up with the video. */
  readonly t: number;
}

export type TraceEvent = At &
  (
    | { readonly type: "click"; readonly selector: string; readonly label: string; readonly x: number; readonly y: number }
    | { readonly type: "navigation"; readonly url: string }
    | { readonly type: "console"; readonly level: "debug" | "info" | "log" | "warn" | "error"; readonly text: string }
    | {
        readonly type: "request";
        readonly requestId: string;
        readonly method: string;
        readonly url: string;
        readonly status: number;
        readonly durationMs: number;
        readonly requestBody?: Json;
        readonly responseBody?: Json;
      }
    | { readonly type: "server_log"; readonly requestId: string; readonly level: string; readonly text: string }
    | {
        readonly type: "query";
        readonly requestId: string;
        /** Statement with its placeholders. Parameter values are never collected. */
        readonly statement: string;
        readonly durationMs: number;
        readonly rowCount?: number;
      }
  );

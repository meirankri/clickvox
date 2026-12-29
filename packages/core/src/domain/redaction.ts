import type { Json, TraceEvent } from "./trace";

export const REDACTED = "[redacted]";

const SECRET_KEY =
  /pass(word|wd|phrase)?$|mot_?de_?passe|secret|token|api_?-?key|authorization|cookie|session_?id|credential|private_?key|card_?number|cvv|cvc|iban/i;

const SECRET_TEXT: readonly RegExp[] = [
  /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, // JWT
  /\b(?:Bearer|Basic)\s+[\w.~+/=-]{8,}/gi,
  /\b(?:sk|pk|rk|ghp|gho|xox[abp])[-_][\w-]{10,}/g,
  /(?<=:\/\/)[^\s/:@]+:[^\s/@]+(?=@)/g, // user:password@host
  /(?<=\b(?:password|passwd|secret|token|api[_-]?key)["']?\s*[=:]\s*["']?)[^\s"',;&}]+/gi,
];

export const redactText = (text: string): string =>
  SECRET_TEXT.reduce((result, pattern) => result.replace(pattern, REDACTED), text);

export function redactJson(value: Json): Json {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (isList(value)) return value.map(redactJson);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SECRET_KEY.test(key) ? REDACTED : redactJson(item)]),
  );
}

export function redactUrl(url: string): string {
  const [beforeHash = "", hash] = splitOnce(url, "#");
  const [path = "", query] = splitOnce(beforeHash, "?");
  const safeQuery = query
    ?.split("&")
    .map((pair) => {
      const [key = ""] = splitOnce(pair, "=");
      return SECRET_KEY.test(key) ? `${key}=${REDACTED}` : redactText(pair);
    })
    .join("&");
  // OAuth hands tokens over in the hash.
  const safeHash = hash === undefined ? "" : `#${/[=&]/.test(hash) ? REDACTED : redactText(hash)}`;
  return redactText(path) + (safeQuery === undefined ? "" : `?${safeQuery}`) + safeHash;
}

/** Runs in the browser before sending, and again on the server, which does not trust the browser. */
export function redactEvent(event: TraceEvent): TraceEvent {
  switch (event.type) {
    case "click":
      return { ...event, label: redactText(event.label) };
    case "navigation":
      return { ...event, url: redactUrl(event.url) };
    case "console":
    case "server_log":
      return { ...event, text: redactText(event.text) };
    case "query":
      return { ...event, statement: redactText(event.statement) };
    case "request":
      return {
        ...event,
        url: redactUrl(event.url),
        ...(event.requestBody === undefined ? {} : { requestBody: redactJson(event.requestBody) }),
        ...(event.responseBody === undefined ? {} : { responseBody: redactJson(event.responseBody) }),
      };
  }
}

const isList = (value: Json): value is readonly Json[] => Array.isArray(value);

function splitOnce(text: string, separator: string): [string, string?] {
  const index = text.indexOf(separator);
  return index < 0 ? [text] : [text.slice(0, index), text.slice(index + separator.length)];
}

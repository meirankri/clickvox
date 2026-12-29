import { describe, expect, it } from "vitest";
import { REDACTED, redactJson, redactText, redactUrl } from "../src";

describe("redaction", () => {
  it("hides secret fields at any depth and keeps the rest", () => {
    expect(redactJson({ user: { email: "a@b.c", password: "x", items: [{ apiKey: "y", n: 1 }] } })).toEqual({
      user: { email: "a@b.c", password: REDACTED, items: [{ apiKey: REDACTED, n: 1 }] },
    });
  });

  it.each([
    "token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl",
    "Bearer abcdef123456",
    "postgres://admin:c2lnbmF0dXJl@db/app",
    'password="c2lnbmF0dXJl"',
    "key sk-abcdef1234567890",
  ])("hides the secret in %j", (text) => {
    expect(redactText(text)).toContain(REDACTED);
    expect(redactText(text)).not.toMatch(/c2lnbmF0dXJl|abcdef123456/);
  });

  it("cleans the query and the hash of a url", () => {
    expect(redactUrl("/cb?token=abc&tab=2#access_token=zzz")).toBe(`/cb?token=${REDACTED}&tab=2#${REDACTED}`);
    expect(redactUrl("/trips?tab=2#day-3")).toBe("/trips?tab=2#day-3");
  });
});

import type { TraceEvent } from "@clickvox/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { observe } from "../src/observe";
import { labelOf, selectorOf } from "../src/selector";

let events: TraceEvent[];
let restore: () => void;
const answer = vi.fn<typeof fetch>(async () => Response.json({ ok: true, token: "private" }));
const nativeFetch = window.fetch;

beforeEach(() => {
  window.fetch = answer;
  answer.mockClear();
  document.body.innerHTML = `<ul><li><button>Open</button></li><li><button>Open</button></li></ul>
    <input name="email" value="typed@private.test"><div id="widget"><button>Inside</button></div>`;
  events = [];
  restore = observe({
    elapsed: () => 1,
    emit: (event) => events.push(event),
    onClick: () => undefined,
    requestHeaders: () => ({ "x-clickvox-token": "signed" }),
    ignore: document.querySelector("#widget") ?? document.body,
  });
});
afterEach(() => {
  restore();
  window.fetch = nativeFetch;
});
const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
const ofType = (type: TraceEvent["type"]) => events.filter((event) => event.type === type);

it("designates the clicked element, and only it", () => {
  const second = document.querySelectorAll("li button")[1];
  if (!second) throw new Error("missing");
  expect(document.querySelectorAll(selectorOf(second))).toHaveLength(1);
  expect(document.querySelector(selectorOf(second))).toBe(second);
  click("li button");
  expect(ofType("click")).toMatchObject([{ label: "Open" }]);
});

it("names links by their address and fields by their label", () => {
  document.body.innerHTML = `<nav><a href="/a">A</a><a href="/b">B</a></nav><label>Departure <input value="typed"></label>`;
  const [link, field] = [document.querySelectorAll("a")[1], document.querySelector("input")];
  if (!link || !field) throw new Error("missing");
  expect(selectorOf(link)).toBe('a[href="/b"]');
  expect(labelOf(field)).toBe("Departure");
});

it("ignores clicks in the widget and never reads what was typed", () => {
  click("#widget button");
  expect(ofType("click")).toHaveLength(0);
  click("input");
  expect(JSON.stringify(events)).not.toContain("typed@private.test");
  expect(labelOf(document.querySelector("input") ?? document.body)).toBe("");
});

it("gives the token to the application's server, never to another site", async () => {
  await window.fetch(new URL("/api/trips", location.href));
  await window.fetch("https://elsewhere.test/api");
  const headers = answer.mock.calls.map(([request]) => request instanceof Request && request.headers.get("x-clickvox-token"));
  expect(headers).toEqual(["signed", null]);
});

it("records requests with their secrets hidden, and leaves the answer to the application", async () => {
  const response = await window.fetch(new URL("/api/trips?token=abc", location.href));
  expect(await response.json()).toEqual({ ok: true, token: "private" });
  await vi.waitFor(() => expect(ofType("request")).toHaveLength(1));
  expect(JSON.stringify(events)).not.toMatch(/private|token=abc/);
});

it("records navigation and logs, then puts everything back", () => {
  history.pushState({}, "", "#/trips/12");
  console.info("loaded", { count: 2 });
  expect(ofType("navigation").at(-1)).toMatchObject({ url: expect.stringContaining("#/trips/12") });
  expect(ofType("console")).toMatchObject([{ level: "info", text: 'loaded {"count":2}' }]);
  restore();
  const before = events.length;
  history.pushState({}, "", "#/other");
  click("li button");
  expect(events).toHaveLength(before);
  expect(window.fetch).toBe(answer);
});

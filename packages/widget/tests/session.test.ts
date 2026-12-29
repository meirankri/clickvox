import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ObserveOptions } from "../src/observe";
import { RefusedError, type Recording } from "../src/recorder";
import { createSession, type Session, type SessionPorts } from "../src/session";

const video = new Blob(["video"], { type: "video/webm" });
const image = new Blob(["image"], { type: "image/jpeg" });
let calls: string[];
let observed: Omit<ObserveOptions, "ignore"> | undefined;
let endSharing: () => void;
let session: Session;
let api: { [Name in keyof SessionPorts["api"]]: ReturnType<typeof vi.fn<SessionPorts["api"][Name]>> };
const stopRecording = vi.fn(async () => video);
const record = vi.fn<SessionPorts["record"]>();

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  observed = undefined;
  stopRecording.mockClear();
  const log = <T>(name: string, value: T) => async (): Promise<T> => (calls.push(name), value);
  const feedback = { id: "feedback-1" } as Awaited<ReturnType<SessionPorts["api"]["open"]>>;
  api = {
    open: vi.fn(log("open", feedback)),
    discard: vi.fn(log("discard", undefined)),
    trace: vi.fn(log("trace", undefined)),
    submit: vi.fn(log("submit", feedback)),
    upload: vi.fn(async (_id, role) => void calls.push(role)),
    list: vi.fn(async () => []),
    answer: vi.fn(async () => feedback),
  };
  record.mockReset().mockImplementation(
    async ({ microphone }): Promise<Recording> => ({
      microphone,
      level: () => 0,
      still: async () => image,
      stop: stopRecording,
      onEnded: (listener) => (endSharing = listener),
    }),
  );
  session = createSession({
    api,
    record,
    observe: (options) => ((observed = options), () => (observed = undefined)),
    token: () => "token",
    now: () => Date.now(),
  });
});
afterEach(() => vi.useRealTimers());

const act = (t: number) => {
  observed?.emit({ t, type: "navigation", url: "/" });
  observed?.onClick();
};

it("records, lets the reporter watch, then sends everything before submitting", async () => {
  await session.start();
  expect(session.state().stage).toMatchObject({ name: "recording", microphone: true });
  act(5);
  await session.stop();
  expect(session.state().stage).toMatchObject({ name: "review", video });
  expect(calls).toEqual(["open"]);
  await session.send("Open on the left");
  expect(calls).toEqual(["open", "trace", "recording", "still", "submit"]);
  expect(session.state().stage.name).toBe("sent");
  expect(observed).toBeUndefined();
});

it("ties the application's requests to the feedback", async () => {
  await session.start();
  vi.advanceTimersByTime(300);
  expect(observed?.requestHeaders("request-1")).toEqual({
    "x-clickvox-token": "token",
    "x-clickvox-feedback": "feedback-1",
    "x-clickvox-request": "request-1",
    "x-clickvox-t": "300",
  });
});

it("erases a cancelled recording and stops the microphone", async () => {
  await session.start();
  session.show("closed");
  await vi.waitFor(() => expect(calls).toEqual(["open", "discard"]));
  expect(stopRecording).toHaveBeenCalled();
  expect(observed).toBeUndefined();
});

it("opens nothing when refused, and can go on without the microphone", async () => {
  record.mockRejectedValueOnce(new RefusedError("microphone"));
  await session.start();
  expect(session.state().stage).toEqual({ name: "refused", what: "microphone" });
  expect(calls).toEqual([]);
  await session.start(false);
  expect(session.state().stage).toMatchObject({ name: "recording", microphone: false });
});

it("keeps the recording when sending fails, and does not send the video twice", async () => {
  await session.start();
  act(5);
  await session.stop();
  api.submit.mockRejectedValueOnce(new Error("offline"));
  await session.send("Title");
  expect(session.state()).toMatchObject({ stage: { name: "review", sending: false }, problem: "not_sent" });
  await session.send("Title");
  expect(session.state().stage.name).toBe("sent");
  expect(calls.filter((name) => name === "recording" || name === "still")).toEqual(["recording", "still"]);
});

it("keeps events that could not be sent for the next attempt", async () => {
  await session.start();
  act(1);
  api.trace.mockRejectedValueOnce(new Error("offline"));
  await vi.advanceTimersByTimeAsync(2_000);
  act(2);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(api.trace.mock.lastCall?.[1].map((event) => event.t)).toEqual([1, 2]);
});

it("goes to the review when sharing is stopped from the browser", async () => {
  await session.start();
  endSharing();
  await vi.waitFor(() => expect(session.state().stage.name).toBe("review"));
});

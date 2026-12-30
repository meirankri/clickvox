import { beforeEach, describe, expect, it } from "vitest";
import { feedbackUseCases, projectId, type Feedback, type FeedbackUseCases } from "../src";
import { carelessPorts, scope } from "./fakes";

const alice = scope("project-a", "reporter", "alice");
const bob = scope("project-a", "reporter", "bob");
const agent = scope("project-a", "agent", "claude");
const otherAgent = scope("project-b", "agent", "claude");
const page = { pageUrl: "https://app.test/trips?token=abc" };

let useCases: FeedbackUseCases;
let feedback: Feedback;

beforeEach(async () => {
  useCases = feedbackUseCases(carelessPorts());
  const draft = await useCases.open(alice, page);
  feedback = await useCases.submit(alice, draft.id, "Open on the left");
});

describe("isolation", () => {
  it("hides a feedback from every other project, whatever the action", async () => {
    const attempts = [
      useCases.details(otherAgent, feedback.id),
      useCases.start(otherAgent, feedback.id),
      useCases.ask(otherAgent, feedback.id, "?"),
      useCases.complete(otherAgent, feedback.id),
      useCases.appendTrace(otherAgent, feedback.id, []),
      useCases.addMedia(otherAgent, feedback.id, { role: "after", contentType: "image/png", sizeBytes: 1 }),
    ];
    for (const attempt of attempts) await expect(attempt).rejects.toMatchObject({ code: "not_found" });
    expect(await useCases.list(otherAgent)).toEqual([]);
  });

  it("does not trust an identical user id coming from another project", async () => {
    await expect(useCases.details(scope("project-b", "reporter", "alice"), feedback.id)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("shows reporters their own feedback only, and the team all of it", async () => {
    expect(await useCases.list(alice)).toHaveLength(1);
    expect(await useCases.list(bob)).toHaveLength(0);
    expect(await useCases.list(agent)).toHaveLength(1);
  });

  it.each(["../project-b", "a/b", "", "short", "x".repeat(65)])("refuses the unsafe id %j", (value) => {
    expect(() => projectId(value)).toThrow(TypeError);
  });
});

describe("draft", () => {
  it("tells the team once, when it is submitted", async () => {
    const told: string[] = [];
    useCases = feedbackUseCases(carelessPorts(async (_scope, { title }) => void told.push(title)));
    const draft = await useCases.open(alice, page);
    expect(told).toEqual([]);
    await useCases.submit(alice, draft.id, "Broken");
    await expect(useCases.submit(alice, draft.id, "Broken")).rejects.toMatchObject({ code: "conflict" });
    expect(told).toEqual(["Broken"]);
  });

  it("stays between the reporter and their browser until submitted", async () => {
    const draft = await useCases.open(alice, page);
    await useCases.appendTrace(alice, draft.id, [{ t: 1, type: "navigation", url: "/" }]);
    await expect(useCases.details(agent, draft.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(useCases.submit(bob, draft.id, "x")).rejects.toMatchObject({ code: "not_found" });
    expect(await useCases.list(agent)).toHaveLength(1);
    await useCases.submit(alice, draft.id, "Broken");
    expect(await useCases.list(agent)).toHaveLength(2);
  });
});

describe("discard", () => {
  it("erases a draft, never a submitted feedback nor someone else's draft", async () => {
    const draft = await useCases.open(alice, page);
    await expect(useCases.discard(bob, draft.id)).rejects.toMatchObject({ code: "not_found" });
    await useCases.discard(alice, draft.id);
    await expect(useCases.details(alice, draft.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(useCases.discard(alice, feedback.id)).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("life of a feedback", () => {
  it("is sorted by the team, not by the reporter", async () => {
    expect((await useCases.classify(agent, feedback.id, "bug")).kind).toBe("bug");
    await expect(useCases.classify(alice, feedback.id, "ux")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("goes from to do to done, with a question on the way", async () => {
    expect(feedback.status).toBe("todo");
    expect((await useCases.start(agent, feedback.id)).status).toBe("in_progress");
    expect((await useCases.ask(agent, feedback.id, "On mobile too?")).status).toBe("question");
    const answered = await useCases.answer(alice, feedback.id, "Yes");
    expect(answered.status).toBe("in_progress");
    expect(answered.messages.map((message) => message.text)).toEqual(["On mobile too?", "Yes"]);
    expect((await useCases.complete(agent, feedback.id)).status).toBe("done");
  });

  it("goes back to do when the question came before the work", async () => {
    await useCases.ask(agent, feedback.id, "Which page?");
    expect((await useCases.answer(alice, feedback.id, "Trips")).status).toBe("todo");
  });

  it("keeps the status in the hands of the team", async () => {
    await expect(useCases.start(alice, feedback.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(useCases.complete(agent, feedback.id)).rejects.toMatchObject({ code: "conflict" });
  });

  it("lets only the reporter answer", async () => {
    await useCases.ask(agent, feedback.id, "Which page?");
    await expect(useCases.answer(agent, feedback.id, "Trips")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("media", () => {
  it("separates the reporter's recording from the team's proof", async () => {
    const recording = { role: "recording", contentType: "video/webm", sizeBytes: 10 } as const;
    const after = { role: "after", contentType: "image/png", sizeBytes: 10 } as const;
    await useCases.addMedia(alice, feedback.id, recording);
    await useCases.addMedia(agent, feedback.id, after);
    await expect(useCases.addMedia(agent, feedback.id, recording)).rejects.toMatchObject({ code: "forbidden" });
    await expect(useCases.addMedia(alice, feedback.id, after)).rejects.toMatchObject({ code: "forbidden" });
    expect((await useCases.details(alice, feedback.id)).media.map((item) => item.role)).toEqual(["recording", "after"]);
  });

  it("replaces a recording whose upload failed, and shows the last picture on the board", async () => {
    const recording = { role: "recording", contentType: "video/webm", sizeBytes: 10 } as const;
    await useCases.addMedia(alice, feedback.id, recording);
    const { media: second } = await useCases.addMedia(alice, feedback.id, recording);
    const { media: still } = await useCases.addMedia(alice, feedback.id, { role: "still", contentType: "image/webp", sizeBytes: 9, t: 40 });
    expect((await useCases.details(agent, feedback.id)).media).toMatchObject([{ id: second.id }, { id: still.id, t: 40 }]);
    expect((await useCases.list(agent))[0]?.coverUrl).toContain(still.id);
  });

  it.each(["text/html", "image/svg+xml"])("refuses %s, which could run code", async (contentType) => {
    await expect(
      useCases.addMedia(agent, feedback.id, { role: "after", contentType, sizeBytes: 10 }),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});

it("stores the trace redacted and in order", async () => {
  await useCases.appendTrace(alice, feedback.id, [
    { t: 20, type: "console", level: "log", text: "Authorization: Bearer abcdefghijkl" },
    { t: 10, type: "navigation", url: "/login?token=abc&tab=1" },
  ]);
  const { trace } = await useCases.details(agent, feedback.id);
  expect(trace.map((event) => event.t)).toEqual([10, 20]);
  expect(JSON.stringify([trace, feedback])).not.toMatch(/abcdefghijkl|token=abc/);
});

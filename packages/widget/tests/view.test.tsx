import { render } from "preact";
import { expect, it, vi } from "vitest";
import { createSession } from "../src/session";
import { Widget } from "../src/view";

const unused = async (): Promise<never> => {
  throw new Error("unused");
};

it("shows a waiting question even when the list arrives before the widget listens", async () => {
  const question = { id: "feedback-1", status: "question" } as Awaited<ReturnType<Parameters<typeof createSession>[0]["api"]["list"]>>[number];
  const session = createSession({
    api: { open: unused, discard: unused, trace: unused, submit: unused, upload: unused, answer: unused, list: async () => [question] },
    record: unused,
    observe: () => () => undefined,
    token: () => "token",
    now: () => 0,
  });
  const root = document.createElement("div");
  render(<Widget session={session} proofs={async () => []} />, root);
  // Effects run after the first paint: a fast server answers before that.
  await session.refresh();
  await vi.waitFor(() => expect(root.textContent).toContain("1 question pour vous"), { timeout: 500 });
});

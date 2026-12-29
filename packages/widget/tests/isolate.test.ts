import { afterEach, expect, it, vi } from "vitest";
import { isolate } from "../src/isolate";

afterEach(() => {
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
});

it("lets the widget be used without the page's open dialog noticing", () => {
  document.body.innerHTML = `<div role="dialog"><input></div><div id="host"><button>Done</button></div>`;
  document.body.style.pointerEvents = "none";
  const host = document.querySelector<HTMLElement>("#host");
  const field = document.querySelector("input");
  if (!host || !field) throw new Error("missing");
  const closeDialog = vi.fn();
  const takeFocusBack = vi.fn();
  document.addEventListener("pointerdown", closeDialog);
  document.addEventListener("focusout", takeFocusBack);
  const release = isolate(host);

  host.querySelector("button")?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  field.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: host }));
  expect(closeDialog).not.toHaveBeenCalled();
  expect(takeFocusBack).not.toHaveBeenCalled();
  expect(host.style.pointerEvents).toBe("auto");

  field.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
  expect(takeFocusBack).toHaveBeenCalledTimes(1);
  release();
  document.removeEventListener("pointerdown", closeDialog);
  document.removeEventListener("focusout", takeFocusBack);
});

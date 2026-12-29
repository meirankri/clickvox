/** What pages listen to on the document to close or guard their own dialogs. */
const GUARDED = ["pointerdown", "mousedown", "touchstart", "focusin", "focusout", "keydown", "wheel", "touchmove"] as const;

/**
 * Keeps the widget usable while the page shows a modal dialog. Dialog libraries disable clicks on the
 * rest of the page, close when something else is clicked, and take the focus back: the widget must be
 * able to end a recording made inside a dialog, and leave that dialog open.
 */
export function isolate(host: HTMLElement): () => void {
  host.style.setProperty("pointer-events", "auto", "important");
  // Elements with a live region are not hidden from screen readers when a dialog opens.
  host.setAttribute("aria-live", "off");
  const keepInside = (event: Event): void => event.stopPropagation();
  for (const type of GUARDED) host.addEventListener(type, keepInside);
  // Leaving the dialog for the widget is announced by the dialog, not by the widget.
  const onLeave = (event: FocusEvent): void => {
    if (event.relatedTarget === host) event.stopImmediatePropagation();
  };
  window.addEventListener("focusout", onLeave, true);
  return () => window.removeEventListener("focusout", onLeave, true);
}

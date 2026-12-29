const STABLE = ["data-testid", "data-test", "data-id", "aria-label", "name", "href"] as const;

/** Shortest selector that designates this element alone, preferring attributes that survive a restyle. */
export function selectorOf(element: Element): string {
  const root = element.ownerDocument;
  const alone = (selector: string): boolean => root.querySelectorAll(selector).length === 1;
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== root.documentElement; node = node.parentElement) {
    const step = describe(node);
    const candidate = [step, ...steps].join(" > ");
    if (alone(candidate)) return candidate;
    steps.unshift(step + position(node));
    const precise = steps.join(" > ");
    if (alone(precise)) return precise;
  }
  return steps.join(" > ");
}

/** What the person sees on it. Never what they typed in it. */
export function labelOf(element: Element): string {
  const field = element.matches("input, textarea, select, [contenteditable]");
  const named = "labels" in element && element.labels instanceof NodeList ? element.labels[0]?.textContent : undefined;
  const text = element.getAttribute("aria-label") ?? named ?? element.getAttribute("placeholder") ?? (field ? "" : element.textContent);
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function describe(node: Element): string {
  const tag = node.localName;
  // Ids with digits are often generated (":r3:", "radix-12").
  if (node.id && !/[\d:]/.test(node.id)) return `${tag}#${CSS.escape(node.id)}`;
  const attribute = STABLE.find((name) => node.getAttribute(name));
  return attribute ? `${tag}[${attribute}=${JSON.stringify(node.getAttribute(attribute))}]` : tag;
}

function position(node: Element): string {
  const twins = [...(node.parentElement?.children ?? [])].filter((other) => other.localName === node.localName);
  return twins.length > 1 ? `:nth-of-type(${twins.indexOf(node) + 1})` : "";
}

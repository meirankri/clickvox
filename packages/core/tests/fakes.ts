import { DomainError, projectId, type Actor, type Feedback, type Notifier, type Ports, type ProjectScope, type TraceEvent } from "../src";

/**
 * Deliberately careless store: it ignores the scope entirely. If isolation holds here, it does not
 * depend on the adapter being right.
 */
export function carelessPorts(submitted: Notifier["submitted"] = async () => undefined): Ports {
  const feedbacks = new Map<string, Feedback>();
  const traces = new Map<string, TraceEvent[]>();
  let count = 0;
  return {
    feedbacks: {
      find: async (_scope, id) => feedbacks.get(id),
      list: async (_scope, { status }) => [...feedbacks.values()].filter((item) => !status || item.status === status),
      insert: async (_scope, feedback) => void feedbacks.set(feedback.id, feedback),
      remove: async (_scope, id) => void feedbacks.delete(id),
      update: async (_scope, previous, next) => {
        if (feedbacks.get(next.id)?.version !== previous.version) throw new DomainError("conflict", "Changed meanwhile");
        feedbacks.set(next.id, next);
      },
    },
    traces: {
      append: async (_scope, id, events) => void traces.set(id, [...(traces.get(id) ?? []), ...events]),
      read: async (_scope, id) => traces.get(id) ?? [],
    },
    media: {
      uploadUrl: async (scope, id, media) => `put:${scope.projectId}/${id}/${media.id}`,
      downloadUrl: async (scope, id, media) => `get:${scope.projectId}/${id}/${media.id}`,
    },
    notifier: { submitted },
    clock: { now: () => new Date("2026-12-29T12:00:00Z") },
    ids: { next: () => `identifier-${++count}` },
  };
}

const actor = (kind: Actor["kind"], id: string): Actor => ({ kind, id, name: id });
export const scope = (project: string, kind: Actor["kind"], id: string): ProjectScope => ({
  projectId: projectId(project),
  actor: actor(kind, id),
});

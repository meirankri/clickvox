import type { ProjectId } from "./ids";

export type ActorKind = "reporter" | "developer" | "agent";

export interface Actor {
  readonly kind: ActorKind;
  readonly id: string;
  readonly name: string;
}

/**
 * Who is acting, and in which single project. Built from a verified credential only, never from a
 * project id sent in a request. Every port that touches data requires one.
 */
export interface ProjectScope {
  readonly projectId: ProjectId;
  readonly actor: Actor;
}

export const isTeam = (actor: Actor): boolean => actor.kind !== "reporter";

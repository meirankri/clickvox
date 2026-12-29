import { createHash, randomBytes } from "node:crypto";
import { projectId, type ProjectScope } from "@clickvox/core";
import { claimedProject, isReporterToken, verifyReporter } from "@clickvox/token";

export interface AccessKey {
  readonly id: string;
  readonly kind: "developer" | "agent";
  readonly name: string;
  readonly projects: readonly { readonly id: string; readonly name: string }[];
}

/** Port: the only data read before knowing which project the caller belongs to. */
export interface AccessDirectory {
  publicKeyOf(project: string): Promise<string | undefined>;
  activeKey(hash: string): Promise<AccessKey | undefined>;
}

export const newAccessKey = (): string => `cvk_${randomBytes(32).toString("base64url")}`;
/** 256 random bits: a plain hash is enough, there is nothing to guess. */
export const hashAccessKey = (key: string): string => createHash("sha256").update(key).digest("hex");

/**
 * The single place where a scope is born. `requestedProject` only lets a developer choose among the
 * projects already attached to their key.
 */
export async function authenticate(
  directory: AccessDirectory,
  token: string,
  requestedProject?: string,
  now = new Date(),
): Promise<ProjectScope | undefined> {
  if (isReporterToken(token)) {
    const claimed = claimedProject(token);
    const publicKey = claimed && (await directory.publicKeyOf(claimed));
    const claims = publicKey ? verifyReporter(token, publicKey, now) : undefined;
    return claims && scopeOf(claims.project, { kind: "reporter", id: claims.id, name: claims.name });
  }
  const key = await directory.activeKey(hashAccessKey(token));
  if (!key) return undefined;
  const [only, ...others] = key.projects;
  const project = requestedProject ?? (others.length === 0 ? only?.id : undefined);
  if (!project || !key.projects.some(({ id }) => id === project)) return undefined;
  // An agent reads text written by clients: one key must never open a second project.
  if (key.kind === "agent" && others.length > 0) return undefined;
  return scopeOf(project, { kind: key.kind, id: key.id, name: key.name });
}

const scopeOf = (project: string, actor: ProjectScope["actor"]): ProjectScope => ({
  projectId: projectId(project),
  actor,
});

import { createHash, randomBytes } from "node:crypto";
import { projectId, type ProjectScope } from "@clickvox/core";
import { claimedProject, isReporterToken, verifyReporter } from "@clickvox/token";

/** Whoever a secret belongs to: an agent's key, or the session of someone who signed in. */
export interface Holder {
  readonly id: string;
  readonly name: string;
  readonly projects: readonly string[];
}

/** Port: the only data read before knowing which project the caller belongs to. */
export interface AccessDirectory {
  publicKeyOf(project: string): Promise<string | undefined>;
  agentKey(hash: string): Promise<Holder | undefined>;
  session(hash: string): Promise<Holder | undefined>;
}

/** "cvk" for an agent's key, "cvs" for a session, "cvl" for a password link, "cvi" for an invitation. */
export const newSecret = (prefix: "cvk" | "cvs" | "cvl" | "cvi"): string => `${prefix}_${randomBytes(32).toString("base64url")}`;
/** 256 random bits: a plain hash is enough, there is nothing to guess. */
export const hashSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");

/**
 * The single place where a scope is born. `requestedProject` only lets someone signed in choose among
 * the projects already open to their account.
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
  const kind = token.startsWith("cvs_") ? "developer" : "agent";
  const holder = await (kind === "developer" ? directory.session(hashSecret(token)) : directory.agentKey(hashSecret(token)));
  if (!holder) return undefined;
  const [only, ...others] = holder.projects;
  const project = requestedProject ?? (others.length === 0 ? only : undefined);
  if (!project || !holder.projects.includes(project)) return undefined;
  // An agent reads text written by clients: one key must never open a second project.
  if (kind === "agent" && others.length > 0) return undefined;
  return scopeOf(project, { kind, id: holder.id, name: holder.name });
}

const scopeOf = (project: string, actor: ProjectScope["actor"]): ProjectScope => ({
  projectId: projectId(project),
  actor,
});

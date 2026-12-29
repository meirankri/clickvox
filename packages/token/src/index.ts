import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";

/**
 * Pass that lets one person give feedback on one project. The host application signs it with its private
 * key; the feedback server only holds the public key, so a leak of its database forges nothing.
 */
export interface ReporterClaims {
  readonly project: string;
  readonly id: string;
  readonly name: string;
}

const PREFIX = "cvt1";
const MAX_LIFETIME_S = 3600;

const encode = (data: string | Buffer): string => Buffer.from(data).toString("base64url");
const signed = (payload: string): Buffer => Buffer.from(`${PREFIX}.${payload}`);
const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

export function generateProjectKeys(): { readonly publicKey: string; readonly privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: encode(publicKey.export({ type: "spki", format: "der" })),
    privateKey: encode(privateKey.export({ type: "pkcs8", format: "der" })),
  };
}

export function signReporter(claims: ReporterClaims, privateKey: string, now = new Date()): string {
  const { project, id, name } = claims;
  const payload = encode(JSON.stringify({ project, id, name, exp: seconds(now) + MAX_LIFETIME_S }));
  const key = createPrivateKey({ key: Buffer.from(privateKey, "base64url"), type: "pkcs8", format: "der" });
  return `${PREFIX}.${payload}.${encode(sign(null, signed(payload), key))}`;
}

export const isReporterToken = (token: string): boolean => token.startsWith(`${PREFIX}.`);

/** Project the token claims to be for. Unverified: only good for finding which public key to check. */
export const claimedProject = (token: string): string | undefined => read(token)?.claims.project;

export function verifyReporter(token: string, publicKey: string, now = new Date()): ReporterClaims | undefined {
  const parts = read(token);
  if (!parts) return undefined;
  const key = createPublicKey({ key: Buffer.from(publicKey, "base64url"), type: "spki", format: "der" });
  if (!verify(null, signed(parts.payload), key, parts.signature)) return undefined;
  const remaining = parts.exp - seconds(now);
  if (remaining <= 0 || remaining > MAX_LIFETIME_S) return undefined;
  return parts.claims;
}

function read(token: string) {
  const [prefix, payload, signature, ...rest] = token.split(".");
  if (prefix !== PREFIX || !payload || !signature || rest.length > 0) return undefined;
  try {
    const data: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof data !== "object" || data === null) return undefined;
    if (!("project" in data && "id" in data && "name" in data && "exp" in data)) return undefined;
    const { project, id, name, exp } = data;
    if (typeof project !== "string" || typeof id !== "string" || typeof name !== "string") return undefined;
    if (typeof exp !== "number" || !id) return undefined;
    return { payload, signature: Buffer.from(signature, "base64url"), exp, claims: { project, id, name } };
  } catch {
    return undefined;
  }
}

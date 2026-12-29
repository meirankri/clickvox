import { expect, it } from "vitest";
import { generateProjectKeys, signReporter, verifyReporter } from "../src";

const keys = generateProjectKeys();
const claims = { project: "project-a", id: "alice", name: "Alice" };
const now = new Date("2026-12-29T12:00:00Z");
const token = signReporter(claims, keys.privateKey, now);

it("accepts its own signature", () => {
  expect(verifyReporter(token, keys.publicKey, now)).toEqual(claims);
});

it("refuses the key of another project", () => {
  expect(verifyReporter(token, generateProjectKeys().publicKey, now)).toBeUndefined();
});

it("refuses an expired token", () => {
  expect(verifyReporter(token, keys.publicKey, new Date(now.getTime() + 3_600_000))).toBeUndefined();
});

it("refuses changed claims", () => {
  const [prefix, , signature] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...claims, project: "project-b", exp: 1798545600 })).toString("base64url");
  expect(verifyReporter(`${prefix}.${forged}.${signature}`, keys.publicKey, now)).toBeUndefined();
});

it.each(["", "cvt1", "cvt1..", "cvt1.e30.e30", "cvt1.%%%.x", "a.b.c.d"])("refuses %j without crashing", (value) => {
  expect(verifyReporter(value, keys.publicKey, now)).toBeUndefined();
});

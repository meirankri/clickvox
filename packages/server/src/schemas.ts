import { feedbackId, mediaId, projectId, type Feedback, type TraceEvent } from "@clickvox/core";
import { z } from "zod";
import { MIN_PASSWORD } from "./passwords";

const text = z.string().max(20_000);
const t = z.number().nonnegative();
const requestId = z.string().max(64);
const durationMs = z.number().nonnegative();

export const traceEvent: z.ZodType<TraceEvent> = z.discriminatedUnion("type", [
  z.object({ t, type: z.literal("click"), selector: text, label: text, x: z.number(), y: z.number() }),
  z.object({ t, type: z.literal("navigation"), url: text }),
  z.object({ t, type: z.literal("console"), level: z.enum(["debug", "info", "log", "warn", "error"]), text }),
  z.object({
    t,
    type: z.literal("request"),
    requestId,
    method: z.string().max(16),
    url: text,
    status: z.number().int(),
    durationMs,
    requestBody: z.json().optional(),
    responseBody: z.json().optional(),
  }),
  z.object({ t, type: z.literal("server_log"), requestId, level: z.string().max(16), text }),
  z.object({
    t,
    type: z.literal("query"),
    requestId,
    statement: text,
    durationMs,
    rowCount: z.number().int().optional(),
  }),
]);

export const kind = z.enum(["bug", "ux", "feature"]);
export const status = z.enum(["todo", "in_progress", "question", "done"]);
const mediaRole = z.enum(["recording", "still", "before", "after", "demo"]);
const actor = z.object({ kind: z.enum(["reporter", "developer", "agent"]), id: z.string(), name: z.string() });

export const storedFeedback: z.ZodType<Feedback> = z.object({
  id: z.string().transform(feedbackId),
  projectId: z.string().transform(projectId),
  reporter: actor,
  kind: kind.optional(),
  title: z.string(),
  pageUrl: z.string(),
  status: z.enum(["draft", ...status.options]),
  resumeTo: z.enum(["todo", "in_progress"]),
  messages: z.array(z.object({ author: actor, text: z.string(), at: z.coerce.date() })),
  media: z.array(z.object({ id: z.string().transform(mediaId), role: mediaRole, contentType: z.string(), t: t.optional() })),
  version: z.number().int(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

const email = z.string().trim().toLowerCase().pipe(z.email().max(200));
const newPassword = z.string().min(MIN_PASSWORD).max(200);
const secret = z.string().min(1).max(200);

export const requests = {
  open: z.object({ pageUrl: z.string().max(4000) }),
  submit: z.object({ title: z.string().min(1).max(300) }),
  list: z.object({ status: status.optional() }),
  trace: z.object({ events: z.array(traceEvent).max(500) }),
  media: z.object({ role: mediaRole, contentType: z.string().max(100), sizeBytes: z.number().int(), t: t.optional() }),
  kind: z.object({ kind }),
  signIn: z.object({ email, password: secret }),
  email: z.object({ email }),
  changePassword: z.object({ current: secret, next: newPassword }),
  resetPassword: z.object({ link: secret, password: newPassword }),
  link: z.object({ link: secret }),
  accept: z.object({ link: secret, name: z.string().trim().min(1).max(100), password: secret }),
  notifications: z.object({ email: z.boolean(), telegram: z.string().trim().regex(/^(-?\d{1,20})?$/) }),
  message: z.object({ text: z.string().min(1).max(10_000) }),
};

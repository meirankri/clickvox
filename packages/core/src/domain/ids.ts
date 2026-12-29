declare const brand: unique symbol;
type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type ProjectId = Brand<string, "ProjectId">;
export type FeedbackId = Brand<string, "FeedbackId">;
export type MediaId = Brand<string, "MediaId">;

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Ids end up in bucket paths: anything that could escape a folder is refused here, once. */
function parse(value: string, label: string): string {
  if (!SAFE_ID.test(value)) throw new TypeError(`Invalid ${label}`);
  return value;
}

export const projectId = (value: string): ProjectId => parse(value, "project id") as ProjectId;
export const feedbackId = (value: string): FeedbackId => parse(value, "feedback id") as FeedbackId;
export const mediaId = (value: string): MediaId => parse(value, "media id") as MediaId;

export type FailureCode = "not_found" | "forbidden" | "invalid" | "conflict";

export class DomainError extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

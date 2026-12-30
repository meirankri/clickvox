import { ApiError, type FeedbackApi } from "@clickvox/client";

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly role: "owner" | "member";
}

export interface Notifications {
  readonly email: boolean;
  /** Telegram conversation; empty when unused. */
  readonly telegram: string;
}

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly projects: readonly Project[];
  readonly notifications: Notifications;
  /** What this server is able to send. */
  readonly channels: { readonly email: boolean; readonly telegram: boolean };
}

export interface Invitation {
  readonly email: string;
  readonly project: string;
  readonly hasAccount: boolean;
}

export interface Team {
  readonly members: readonly { readonly id: string; readonly name: string; readonly email: string; readonly role: Project["role"] }[];
  readonly invitations: readonly { readonly id: string; readonly email: string }[];
}

export const MIN_PASSWORD = 12;

export function accountApi({ call }: FeedbackApi) {
  const read = async <T>(method: string, path: string, body?: unknown) => (await (await call(method, path, body)).json()) as T;
  const send = async (method: string, path: string, body?: unknown) => void (await call(method, path, body));
  return {
    account: () => read<Account>("GET", "/account"),
    signIn: (email: string, password: string) => send("POST", "/session", { email, password }),
    signOut: () => send("DELETE", "/session"),
    forgotPassword: (email: string) => send("POST", "/password/forgot", { email }),
    resetPassword: (link: string, password: string) => send("POST", "/password/reset", { link, password }),
    changePassword: (current: string, next: string) => send("POST", "/account/password", { current, next }),
    invitation: (link: string) => read<Invitation>("POST", "/invitation", { link }),
    accept: (link: string, name: string, password: string) => send("POST", "/invitation/accept", { link, name, password }),
    saveNotifications: (notifications: Notifications) => send("PUT", "/account/notifications", notifications),
    testNotifications: () => read<readonly { channel: "telegram" | "email"; sent: boolean }[]>("POST", "/account/notifications/test"),
    team: () => read<Team>("GET", "/team"),
    invite: (email: string) => read<{ link: string }>("POST", "/team/invitations", { email }),
    cancelInvitation: (id: string) => send("DELETE", `/team/invitations/${id}`),
    removeMember: (id: string) => send("DELETE", `/team/members/${id}`),
  };
}

export type AccountApi = ReturnType<typeof accountApi>;

const REASONS: Readonly<Record<number, string>> = {
  400: "Vérifiez ce que vous avez écrit.",
  429: "Trop d'essais. Attendez un quart d'heure, puis réessayez.",
};

/** What to tell the person. `reasons` adds to the usual ones, by HTTP status. */
export const explain = (error: unknown, reasons: Readonly<Record<number, string>> = {}): string =>
  (error instanceof ApiError && (reasons[error.status] ?? REASONS[error.status])) || "Le serveur ne répond pas. Réessayez.";

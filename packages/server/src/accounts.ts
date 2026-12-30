import { randomUUID } from "node:crypto";
import { DomainError, type ProjectScope } from "@clickvox/core";
import { hashSecret, newSecret } from "./access";
import type { Message, Messengers } from "./messengers";
import { hashPassword, MIN_PASSWORD, passwordMatches } from "./passwords";

export type Role = "owner" | "member";

export interface NotificationSettings {
  readonly email: boolean;
  /** Telegram conversation to write to; empty when unused. */
  readonly telegram: string;
}

export interface Account {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly projects: readonly { readonly id: string; readonly name: string; readonly role: Role }[];
  readonly notifications: NotificationSettings;
}

export interface Invitation {
  readonly email: string;
  readonly project: string;
  readonly hasAccount: boolean;
}

export interface Team {
  readonly members: readonly { readonly id: string; readonly name: string; readonly email: string; readonly role: Role }[];
  readonly invitations: readonly { readonly id: string; readonly email: string }[];
}

/** Port. Sessions and links are only ever given as hashes. */
export interface AccountStore {
  credentials(email: string): Promise<{ readonly id: string; readonly passwordHash?: string | undefined } | undefined>;
  bySession(session: string): Promise<Account | undefined>;
  openSession(session: string, accountId: string): Promise<void>;
  closeSession(session: string): Promise<void>;
  /** Counts this attempt too, before the password is looked at: simultaneous guesses all count. */
  countAttempt(email: string): Promise<number>;
  forgetAttempts(email: string): Promise<void>;
  /** Closes every session but `keep`. */
  changePassword(accountId: string, passwordHash: string, keep: string): Promise<void>;
  addPasswordLink(link: string, accountId: string): Promise<void>;
  /** Works once, and closes every session. */
  usePasswordLink(link: string, passwordHash: string): Promise<boolean>;
  saveNotifications(accountId: string, settings: NotificationSettings): Promise<void>;
  roleOf(scope: ProjectScope): Promise<Role | undefined>;
  team(scope: ProjectScope): Promise<Team>;
  removeMember(scope: ProjectScope, accountId: string): Promise<void>;
  /** Replaces the previous invitation of the same person to this project. */
  invite(scope: ProjectScope, id: string, link: string, email: string): Promise<void>;
  cancelInvitation(scope: ProjectScope, id: string): Promise<void>;
  invitation(link: string): Promise<Invitation | undefined>;
  /** Works once. With `created`, the account is born at the same time. */
  accept(link: string, accountId: string, created?: { readonly name: string; readonly passwordHash: string }): Promise<boolean>;
}

const MAX_ATTEMPTS = 10;

export interface AccountOptions {
  readonly messengers: Messengers;
  /** Address of this server, for the links it sends. Never taken from a request, which could lie. */
  readonly publicUrl: string;
}

export function accountUseCases(store: AccountStore, { messengers, publicUrl }: AccountOptions) {
  async function limitAttempts(email: string): Promise<void> {
    if ((await store.countAttempt(email)) > MAX_ATTEMPTS) throw new DomainError("too_many", "Too many attempts, wait a few minutes");
  }

  /** The account's id, or a refusal that does not say which of the two was wrong. */
  async function verify(email: string, password: string): Promise<string> {
    await limitAttempts(email);
    const found = await store.credentials(email);
    if (!(await passwordMatches(password, found?.passwordHash)) || !found) throw new DomainError("forbidden", "Wrong email or password");
    await store.forgetAttempts(email);
    return found.id;
  }

  async function newSession(accountId: string): Promise<string> {
    const session = newSecret("cvs");
    await store.openSession(hashSecret(session), accountId);
    return session;
  }

  /** Only an owner looks at the team, and only at the team of the project they are in. */
  async function ownerOnly(scope: ProjectScope): Promise<void> {
    if (scope.actor.kind !== "developer" || (await store.roleOf(scope)) !== "owner") {
      throw new DomainError("forbidden", "Reserved to the project's owners");
    }
  }

  async function invitation(link: string): Promise<Invitation> {
    const found = await store.invitation(hashSecret(link));
    if (!found) throw expiredLink();
    return found;
  }

  return {
    signIn: async (email: string, password: string): Promise<string> => newSession(await verify(email, password)),
    signOut: (session: string) => store.closeSession(hashSecret(session)),
    account: (session: string) => store.bySession(hashSecret(session)),

    async changePassword(account: Account, session: string, current: string, next: string): Promise<void> {
      await store.changePassword(await verify(account.email, current), await hashPassword(next), hashSecret(session));
    },

    /** Answers the same whether the account exists or not. */
    async forgotPassword(email: string): Promise<void> {
      if (!messengers.email) throw new DomainError("unavailable", "This server does not send emails");
      await limitAttempts(email);
      const found = await store.credentials(email);
      if (!found) return;
      const link = newSecret("cvl");
      await store.addPasswordLink(hashSecret(link), found.id);
      await messengers.email.send(email, {
        subject: "Choisir un nouveau mot de passe",
        text: "Ce lien permet de choisir un nouveau mot de passe pour Clickvox. Il marche une seule fois, pendant 24 heures. Si vous n'avez rien demandé, ignorez ce message.",
        link: `${publicUrl}/dashboard/#/acces/${link}`,
      });
    },

    async resetPassword(link: string, password: string): Promise<void> {
      if (!(await store.usePasswordLink(hashSecret(link), await hashPassword(password)))) throw expiredLink();
    },

    channels: () => ({ email: Boolean(messengers.email), telegram: Boolean(messengers.telegram) }),
    saveNotifications: (account: Account, settings: NotificationSettings) => store.saveNotifications(account.id, settings),
    /** One result per channel turned on. */
    async testNotifications(account: Account) {
      const results = await sendTo(messengers, account, {
        subject: "Message d'essai de Clickvox",
        text: "Message d'essai : vous serez prévenu ici à chaque nouveau retour.",
        link: `${publicUrl}/dashboard/`,
      });
      return results.map(({ channel, error }) => ({ channel, sent: !error }));
    },

    async team(scope: ProjectScope): Promise<Team> {
      await ownerOnly(scope);
      return store.team(scope);
    },
    async removeMember(scope: ProjectScope, accountId: string): Promise<void> {
      await ownerOnly(scope);
      if (accountId === scope.actor.id) throw new DomainError("invalid", "You cannot remove yourself");
      await store.removeMember(scope, accountId);
    },
    /**
     * Gives a link to pass on, whether or not the address already has an account: joining always takes
     * that link and, for an existing account, its password.
     */
    async invite(scope: ProjectScope, email: string): Promise<string> {
      await ownerOnly(scope);
      const link = newSecret("cvi");
      await store.invite(scope, randomUUID(), hashSecret(link), email);
      return link;
    },
    async cancelInvitation(scope: ProjectScope, id: string): Promise<void> {
      await ownerOnly(scope);
      await store.cancelInvitation(scope, id);
    },

    invitation,
    /** Opens a session for the person who joined. */
    async accept(link: string, name: string, password: string): Promise<string> {
      const { email, hasAccount } = await invitation(link);
      if (!hasAccount && password.length < MIN_PASSWORD) throw new DomainError("invalid", "The password is too short");
      const id = hasAccount ? await verify(email, password) : randomUUID();
      const created = hasAccount ? undefined : { name, passwordHash: await hashPassword(password) };
      if (!(await store.accept(hashSecret(link), id, created))) throw expiredLink();
      return newSession(id);
    },
  };
}

export type AccountUseCases = ReturnType<typeof accountUseCases>;

const expiredLink = () => new DomainError("not_found", "This link has expired or was already used");

export type Recipient = Pick<Account, "email" | "notifications">;

/** Sends to every channel this person turned on, each on its own: one failure does not stop the others. */
export function sendTo(messengers: Messengers, { email, notifications }: Recipient, message: Message) {
  const targets = [
    { channel: "telegram", messenger: messengers.telegram, address: notifications.telegram },
    { channel: "email", messenger: messengers.email, address: notifications.email ? email : "" },
  ] as const;
  return Promise.all(
    targets.flatMap(({ channel, messenger, address }) =>
      messenger && address
        ? [
            messenger.send(address, message).then(
              () => ({ channel, error: undefined }),
              (error: unknown) => {
                const reason = error instanceof Error ? error.message : String(error);
                console.error(`[alert] ${channel}: ${reason}`);
                return { channel, error: reason };
              },
            ),
          ]
        : [],
    ),
  );
}

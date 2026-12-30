import { createTransport } from "nodemailer";
import { z } from "zod";

export interface Message {
  readonly subject: string;
  readonly text: string;
  readonly link: string;
}

/** Port: one way to reach someone. `to` is an email address or a Telegram conversation. */
export interface Messenger {
  send(to: string, message: Message): Promise<void>;
}

/** What this server was given the means to use. */
export interface Messengers {
  readonly email?: Messenger;
  readonly telegram?: Messenger;
}

/** The person sending a feedback waits for these messages: better give up than keep them waiting. */
const TIMEOUT_MS = 5000;

export function telegramMessenger(token: string, fetch: typeof globalThis.fetch = globalThis.fetch): Messenger {
  return {
    async send(to, { text, link }) {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // No "parse_mode": what the client wrote stays plain text.
        body: JSON.stringify({ chat_id: to, text: `${text}\n${link}`, link_preview_options: { is_disabled: true } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return;
      const answer = z.object({ description: z.string() }).safeParse(await response.json().catch(() => undefined));
      throw new Error(`Telegram answered ${response.status} ${answer.data?.description ?? ""}`.trim());
    },
  };
}

/** Any provider that gives SMTP access: "smtps://user:password@host". */
export function emailMessenger(url: string, from: string): Messenger {
  const transport = createTransport({ url, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
  return {
    async send(to, { subject, text, link }) {
      await transport.sendMail({ from, to, subject, text: `${text}\n\n${link}` });
    },
  };
}

import { Icon, Problem } from "@clickvox/ui";
import { useEffect, useState } from "preact/hooks";
import { Field, Form, NewPassword } from "./access";
import { explain, type Account, type AccountApi, type Project, type Team } from "./account";

interface SettingsProps {
  readonly api: AccountApi;
  readonly account: Account;
  readonly project: Project;
  readonly back: string;
  readonly onChange: () => Promise<void>;
}

export function Settings({ api, account, project, back, onChange }: SettingsProps) {
  return (
    <main class="page settings">
      <a class="link back" href={back}>
        <Icon name="back" />
        Tous les retours
      </a>
      <h1>Réglages</h1>
      <Alerts api={api} account={account} onChange={onChange} />
      {project.role === "owner" && <People key={project.id} api={api} account={account} project={project} />}
      <Password api={api} />
    </main>
  );
}

const CHANNELS = { telegram: "Telegram", email: "mail" } as const;

function Alerts({ api, account, onChange }: Pick<SettingsProps, "api" | "account" | "onChange">) {
  const { channels, notifications } = account;
  const [email, setEmail] = useState(notifications.email);
  const [onTelegram, setOnTelegram] = useState(notifications.telegram !== "");
  const [telegram, setTelegram] = useState(notifications.telegram);
  const [result, setResult] = useState<{ readonly sent: string; readonly failed: string }>();
  const wanted = email || onTelegram;
  return (
    <section class="section">
      <h2>Être prévenu</h2>
      <p class="soft">Un message part dès qu'un client envoie un retour, pour tous vos projets.</p>
      <Form
        action={wanted ? "Enregistrer et recevoir un essai" : "Enregistrer"}
        reasons={{ 400: "L'identifiant Telegram est un nombre." }}
        onSend={async () => {
          setResult(undefined);
          await api.saveNotifications({ email, telegram: onTelegram ? telegram : "" });
          const tests = await api.testNotifications();
          const named = (sent: boolean) => tests.filter((test) => test.sent === sent).map(({ channel }) => CHANNELS[channel]).join(" et ");
          setResult({ sent: named(true), failed: named(false) });
          await onChange();
        }}
      >
        <label class="check">
          <input type="checkbox" checked={onTelegram} disabled={!channels.telegram} onChange={({ currentTarget }) => setOnTelegram(currentTarget.checked)} />
          Sur Telegram
        </label>
        {!channels.telegram && <small class="soft">Ce serveur n'a pas de bot Telegram.</small>}
        {onTelegram && (
          <Field
            id="telegram"
            label="Identifiant de votre conversation"
            value={telegram}
            onChange={setTelegram}
            hint="Un nombre, que le bot @userinfobot vous donne. Écrivez une première fois au bot qui vous préviendra, sinon il ne peut pas vous répondre."
          />
        )}
        <label class="check">
          <input type="checkbox" checked={email} disabled={!channels.email} onChange={({ currentTarget }) => setEmail(currentTarget.checked)} />
          Par mail, à {account.email}
        </label>
        {!channels.email && <small class="soft">Ce serveur n'envoie pas de mails.</small>}
        <div role="status">
          {result && !result.failed && <p class="success">{result.sent ? `C'est enregistré. Essai envoyé par ${result.sent}.` : "C'est enregistré."}</p>}
          {result?.failed && (
            <Problem>
              C'est enregistré, mais l'essai par {result.failed} n'est pas parti.
              {result.failed.includes(CHANNELS.telegram) && " Vérifiez l'identifiant, et que vous avez déjà écrit au bot."}
            </Problem>
          )}
        </div>
      </Form>
    </section>
  );
}

function People({ api, account, project }: Pick<SettingsProps, "api" | "account" | "project">) {
  const [team, setTeam] = useState<Team>();
  const [problem, setProblem] = useState("");
  const [email, setEmail] = useState("");
  const [invited, setInvited] = useState<{ readonly email: string; readonly address: string }>();
  const load = () => api.team().then(setTeam, (error: unknown) => setProblem(explain(error)));
  useEffect(() => void load(), []);
  const act = async (work: () => Promise<void>): Promise<void> => {
    setProblem("");
    await work().catch((error: unknown) => setProblem(explain(error)));
    await load();
  };
  return (
    <section class="section">
      <h2>Équipe du projet {project.name}</h2>
      <p class="soft">Ces personnes voient tous les retours de ce projet.</p>
      {problem && <Problem>{problem}</Problem>}
      <ul class="people">
        {team?.members.map(({ id, name, email: address }) => (
          <li key={id}>
            <span>
              <b>{name}</b> <span class="soft">{address}</span>
            </span>
            {id !== account.id && (
              <button class="link" aria-label={`Retirer ${name}`} onClick={() => act(() => api.removeMember(id))}>
                Retirer
              </button>
            )}
          </li>
        ))}
        {team?.invitations.map(({ id, email: address }) => (
          <li key={id}>
            <span class="soft">{address}, invitation en attente</span>
            <button class="link" aria-label={`Annuler l'invitation de ${address}`} onClick={() => act(() => api.cancelInvitation(id))}>
              Annuler
            </button>
          </li>
        ))}
      </ul>
      <Form
        action="Créer un lien d'invitation"
        onSend={async () => {
          const { link } = await api.invite(email);
          setInvited({ email, address: `${location.origin}${location.pathname}#/invite/${link}` });
          setEmail("");
          await load();
        }}
      >
        <Field id="invited" label="Inviter une personne" type="email" value={email} onChange={setEmail} hint="Son adresse mail. Le lien marche une fois, pendant 7 jours." />
      </Form>
      {invited && (
        <div class="field" role="status">
          <label for="invitation">Lien à envoyer à {invited.email}</label>
          <input id="invitation" type="text" readOnly value={invited.address} onFocus={({ currentTarget }) => currentTarget.select()} />
        </div>
      )}
    </section>
  );
}

function Password({ api }: Pick<SettingsProps, "api">) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  return (
    <section class="section">
      <h2>Mot de passe</h2>
      <Form
        action="Changer le mot de passe"
        reasons={{ 403: "Le mot de passe actuel est incorrect." }}
        onSend={async () => {
          setDone(false);
          await api.changePassword(current, next);
          setCurrent("");
          setNext("");
          setDone(true);
        }}
      >
        <Field id="current" label="Mot de passe actuel" type="password" autocomplete="current-password" value={current} onChange={setCurrent} />
        <NewPassword value={next} onChange={setNext} />
        <div role="status">{done && <p class="success">C'est changé. Vos autres appareils sont déconnectés.</p>}</div>
      </Form>
    </section>
  );
}

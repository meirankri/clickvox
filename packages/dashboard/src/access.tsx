import { Problem } from "@clickvox/ui";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { explain, MIN_PASSWORD, type AccountApi, type Invitation } from "./account";

const EXPIRED = "Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.";

interface FieldProps {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly type?: "text" | "email" | "password";
  readonly autocomplete?: string;
  readonly hint?: string | undefined;
  readonly min?: number;
}

export function Field({ id, label, value, onChange, type = "text", autocomplete, hint, min }: FieldProps) {
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <input
        id={id}
        // Preact types each kind of input apart, and cannot follow a variable one.
        type={type as "text"}
        required
        minLength={min}
        autocomplete={autocomplete}
        aria-describedby={hint && `${id}-hint`}
        value={value}
        onInput={({ currentTarget }) => onChange(currentTarget.value)}
      />
      {hint && (
        <small id={`${id}-hint`} class="soft">
          {hint}
        </small>
      )}
    </div>
  );
}

export const NewPassword = ({ value, onChange }: Pick<FieldProps, "value" | "onChange">) => (
  <Field
    id="new-password"
    label="Nouveau mot de passe"
    type="password"
    autocomplete="new-password"
    hint={`${MIN_PASSWORD} caractères au moins.`}
    min={MIN_PASSWORD}
    value={value}
    onChange={onChange}
  />
);

interface FormProps {
  readonly children: ComponentChildren;
  readonly action: string;
  readonly class?: string;
  readonly reasons?: Readonly<Record<number, string>>;
  readonly onSend: () => Promise<void>;
}

/** Sends once at a time, and says what went wrong. */
export function Form({ children, action, class: name, reasons, onSend }: FormProps) {
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  return (
    <form
      class={name}
      onSubmit={async (event) => {
        event.preventDefault();
        setSending(true);
        setProblem("");
        await onSend().catch((error: unknown) => setProblem(explain(error, reasons)));
        setSending(false);
      }}
    >
      {children}
      {problem && <Problem>{problem}</Problem>}
      <button class="button primary" disabled={sending}>
        {action}
      </button>
    </form>
  );
}

interface AccessProps {
  readonly api: AccountApi;
  /** The session is open: load the account. */
  readonly onOpen: () => Promise<void>;
}

export function SignIn({ api, onOpen }: AccessProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotten, setForgotten] = useState(false);
  const [sent, setSent] = useState(false);
  const address = <Field id="email" label="Adresse mail" type="email" autocomplete="username" value={email} onChange={setEmail} />;

  if (sent) {
    return (
      <main class="access">
        <h1>Regardez vos mails</h1>
        <p>Si {email} a un compte, un lien pour choisir un nouveau mot de passe vient de partir. Il marche pendant 24 heures.</p>
      </main>
    );
  }
  return (
    <main class="access">
      <h1>{forgotten ? "Mot de passe oublié" : "Retours"}</h1>
      {forgotten ? (
        <Form
          key="forgotten"
          action="Recevoir un lien par mail"
          reasons={{ 503: "Ce serveur n'envoie pas de mails. Demandez un lien à la personne qui l'a installé." }}
          onSend={async () => {
            await api.forgotPassword(email);
            setSent(true);
          }}
        >
          {address}
        </Form>
      ) : (
        <Form
          key="sign-in"
          action="Se connecter"
          reasons={{ 403: "Adresse ou mot de passe incorrect." }}
          onSend={async () => {
            await api.signIn(email, password);
            await onOpen();
          }}
        >
          {address}
          <Field id="password" label="Mot de passe" type="password" autocomplete="current-password" value={password} onChange={setPassword} />
        </Form>
      )}
      <button class="link" onClick={() => setForgotten(!forgotten)}>
        {forgotten ? "Revenir à la connexion" : "Mot de passe oublié ?"}
      </button>
    </main>
  );
}

export function ChoosePassword({ api, link }: { readonly api: AccountApi; readonly link: string }) {
  const [password, setPassword] = useState("");
  return (
    <main class="access">
      <h1>Choisir un mot de passe</h1>
      <Form
        action="Enregistrer le mot de passe"
        reasons={{ 404: EXPIRED }}
        onSend={async () => {
          await api.resetPassword(link, password);
          location.hash = "";
        }}
      >
        <NewPassword value={password} onChange={setPassword} />
      </Form>
    </main>
  );
}

export function Join({ api, link, onOpen }: AccessProps & { readonly link: string }) {
  const [invitation, setInvitation] = useState<Invitation>();
  const [problem, setProblem] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  useEffect(() => {
    api.invitation(link).then(setInvitation, (error: unknown) => setProblem(explain(error, { 404: EXPIRED })));
  }, [link]);

  if (!invitation) return <main class="access">{problem && <Problem>{problem}</Problem>}</main>;
  const { email, project, hasAccount } = invitation;
  return (
    <main class="access">
      <h1>Rejoindre {project}</h1>
      <p>
        {hasAccount ? "Entrez le mot de passe de votre compte" : "Créez votre compte"} <b>{email}</b>.
      </p>
      <Form
        action="Rejoindre"
        reasons={{ 403: "Mot de passe incorrect.", 404: EXPIRED }}
        onSend={async () => {
          await api.accept(link, hasAccount ? email : name, password);
          await onOpen();
          location.hash = "";
        }}
      >
        {!hasAccount && <Field id="name" label="Votre prénom" autocomplete="given-name" value={name} onChange={setName} />}
        {hasAccount ? (
          <Field id="password" label="Mot de passe" type="password" autocomplete="current-password" value={password} onChange={setPassword} />
        ) : (
          <NewPassword value={password} onChange={setPassword} />
        )}
      </Form>
    </main>
  );
}

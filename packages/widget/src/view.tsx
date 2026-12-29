import type { Wire } from "@clickvox/client";
import type { FeedbackSummary } from "@clickvox/core";
import { clock, Film, Icon, Problem, Proofs, when } from "@clickvox/ui";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Session, Stage } from "./session";

type Feedback = Wire<FeedbackSummary>;
export type LoadProofs = (id: string) => Promise<readonly { readonly id: string; readonly role: string; readonly url: string }[]>;

interface ViewProps {
  readonly session: Session;
  readonly proofs: LoadProofs;
}

export function Widget({ session, proofs }: ViewProps) {
  const [state, setState] = useState(session.state());
  useEffect(() => {
    const sync = () => setState(session.state());
    // The list may have arrived between the first render and this effect.
    sync();
    return session.subscribe(sync);
  }, [session]);
  const { stage, feedbacks, problem } = state;
  const problemText = problem && (
    <Problem>
      {problem === "offline"
        ? "Impossible de joindre le serveur. Vérifiez votre connexion, puis réessayez."
        : "L'envoi n'a pas abouti. Rien n'est perdu : réessayez."}
    </Problem>
  );
  const close = () => session.show("closed");

  switch (stage.name) {
    case "closed": {
      const asked = feedbacks.filter((feedback) => feedback.status === "question").length;
      return (
        <div class="launch">
          {asked > 0 && (
            <button class="asked" onClick={() => session.show("list")}>
              {asked} question{asked > 1 && "s"} pour vous
            </button>
          )}
          <button onClick={() => session.show("ready")}>
            <Icon name="talk" />
            Faire un retour
          </button>
        </div>
      );
    }
    case "ready":
    case "starting":
      return (
        <Panel title="Montrez-nous, en parlant" onClose={close}>
          <ul class="steps">
            <li>
              <Icon name="screen" />
              <span>Refaites ce que vous voulez signaler, comme d'habitude.</span>
            </li>
            <li>
              <Icon name="microphone" />
              <span>Dites à voix haute ce que vous voudriez à la place.</span>
            </li>
          </ul>
          <button class="button record full" disabled={stage.name === "starting"} onClick={() => session.start()}>
            Commencer l'enregistrement
          </button>
          {problemText}
          <p class="soft" style="margin-top:10px">
            Votre navigateur demandera l'accès à cet onglet et au micro. Vous pourrez revoir l'enregistrement avant de l'envoyer.
          </p>
          <button class="link" onClick={() => session.show("list")}>
            Voir mes retours
          </button>
        </Panel>
      );
    case "refused":
      return stage.what === "microphone" ? (
        <Panel title="Le micro est bloqué" onClose={close}>
          <p style="margin:6px 0 16px">
            Pour l'autoriser, cliquez sur l'icône à gauche de l'adresse du site, puis activez « Micro ».
          </p>
          <button class="button primary full" onClick={() => session.start()}>
            Réessayer
          </button>
          <button class="button full" style="margin-top:8px" onClick={() => session.start(false)}>
            Continuer sans le micro
          </button>
        </Panel>
      ) : (
        <Panel title="L'écran n'est pas partagé" onClose={close}>
          <p style="margin:6px 0 16px">Recommencez, puis choisissez « Partager » dans la fenêtre du navigateur.</p>
          <button class="button primary full" onClick={() => session.start()}>
            Réessayer
          </button>
        </Panel>
      );
    case "recording":
      return <RecordingBar stage={stage} session={session} />;
    case "review":
      return <Review stage={stage} session={session} problem={problemText} />;
    case "sent":
      return (
        <Panel title="C'est envoyé" onClose={close}>
          <p style="margin:6px 0 16px">Si nous avons une question, elle s'affichera ici, à côté du bouton.</p>
          <button class="button primary full" onClick={close}>
            Fermer
          </button>
          <button class="button full" style="margin-top:8px" onClick={() => session.show("ready")}>
            Faire un autre retour
          </button>
        </Panel>
      );
    case "list":
      return (
        <Panel title="Mes retours" kind="drawer" onClose={close}>
          <button class="button primary full" style="margin-top:14px" onClick={() => session.show("ready")}>
            Faire un retour
          </button>
          {problemText}
          {feedbacks.length === 0 && (
            <p class="empty" style="margin-top:20px">
              Vos retours apparaîtront ici, avec leur avancement.
            </p>
          )}
          <Group title="Votre réponse est attendue" feedbacks={feedbacks.filter(({ status }) => status === "question")}>
            {(feedback) => <Question feedback={feedback} session={session} />}
          </Group>
          <Group title="On s'en occupe" feedbacks={feedbacks.filter(({ status }) => status === "todo" || status === "in_progress")}>
            {(feedback) => <Progress feedback={feedback} />}
          </Group>
          <Group title="Terminés" feedbacks={feedbacks.filter(({ status }) => status === "done")}>
            {(feedback) => <Done feedback={feedback} proofs={proofs} />}
          </Group>
        </Panel>
      );
  }
}

interface PanelProps {
  readonly title: string;
  readonly kind?: "drawer";
  readonly onClose?: () => void;
  readonly children: ComponentChildren;
}

function Panel({ title, kind, onClose, children }: PanelProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), [title]);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      style="outline:none"
      class={`panel ${kind ?? ""}`}
      aria-label={title}
      onKeyDown={(event) => event.key === "Escape" && onClose?.()}
    >
      <div class="top">
        {kind ? <h1>{title}</h1> : <h2>{title}</h2>}
        {onClose && (
          <button class="icon-button" aria-label="Fermer" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function RecordingBar({ stage, session }: { readonly stage: Extract<Stage, { name: "recording" }>; readonly session: Session }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), 120);
    return () => clearInterval(timer);
  }, []);
  const level = stage.level();
  return (
    <>
      <div class="frame" />
      <section class="panel bar" aria-label="Enregistrement en cours">
        <span class="live" />
        <b>{clock((Date.now() - stage.startedAt) / 1000)}</b>
        {stage.microphone ? (
          <span class="meter" role="img" aria-label="Niveau du micro">
            {[0.6, 1, 0.75].map((weight) => (
              <i key={weight} style={{ transform: `scaleY(${Math.max(0.2, Math.min(1, level * weight * 1.4))})` }} />
            ))}
          </span>
        ) : (
          <span class="soft">Sans micro</span>
        )}
        <button class="link" onClick={() => session.show("closed")}>
          Annuler
        </button>
        <button class="button primary" onClick={() => session.stop()}>
          J'ai terminé
        </button>
      </section>
    </>
  );
}

interface ReviewProps {
  readonly stage: Extract<Stage, { name: "review" }>;
  readonly session: Session;
  readonly problem: ComponentChildren;
}

function Review({ stage: { video, sending }, session, problem }: ReviewProps) {
  const [title, setTitle] = useState("");
  const url = useMemo(() => video && URL.createObjectURL(video), [video]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return (
    <Panel title="Votre retour est prêt">
      {url && (
        <div style="margin-top:10px">
          <Film src={url} />
        </div>
      )}
      <form
        style="margin-top:16px"
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim()) void session.send(title);
        }}
      >
        <label for="title">En une phrase, que faut-il changer ?</label>
        <input
          id="title"
          type="text"
          maxLength={300}
          autocomplete="off"
          placeholder="Ex. : ouvrir la fiche à gauche"
          value={title}
          onInput={({ currentTarget }) => setTitle(currentTarget.value)}
        />
        {problem}
        <button class="button primary full" style="margin-top:12px" disabled={sending || !title.trim()}>
          {sending ? "Envoi en cours…" : "Envoyer"}
        </button>
      </form>
      {!sending && (
        <div class="top" style="margin-top:6px">
          <button class="link" onClick={() => session.start()}>
            Recommencer
          </button>
          <button class="link" onClick={() => session.show("closed")}>
            Supprimer
          </button>
        </div>
      )}
    </Panel>
  );
}

interface GroupProps {
  readonly title: string;
  readonly feedbacks: readonly Feedback[];
  readonly children: (feedback: Feedback) => ComponentChildren;
}

function Group({ title, feedbacks, children }: GroupProps) {
  if (feedbacks.length === 0) return null;
  return (
    <section class="group">
      <h3>{title}</h3>
      {feedbacks.map((feedback) => (
        <article key={feedback.id} class={`item ${feedback.status === "question" ? "asked" : ""}`}>
          <b>{feedback.title}</b>
          {children(feedback)}
        </article>
      ))}
    </section>
  );
}

function Question({ feedback, session }: { readonly feedback: Feedback; readonly session: Session }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const question = feedback.messages.at(-1);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (!text.trim()) return;
        setSending(true);
        await session.answer(feedback.id, text);
        setSending(false);
      }}
    >
      <p style="margin-top:6px">
        {question?.author.name} : {question?.text}
      </p>
      <textarea
        rows={2}
        aria-label="Votre réponse"
        placeholder="Votre réponse"
        value={text}
        onInput={({ currentTarget }) => setText(currentTarget.value)}
      />
      <button class="button primary" disabled={sending || !text.trim()}>
        Répondre
      </button>
    </form>
  );
}

function Progress({ feedback }: { readonly feedback: Feedback }) {
  const reached = feedback.status === "in_progress" ? 2 : 1;
  return (
    <>
      <p class="soft">Envoyé {when(feedback.createdAt)}</p>
      <div class="track">
        {["Reçu", "En cours", "Terminé"].map((step, index) => (
          <span key={step} class={index < reached ? "reached" : ""}>
            {step}
          </span>
        ))}
      </div>
    </>
  );
}

function Done({ feedback, proofs }: { readonly feedback: Feedback; readonly proofs: LoadProofs }) {
  const [media, setMedia] = useState<Awaited<ReturnType<LoadProofs>>>([]);
  useEffect(() => {
    if (feedback.media.length > 0) proofs(feedback.id).then(setMedia, () => undefined);
  }, [feedback.id, feedback.media.length]);
  return (
    <>
      <p class="soft">Terminé {when(feedback.updatedAt)}</p>
      <Proofs media={media} />
    </>
  );
}

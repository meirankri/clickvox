import { ApiError, feedbackApi, type FeedbackApi, type Wire } from "@clickvox/client";
import type { FeedbackDetails, FeedbackKind, FeedbackStatus, FeedbackSummary, MediaRole } from "@clickvox/core";
import { clock, Film, Icon, Problem, Proofs, sharedStyles, when } from "@clickvox/ui";
import { render } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { lineOf } from "./events";
import { dashboardStyles } from "./styles";

interface Account {
  readonly name: string;
  readonly projects: readonly { readonly id: string; readonly name: string }[];
}

const STATUSES = { todo: "À faire", in_progress: "En cours", question: "Question posée", done: "Terminé" } as const;
const EMPTY = {
  todo: "Aucun retour en attente.",
  in_progress: "Rien en cours.",
  question: "Aucune question sans réponse.",
  done: "Rien de terminé pour l'instant.",
} as const;
const KINDS: Readonly<Record<FeedbackKind, string>> = { bug: "Bug", ux: "Amélioration", feature: "Nouveauté" };
const REFRESH_MS = 15_000;

/** "#/project/feedback": the browser's back button and shared links work. */
function useRoute() {
  const read = () => location.hash.split("/").slice(1).map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const update = () => setRoute(read());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return route;
}
const link = (...parts: string[]): string => `#/${parts.map(encodeURIComponent).join("/")}`;

/** Loads now, then regularly while the page is visible. */
function useLive<T>(load: () => Promise<T>) {
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      setValue(await load());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [load]);
  useEffect(() => {
    setValue(undefined);
    void reload();
    const timer = setInterval(() => !document.hidden && void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { value, failed, reload };
}

function App() {
  const [account, setAccount] = useState<Account | null>();
  const [projectId, feedbackId] = useRoute();
  const project = account?.projects.find(({ id }) => id === projectId) ?? account?.projects[0];
  const api = useMemo(
    () =>
      feedbackApi({
        server: "",
        fetch: fetch.bind(window),
        headers: async (): Promise<Record<string, string>> => (project ? { "x-clickvox-project": project.id } : {}),
      }),
    [project?.id],
  );
  useEffect(() => {
    api.call("GET", "/session").then(async (response) => setAccount((await response.json()) as Account), () => setAccount(null));
  }, []);

  if (account === undefined) return null;
  if (!account || !project) return <Login api={api} onOpen={setAccount} />;
  if (feedbackId) return <Detail key={feedbackId} api={api} id={feedbackId} back={link(project.id)} />;
  return <Board key={project.id} api={api} account={account} project={project.id} onClose={() => setAccount(null)} />;
}

function Login({ api, onOpen }: { readonly api: FeedbackApi; readonly onOpen: (account: Account) => void }) {
  const [key, setKey] = useState("");
  const [problem, setProblem] = useState("");
  return (
    <form
      class="login"
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          onOpen((await (await api.call("POST", "/session", { key: key.trim() })).json()) as Account);
        } catch (error) {
          const refused = error instanceof ApiError && error.status === 401;
          setProblem(refused ? "Cette clé n'ouvre pas le tableau de bord. Il faut une clé de développeur active." : "Le serveur ne répond pas. Réessayez.");
        }
      }}
    >
      <h1>Retours</h1>
      <label for="key">Clé d'accès</label>
      <input id="key" type="password" autocomplete="current-password" value={key} onInput={({ currentTarget }) => setKey(currentTarget.value)} />
      {problem && <Problem>{problem}</Problem>}
      <button class="button primary full" disabled={!key.trim()}>
        Ouvrir
      </button>
    </form>
  );
}

function Status({ status, label }: { readonly status: keyof typeof STATUSES; readonly label?: string }) {
  return (
    <span class={`status ${status}`}>
      <Icon name={status} />
      {label ?? STATUSES[status]}
    </span>
  );
}

interface BoardProps {
  readonly api: FeedbackApi;
  readonly account: Account;
  readonly project: string;
  readonly onClose: () => void;
}

function Board({ api, account, project, onClose }: BoardProps) {
  const { value: feedbacks, failed } = useLive<readonly Wire<FeedbackSummary>[]>(api.list);
  return (
    <main class="page">
      <div class="top">
        <h1>Retours</h1>
        <div class="actions">
          <select aria-label="Projet" value={project} onChange={({ currentTarget }) => (location.hash = link(currentTarget.value))}>
            {account.projects.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button class="link" onClick={() => api.call("DELETE", "/session").then(onClose, () => undefined)}>
            Se déconnecter
          </button>
        </div>
      </div>
      {failed && <Problem>Le serveur ne répond pas. Nouvel essai dans quelques secondes.</Problem>}
      {feedbacks && (
        <div class="board">
          {(Object.keys(STATUSES) as (keyof typeof STATUSES)[]).map((status) => {
            const column = feedbacks.filter((feedback) => feedback.status === status);
            return (
              <section key={status}>
                <header>
                  <Status status={status} />
                  <span class="soft">{column.length}</span>
                </header>
                {column.map((feedback) => (
                  <a key={feedback.id} class="card" href={link(project, feedback.id)}>
                    {feedback.coverUrl && <img src={feedback.coverUrl} alt="" />}
                    <b>{feedback.title}</b>
                    <small>
                      {feedback.reporter.name}, {when(feedback.createdAt)}
                    </small>
                  </a>
                ))}
                {column.length === 0 && <p class="empty">{EMPTY[status]}</p>}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}

function Detail({ api, id, back }: { readonly api: FeedbackApi; readonly id: string; readonly back: string }) {
  const { value: details, failed, reload } = useLive<Wire<FeedbackDetails>>(useCallback(() => api.details(id), [api, id]));
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const recording = details?.media.find(({ role }) => role === "recording");
  // Links are renewed at each refresh: keep the first one, or the video would restart each time.
  const [film, setFilm] = useState<{ readonly id: string; readonly url: string }>();
  useEffect(() => {
    if (recording && recording.id !== film?.id) setFilm(recording);
  }, [recording?.id]);

  const act = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
      setProblem("");
    } catch (error) {
      const changed = error instanceof ApiError && error.status === 409;
      setProblem(changed ? "Ce retour a changé entre-temps. Voici sa dernière version." : "Ça n'a pas été enregistré. Réessayez.");
    }
    await reload();
  };

  const backLink = (
    <a class="link back" href={back}>
      <Icon name="back" />
      Tous les retours
    </a>
  );
  if (!details) {
    return <main class="page">{failed && <Problem>Ce retour est introuvable, ou le serveur ne répond pas.</Problem>}{backLink}</main>;
  }
  const { feedback, media, trace } = details;
  const status = feedback.status as Exclude<FeedbackStatus, "draft">;
  const who = feedback.reporter.name;
  const working = status === "todo" || status === "in_progress";
  return (
    <main class="page">
      {backLink}
      <div class="heading">
        <div>
          <h1>{feedback.title}</h1>
          <div class="facts">
            <Status status={status} label={status === "question" ? `En attente de la réponse de ${who}` : undefined} />
            <span>
              {who}, {when(feedback.createdAt)}
            </span>
            <select
              aria-label="Type de retour"
              value={feedback.kind ?? ""}
              onChange={({ currentTarget }) => act(() => api.classify(id, currentTarget.value as FeedbackKind))}
            >
              <option value="" disabled>
                Type à choisir
              </option>
              {Object.entries(KINDS).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div class="actions">
          {working && !asking && (
            <button class="button" onClick={() => setAsking(true)}>
              Poser une question
            </button>
          )}
          {status === "todo" && (
            <button class="button primary" onClick={() => act(() => api.start(id))}>
              Commencer
            </button>
          )}
          {status === "in_progress" && (
            <button class="button primary" onClick={() => act(() => api.complete(id))}>
              Marquer comme terminé
            </button>
          )}
        </div>
      </div>
      {problem && <Problem>{problem}</Problem>}
      {asking && working && (
        <Ask who={who} onCancel={() => setAsking(false)} onSend={(text) => act(() => api.ask(id, text)).then(() => setAsking(false))} />
      )}
      <div class="columns">
        <div>
          {film ? (
            <Film src={film.url} videoRef={video} onTime={setSeconds} onError={() => recording && setFilm(recording)} />
          ) : (
            <p class="empty">Ce retour n'a pas de vidéo.</p>
          )}
          {feedback.messages.length > 0 && (
            <section class="section">
              <h2>Échanges</h2>
              {feedback.messages.map((message) => (
                <p key={message.at} class="message">
                  <b>{message.author.name}</b>
                  <br />
                  {message.text}
                </p>
              ))}
            </section>
          )}
          <section class="section">
            <h2>Avant et après</h2>
            <Proofs media={media} />
            <div class="actions" style="margin-top:12px">
              <Upload label="Capture avant" role="before" accept="image/png,image/jpeg,image/webp" onFile={(role, file) => act(() => api.upload(id, role, file))} />
              <Upload label="Capture après" role="after" accept="image/png,image/jpeg,image/webp" onFile={(role, file) => act(() => api.upload(id, role, file))} />
              <Upload label="Vidéo" role="demo" accept="video/mp4,video/webm" onFile={(role, file) => act(() => api.upload(id, role, file))} />
            </div>
          </section>
        </div>
        <Events
          trace={trace}
          seconds={seconds}
          onSeek={(t) => {
            setSeconds(t);
            if (video.current) video.current.currentTime = t;
          }}
        />
      </div>
    </main>
  );
}

function Ask({ who, onSend, onCancel }: { readonly who: string; readonly onSend: (text: string) => Promise<void>; readonly onCancel: () => void }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <form
      class="asking"
      onSubmit={(event) => {
        event.preventDefault();
        void onSend(text);
      }}
    >
      <label for="question">Votre question à {who}</label>
      <textarea id="question" ref={field} rows={2} value={text} onInput={({ currentTarget }) => setText(currentTarget.value)} />
      <div class="actions">
        <button class="button primary" disabled={!text.trim()}>
          Envoyer la question
        </button>
        <button type="button" class="button" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}

interface UploadProps {
  readonly label: string;
  readonly role: MediaRole;
  readonly accept: string;
  readonly onFile: (role: MediaRole, file: File) => Promise<void>;
}

function Upload({ label, role, accept, onFile }: UploadProps) {
  const [sending, setSending] = useState(false);
  return (
    <label class="button file">
      {sending ? "Envoi en cours…" : label}
      <input
        type="file"
        accept={accept}
        disabled={sending}
        onChange={async ({ currentTarget }) => {
          const file = currentTarget.files?.[0];
          if (!file) return;
          setSending(true);
          await onFile(role, file);
          currentTarget.value = "";
          setSending(false);
        }}
      />
    </label>
  );
}

interface EventsProps {
  readonly trace: Wire<FeedbackDetails>["trace"];
  readonly seconds: number;
  readonly onSeek: (seconds: number) => void;
}

function Events({ trace, seconds, onSeek }: EventsProps) {
  const [all, setAll] = useState(false);
  const lines = useMemo(() => trace.map(lineOf), [trace]).filter((line) => all || line.essential);
  const current = lines.filter((line) => line.t / 1000 <= seconds + 0.05).at(-1);
  return (
    <section>
      <div class="top">
        <h2>Ce qui s'est passé</h2>
        <div class="choice">
          <button aria-pressed={!all} onClick={() => setAll(false)}>
            L'essentiel
          </button>
          <button aria-pressed={all} onClick={() => setAll(true)}>
            Tout
          </button>
        </div>
      </div>
      <div class="events">
        {lines.map((line, index) => (
          <button
            key={index}
            class={`event ${line === current ? "now" : ""} ${line.failed ? "failed" : ""}`}
            onClick={() => onSeek(line.t / 1000)}
          >
            <span>{clock(line.t / 1000)}</span>
            <span>{line.label}</span>
            <code>{line.text}</code>
          </button>
        ))}
        {lines.length === 0 && <p style="padding:14px" class="soft">Rien à montrer.</p>}
      </div>
    </section>
  );
}

const style = document.createElement("style");
style.textContent = sharedStyles + dashboardStyles;
document.head.append(style);
const root = document.querySelector("#root");
if (root) render(<App />, root);

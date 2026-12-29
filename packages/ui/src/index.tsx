import type { ComponentChildren, Ref } from "preact";

export { sharedStyles } from "./styles";

const ICONS = {
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  screen: "M3 5h18v11H3zM9 20h6",
  microphone: "M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3",
  talk: "M4 5h16v11H10l-5 4v-4H4z",
  todo: "M12 4a8 8 0 100 16 8 8 0 000-16z",
  in_progress: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2",
  question: "M12 4a8 8 0 100 16 8 8 0 000-16zM10 10a2 2 0 113 1.7c-.7.4-1 .8-1 1.3M12 16h.01",
  done: "M12 4a8 8 0 100 16 8 8 0 000-16zM8.5 12l2.5 2.5 4.5-5",
} as const;

export function Icon({ name }: { readonly name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

interface FilmProps {
  readonly src: string;
  readonly videoRef?: Ref<HTMLVideoElement>;
  readonly onTime?: (seconds: number) => void;
  readonly onError?: () => void;
}

export function Film({ src, videoRef, onTime, onError }: FilmProps) {
  return (
    <video
      class="film"
      controls
      playsInline
      preload="metadata"
      src={src}
      ref={videoRef}
      onError={onError}
      onLoadedMetadata={({ currentTarget: video }) => {
        // Browsers record without writing the duration: jumping to the end makes them work it out.
        if (Number.isFinite(video.duration)) return;
        video.addEventListener("durationchange", () => (video.currentTime = 0), { once: true });
        video.currentTime = 1e9;
      }}
      onTimeUpdate={({ currentTarget: video }) => Number.isFinite(video.duration) && onTime?.(video.currentTime)}
    />
  );
}

interface Proof {
  readonly id: string;
  readonly role: string;
  readonly url: string;
}

const last = (media: readonly Proof[], role: string): Proof | undefined => media.filter((item) => item.role === role).at(-1);

/** What the team shows once the work is done. Renders nothing when there is nothing to show. */
export function Proofs({ media }: { readonly media: readonly Proof[] }) {
  const demo = last(media, "demo");
  const pictures = [
    ["Avant", last(media, "before")],
    ["Après", last(media, "after")],
  ] as const;
  return (
    <>
      {pictures.some(([, picture]) => picture) && (
        <div class="pair">
          {pictures.map(
            ([label, picture]) =>
              picture && (
                <figure key={label}>
                  <figcaption>{label}</figcaption>
                  <a href={picture.url} target="_blank" rel="noreferrer">
                    <img src={picture.url} alt={`${label} la modification`} />
                  </a>
                </figure>
              ),
          )}
        </div>
      )}
      {demo && (
        <div style="margin-top:12px">
          <Film src={demo.url} />
        </div>
      )}
    </>
  );
}

const day = (date: Date): string => date.toDateString();

export function when(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString("fr-FR", { hour: "numeric", minute: "2-digit" }).replace(":", " h ");
  if (day(date) === day(now)) return `aujourd'hui à ${time}`;
  if (day(date) === day(new Date(now.getTime() - 86_400_000))) return `hier à ${time}`;
  return `le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
}

export const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function Problem({ children }: { readonly children: ComponentChildren }) {
  return (
    <p class="problem" role="alert">
      {children}
    </p>
  );
}

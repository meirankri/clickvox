export type Refused = "screen" | "microphone";

export class RefusedError extends Error {
  constructor(readonly what: Refused) {
    super(`${what} refused`);
    this.name = "RefusedError";
  }
}

export interface Recording {
  readonly microphone: boolean;
  /** Loudness between 0 and 1: shows people that they are heard. */
  level(): number;
  /** Picture of the screen right now. */
  still(): Promise<Blob | undefined>;
  stop(): Promise<Blob | undefined>;
  /** The person stopped sharing from the browser's own bar. */
  onEnded(listener: () => void): void;
}

/** Port: the session does not know how a screen is recorded. */
export type StartRecording = (options: { readonly microphone: boolean }) => Promise<Recording>;

const TYPES = ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"];
const SOUND_TYPES = ["audio/webm", "audio/mp4"];
const MAX_STILL_WIDTH = 1280;

export const browserRecorder: StartRecording = async ({ microphone }) => {
  // Known refusal: say it before asking for the screen, not after.
  if (microphone && (await microphoneBlocked())) throw new RefusedError("microphone");
  // Phones cannot share their screen: they record the voice, and the trace tells the rest.
  const screen = "getDisplayMedia" in navigator.mediaDevices ? await shareTab() : undefined;
  const voice = microphone
    ? await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
        stopAll(screen);
        throw new RefusedError("microphone");
      })
    : undefined;

  const stream = new MediaStream([...(screen?.getVideoTracks() ?? []), ...(voice?.getAudioTracks() ?? [])]);
  const mimeType = (screen ? TYPES : SOUND_TYPES).find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = stream.getTracks().length > 0 ? new MediaRecorder(stream, mimeType ? { mimeType } : {}) : undefined;
  const chunks: Blob[] = [];
  recorder?.addEventListener("dataavailable", ({ data }) => chunks.push(data));
  recorder?.start(1000);
  const meter = voice && loudness(voice);
  const picture = screen && (await pictures(screen));

  return {
    microphone,
    level: () => meter?.level() ?? 0,
    still: async () => picture?.take(),
    onEnded: (listener) => screen?.getVideoTracks()[0]?.addEventListener("ended", listener),
    async stop() {
      if (recorder && recorder.state !== "inactive") {
        const stopped = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
        recorder.stop();
        await stopped;
      }
      stopAll(screen);
      stopAll(voice);
      picture?.close();
      await meter?.close();
      return recorder ? new Blob(chunks, { type: recorder.mimeType }) : undefined;
    },
  };
};

function shareTab(): Promise<MediaStream> {
  // Chrome then offers this very tab instead of a list of windows. Other browsers ignore the option.
  const options: DisplayMediaStreamOptions & { preferCurrentTab: boolean } = { video: { frameRate: 15 }, audio: false, preferCurrentTab: true };
  return navigator.mediaDevices.getDisplayMedia(options).catch(() => {
    throw new RefusedError("screen");
  });
}

async function microphoneBlocked(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "denied";
  } catch {
    return false;
  }
}

function loudness(stream: MediaStream) {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  return {
    level() {
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0);
      return Math.min(1, peak / 48);
    },
    close: () => context.close(),
  };
}

async function pictures(stream: MediaStream) {
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => undefined);
  return {
    async take(): Promise<Blob | undefined> {
      if (!video.videoWidth) return undefined;
      const scale = Math.min(1, MAX_STILL_WIDTH / video.videoWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? undefined), "image/jpeg", 0.8));
    },
    close() {
      video.srcObject = null;
    },
  };
}

const stopAll = (stream?: MediaStream): void => stream?.getTracks().forEach((track) => track.stop());

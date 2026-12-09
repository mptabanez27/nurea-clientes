import { getLocalFile, saveLocalFile } from "./localFiles";

const pending = new Map<string, Promise<Blob | null>>();

// Captura um frame do vídeo (arquivo local ou URL) como JPEG.
// `at` em segundos; sem valor, usa um ponto logo no início do vídeo.
export async function captureVideoFrame(source: Blob | string, at?: number, maxSide = 640): Promise<Blob | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const isBlob = typeof source !== "string";
    const url = isBlob ? URL.createObjectURL(source) : source;
    let finished = false;
    const timer = window.setTimeout(() => finish(null), 15000);

    function finish(poster: Blob | null) {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (isBlob) URL.revokeObjectURL(url);
      resolve(poster);
    }

    function draw() {
      if (!video.videoWidth || !video.videoHeight) { finish(null); return; }
      const ratio = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
      canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
      const context = canvas.getContext("2d");
      if (!context) { finish(null); return; }
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(finish, "image/jpeg", 0.85);
      } catch {
        // Vídeo de outro domínio sem CORS: o navegador bloqueia a cópia do frame.
        finish(null);
      }
    }

    if (!isBlob) video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = () => finish(null);
    video.onseeked = draw;
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const target = at ?? Math.min(0.1, duration / 2);
      if (target > 0.01) video.currentTime = Math.min(target, Math.max(0, duration - 0.05));
      else if (video.readyState >= 2) draw();
    };
    video.onloadeddata = () => {
      if (video.currentTime === 0 && !(at && at > 0.01) && (!Number.isFinite(video.duration) || video.duration <= 0.2)) draw();
    };
    video.src = url;
  });
}

// Capa automática de um vídeo recém-escolhido: o primeiro frame, em boa resolução.
export async function createAutoCover(file: File): Promise<File | null> {
  if (!file.type.startsWith("video/")) return null;
  const blob = await captureVideoFrame(file, undefined, 1440).catch(() => null);
  if (!blob) return null;
  const base = file.name.replace(/\.[^.]+$/, "") || "video";
  return new File([blob], `capa-automatica-${base}.jpg`, { type: "image/jpeg" });
}

function cachedPoster(key: string, make: () => Promise<Blob | null>): Promise<Blob | null> {
  const inProgress = pending.get(key);
  if (inProgress) return inProgress;
  const task = (async () => {
    const existing = await getLocalFile(key).catch(() => undefined);
    if (existing) return existing;
    const poster = await make();
    if (poster) await saveLocalFile(key, poster).catch(() => {});
    return poster;
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export async function getVideoPoster(id: string, videoBlob: Blob): Promise<Blob | null> {
  return cachedPoster(`poster:${id}`, () => captureVideoFrame(videoBlob));
}

// Vídeos já salvos na nuvem sem capa: gera o primeiro frame e guarda neste navegador.
export async function getRemoteVideoPoster(id: string, url: string): Promise<Blob | null> {
  return cachedPoster(`poster:${id}`, () => captureVideoFrame(url));
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Play } from "lucide-react";
import Artwork from "./Artwork";
import { Attachment, Content } from "@/lib/demo";
import { getLocalFile } from "@/lib/localFiles";
import { getRemoteVideoPoster, getVideoPoster } from "@/lib/videoPoster";

type Props = {
  content: Content;
  brand: string;
  mode?: "grid" | "list" | "detail" | "story";
  slideIndex?: number;
  attachment?: Attachment | null;
};

const emptyMedia: Attachment[] = [];

export function InteractiveVideoPlayer({
  src,
  poster,
  isDemo = false,
  title,
  coverStyle,
  onPosterError,
}: {
  src: string;
  poster?: string;
  onPosterError?: (src?: string) => void;
  isDemo?: boolean;
  title?: string;
  coverStyle?: React.CSSProperties;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);

  useEffect(() => {
    setHasPlayed(false);
    setIsPlaying(false);
  }, [src, poster]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => {
      setIsPlaying(true);
      setHasPlayed(true);
    };
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      setIsPlaying(false);
      setHasPlayed(false);
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
    };
  }, [src]);

  const handlePlayToggle = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      video.play().catch((err) => {
        console.warn("Reprodução prevenida pelo navegador:", err);
      });
    } else {
      video.pause();
    }
  };

  const showCover = Boolean(poster) && !hasPlayed;

  return (
    <div
      className="interactive-video-player"
      onClick={(event) => {
        // Cliques no próprio vídeo já são tratados pelos controles nativos;
        // tratar de novo aqui faria o vídeo tocar e pausar no mesmo clique.
        if (event.target === videoRef.current) return;
        handlePlayToggle(event);
      }}
    >
      <video
        ref={videoRef}
        key={src}
        src={src}
        poster={poster}
        controls
        playsInline
        preload="metadata"
        className="interactive-video-element"
        aria-label={title || "Vídeo da publicação"}
      />
      {showCover && (
        <div className="video-custom-cover-frame" onClick={handlePlayToggle}>
          <img
            src={poster}
            alt={title ? `Capa de: ${title}` : "Capa do vídeo"}
            className="video-custom-cover-img"
            style={coverStyle}
            onError={() => onPosterError?.(poster)}
          />
        </div>
      )}
      {!isPlaying && (
        <div className="video-play-overlay">
          <button
            type="button"
            className="video-big-play-btn"
            onClick={handlePlayToggle}
            aria-label="Reproduzir vídeo"
          >
            <Play size={36} fill="#ffffff" color="#ffffff" style={{ marginLeft: "4px" }} />
          </button>
          {isDemo && !showCover && (
            <span className="video-demo-tag">
              Vídeo demonstrativo (Reels) · Clique no play para assistir
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function MediaPreview({ content, brand, mode = "grid", slideIndex = 0, attachment }: Props) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [posters, setPosters] = useState<Record<string, string>>({});
  const [coverBlobUrl, setCoverBlobUrl] = useState<string | null>(null);
  const [filesResolved, setFilesResolved] = useState(false);
  // Capas que falharam ao carregar: são ignoradas e o vídeo mostra o primeiro frame.
  const [brokenCovers, setBrokenCovers] = useState<string[]>([]);
  const markBroken = (src?: string) => { if (src) setBrokenCovers((list) => (list.includes(src) ? list : [...list, src])); };

  const coverAttachment =
    (content.coverFileId ? content.attachments?.find((a) => a.id === content.coverFileId) : null) ||
    content.attachments?.find((a) => a.name?.startsWith("Capa · "));

  const coverFileId = content.coverFileId || coverAttachment?.id;
  const directCoverUrl = content.coverUrl || coverAttachment?.url;

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (coverFileId && !directCoverUrl) {
      getLocalFile(coverFileId)
        .then((blob) => {
          if (blob && active) {
            createdUrl = URL.createObjectURL(blob);
            setCoverBlobUrl(createdUrl);
          }
        })
        .catch(() => {});
    } else {
      setCoverBlobUrl(null);
    }
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [coverFileId, directCoverUrl]);

  const items = useMemo(() => {
    if (attachment) return [attachment];
    if (content.media?.length) return content.media;
    const visual = content.attachments?.find((item) => item.type.startsWith("image/") || item.type.startsWith("video/"));
    return visual ? [visual] : emptyMedia;
  }, [attachment, content.media, content.attachments]);

  useEffect(() => {
    let active = true;
    const created: string[] = [];
    setUrls({});
    setPosters({});
    setFilesResolved(false);
    Promise.all(
      items.map(async (item) => {
        if (item.url) {
          if (item.coverUrl) {
            setPosters((previous) => ({ ...previous, [item.id]: item.coverUrl! }));
          } else if (item.coverFileId) {
            const custom = await getLocalFile(item.coverFileId);
            if (custom && active) {
              const posterUrl = URL.createObjectURL(custom);
              created.push(posterUrl);
              setPosters((previous) => ({ ...previous, [item.id]: posterUrl }));
            }
          } else if (item.type.startsWith("video/")) {
            // Vídeo salvo sem capa: mostra o primeiro frame em vez da tela preta.
            getRemoteVideoPoster(item.id, item.url)
              .then((poster) => {
                if (!poster || !active) return;
                const posterUrl = URL.createObjectURL(poster);
                created.push(posterUrl);
                setPosters((previous) => ({ ...previous, [item.id]: posterUrl }));
              })
              .catch(() => {});
          }
          return [item.id, item.url] as const;
        }
        const blob = await getLocalFile(item.id);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        created.push(url);
        if (item.type.startsWith("video/")) {
          if (item.coverUrl) {
            setPosters((previous) => ({ ...previous, [item.id]: item.coverUrl! }));
          } else {
            const posterPromise = item.coverFileId
              ? getLocalFile(item.coverFileId).then((custom) => custom ?? getVideoPoster(item.id, blob))
              : getVideoPoster(item.id, blob);
            posterPromise
              .then((poster) => {
                if (!poster || !active) return;
                const posterUrl = URL.createObjectURL(poster);
                created.push(posterUrl);
                setPosters((previous) => ({ ...previous, [item.id]: posterUrl }));
              })
              .catch(() => {});
          }
        }
        return [item.id, url] as const;
      })
    )
      .then((entries) => {
        if (active) {
          setUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== null)));
          setFilesResolved(true);
        } else created.forEach(URL.revokeObjectURL);
      })
      .catch(() => {
        if (active) {
          setUrls({});
          setFilesResolved(true);
        }
      });
    return () => {
      active = false;
      created.forEach(URL.revokeObjectURL);
    };
  }, [items]);

  const item = items[Math.min(slideIndex, Math.max(0, items.length - 1))];
  const url = item ? urls[item.id] || item.url : undefined;
  const isVideo = item ? item.type.startsWith("video/") : content.format === "reels";
  const videoUrls = new Set(items.filter((entry) => entry.type.startsWith("video/")).map((entry) => entry.url).filter(Boolean));
  const usableCover = (src?: string | null) => (src && !brokenCovers.includes(src) && !videoUrls.has(src) ? src : undefined);
  const effectiveCover =
    usableCover(directCoverUrl) ||
    usableCover(coverBlobUrl) ||
    (item ? usableCover(posters[item.id]) || usableCover(item.coverUrl) : undefined) ||
    usableCover(content.coverUrl);

  const scale = content.coverScale ?? item?.coverScale ?? 100;
  const offsetX = content.coverOffsetX ?? item?.coverOffsetX ?? 0;
  const offsetY = content.coverOffsetY ?? item?.coverOffsetY ?? 0;
  const transformStyle: React.CSSProperties | undefined =
    scale !== 100 || offsetX !== 0 || offsetY !== 0
      ? {
          transform: `translate(${offsetX}%, ${offsetY}%) scale(${scale / 100})`,
          transformOrigin: "center center",
        }
      : undefined;

  // Detail mode with video
  if (mode === "detail" && isVideo) {
    if (url) {
      return (
        <div className="media-preview media-preview-detail">
          <InteractiveVideoPlayer
            src={url}
            poster={effectiveCover}
            onPosterError={markBroken}
            title={item?.name || content.title}
            coverStyle={transformStyle}
          />
        </div>
      );
    }
    // Há um vídeo enviado, mas o arquivo ainda está carregando ou não está acessível:
    // nunca substituir pelo vídeo de exemplo.
    if (item) {
      return (
        <div className="media-preview media-preview-detail media-preview-video-pending">
          {effectiveCover && <img src={effectiveCover} alt="" style={transformStyle} />}
          <span className="video-demo-tag" role="status">
            {filesResolved
              ? "Não foi possível abrir este vídeo. Envie o arquivo novamente."
              : "Carregando vídeo…"}
          </span>
        </div>
      );
    }
    // Reels sem nenhum arquivo enviado: vídeo demonstrativo identificado como tal
    return (
      <div className="media-preview media-preview-detail">
        <InteractiveVideoPlayer
          src="/sample-reel.mp4"
          poster={effectiveCover}
          isDemo={true}
          title={content.title}
          coverStyle={transformStyle}
        />
      </div>
    );
  }

  // If item exists with a valid URL (image or non-detail video)
  if (item && url) {
    return (
      <div className={`media-preview media-preview-${mode}`}>
        {item.type.startsWith("video/") ? (
          <>
            {effectiveCover ? (
              <img
                src={effectiveCover}
                alt=""
                style={transformStyle}
                onError={() => markBroken(effectiveCover)}
              />
            ) : (
              <video key={url} src={url.startsWith("blob:") ? url : `${url}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" style={transformStyle} />
            )}
            {mode !== "detail" && (
              <span className="media-video-mark" aria-hidden="true">
                <Play size={18} fill="currentColor" />
              </span>
            )}
          </>
        ) : (
          <img
            src={url}
            alt={content.format === "carrossel" ? `${content.title}, imagem ${slideIndex + 1}` : content.title}
            style={transformStyle}
          />
        )}
      </div>
    );
  }

  // If there is a poster for video even without video url loaded
  if (isVideo && effectiveCover) {
    return (
      <div className={`media-preview media-preview-${mode}`}>
        <img
          src={effectiveCover}
          alt=""
          style={transformStyle}
          onError={() => markBroken(effectiveCover)}
        />
        {mode !== "detail" && (
          <span className="media-video-mark" aria-hidden="true">
            <Play size={18} fill="currentColor" />
          </span>
        )}
      </div>
    );
  }

  // Fallback to artwork
  return (
    <Artwork
      content={content}
      brand={brand}
      title={content.format === "carrossel" && content.slides ? content.slides[slideIndex] : undefined}
      large={mode === "detail"}
    />
  );
}

"use client";

import { ChangeEvent, FormEvent, MutableRefObject, PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Download, FileText, Heart, MessageCircle, MoreHorizontal, Paperclip, Pencil, Play, Plus, Send, Trash2, X } from "lucide-react";
import MediaPreview from "./MediaPreview";
import { Attachment, Content, ContentFormat, ContentStatus, formatActivityDate, formatLabel, statusLabel, todayStamp } from "@/lib/demo";
import { deleteLocalFile, getLocalFile, saveLocalFile } from "@/lib/localFiles";
import { downloadHref, mediaAccept, mediaIsCompatible, validateMediaFiles } from "@/lib/media";

/** Controle que o Portal usa para animar a saída antes de trocar ou fechar o post. */
export type DetailHandle = { leave: (direction: -1 | 1) => Promise<void>; close: () => Promise<void> };

// Molas no estilo Apple: sem quique por padrão; um pouco de quique só quando o gesto traz impulso.
const springCalm = { type: "spring" as const, bounce: 0, visualDuration: 0.34 };
const springThrow = { type: "spring" as const, bounce: 0.18, visualDuration: 0.34 };
// Projeção de impulso (Designing Fluid Interfaces, WWDC 2018).
function project(velocity: number, deceleration = 0.998) {
  return (velocity / 1000) * deceleration / (1 - deceleration);
}
// Resistência progressiva ao passar do limite, em vez de travar seco.
function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

type Props = {
  content: Content;
  clientName: string;
  clientLogo?: string;
  clientSlug?: string;
  role: "cliente" | "equipe";
  position: number;
  total: number;
  onClose: () => void;
  onDelete: () => void;
  onNavigate: (direction: -1 | 1) => void;
  /** Presente quando o post foi aberto pelo modo "Revisar posts". */
  review?: { index: number; total: number };
  /** -1/1: chegou deslizando de um post vizinho; 0: abriu a partir da grade. */
  enterDirection?: -1 | 0 | 1;
  /** Centro do card tocado, para o detalhe nascer dele no desktop. */
  origin?: { x: number; y: number } | null;
  handleRef?: MutableRefObject<DetailHandle | null>;
  onUpdate: (transform: (content: Content) => Content) => void;
  onActivityAdded: (activity: Content["activity"][number]) => void;
  onActivityChanged: (activityId: string, next: Content["activity"][number] | null) => void;
  onAction: (status: ContentStatus, action: string, note?: string, author?: string) => Promise<boolean>;
};

function uid() { return crypto.randomUUID(); }
function fullDate(date: string) {
  const formatted = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}
function getInstagramHandle(name: string): string {
  if (name.toLowerCase().includes("rose-brighenti") || name.toLowerCase().includes("rose brighenti")) return "studiorosebrighenti";
  const clean = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_.]/g, "")
    .slice(0, 30);
  return clean || "usuario";
}
function revision(content: Content, note: string): Content {
  const version = content.version + 1;
  return {
    ...content,
    version,
    status: "producao",
    activity: [{ id: uid(), author: "Equipe Nurea", action: "Nova versão criada", note, at: todayStamp(), version }, ...content.activity],
  };
}

export default function ContentDetail({ content, clientName, clientLogo, clientSlug, role, position, total, onClose, onDelete, onNavigate, onUpdate, onActivityAdded, onActivityChanged, onAction, review, enterDirection = 0, origin = null, handleRef }: Props) {
  const reduceMotion = useReducedMotion();
  // No celular o detalhe é uma folha que sobe de baixo; no desktop, um cartão que nasce do card tocado.
  const [isSheet, setIsSheet] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches);
  const [entry] = useState(() => {
    const h = typeof window !== "undefined" ? window.innerHeight : 800;
    const w = typeof window !== "undefined" ? window.innerWidth : 400;
    if (reduceMotion) return { x: 0, y: 0, scale: 1, opacity: 0, fade: enterDirection ? 1 : 0 };
    if (enterDirection) return { x: enterDirection * (isSheet ? w : 140), y: 0, scale: 1, opacity: isSheet ? 1 : 0, fade: 1 };
    if (isSheet) return { x: 0, y: h, scale: 1, opacity: 1, fade: 0 };
    return { x: 0, y: 0, scale: 0.9, opacity: 0, fade: 0 };
  });
  const sheetX = useMotionValue(entry.x);
  const sheetY = useMotionValue(entry.y);
  const sheetScale = useMotionValue(entry.scale);
  const sheetOpacity = useMotionValue(entry.opacity);
  const scrimFade = useMotionValue(entry.fade);
  const scrimOpacity = useTransform([sheetY, scrimFade], ([y, fade]: number[]) => fade * Math.max(0, 1 - y / (typeof window !== "undefined" ? window.innerHeight : 800)));
  const [sheetOrigin, setSheetOrigin] = useState("50% 50%");
  const closingTokenRef = useRef(0);
  const gestureRef = useRef<{ id: number; zone: "grab" | "body" | "carousel"; startX: number; startY: number; baseX: number; baseY: number; axis: "x" | "y" | null; captured: boolean } | null>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const [celebrate, setCelebrate] = useState(false);
  const captionRef = useRef<HTMLDivElement>(null);
  const attachmentsRef = useRef<HTMLDivElement>(null);
  const [commentOpen, setCommentOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [feedback, setFeedback] = useState("");
  const [editCategory, setEditCategory] = useState(content.category);
  const [editPublishedUrl, setEditPublishedUrl] = useState(content.publishedUrl ?? "");
  const [editShared, setEditShared] = useState(!!content.sharedToStory);
  const [editExistingMedia, setEditExistingMedia] = useState(content.media ?? []);
  const interactionRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustText, setAdjustText] = useState("");
  const [adjustTarget, setAdjustTarget] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(content.title);
  const [editFormat, setEditFormat] = useState<ContentFormat>(content.format);
  const [editDate, setEditDate] = useState(content.date);
  const [editCaption, setEditCaption] = useState([content.caption, content.cta].filter(Boolean).join("\n\n"));
  const [editMediaFiles, setEditMediaFiles] = useState<File[]>([]);
  const [editMediaError, setEditMediaError] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [publishUrl, setPublishUrl] = useState("");
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});
  const [selectedAttachmentId, setSelectedAttachmentId] = useState<string | null>(null);
  const [fileError, setFileError] = useState("");
  const [coverSaving, setCoverSaving] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [coverEditorOpen, setCoverEditorOpen] = useState(false);
  const [framePickerOpen, setFramePickerOpen] = useState(false);
  const [frameTime, setFrameTime] = useState(0);
  const [frameDuration, setFrameDuration] = useState(0);
  const [frameReady, setFrameReady] = useState(false);
  const [frameError, setFrameError] = useState("");
  const frameVideoRef = useRef<HTMLVideoElement>(null);
  const [coverDraft, setCoverDraft] = useState({ scale: 100, x: 0, y: 0 });
  const coverDragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);

  // Comentários e edição de histórico
  const [commentAuthor, setCommentAuthor] = useState("Equipe Nurea");

  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editActivityAuthor, setEditActivityAuthor] = useState("");
  const [editActivityAction, setEditActivityAction] = useState("");
  const [editActivityNote, setEditActivityNote] = useState("");

  async function handleSaveActivityEdit(activityId: string) {
    if (!editActivityAuthor.trim() || !editActivityAction.trim()) return;
    const original = content.activity.find((item) => item.id === activityId);
    if (!original) return;
    const next = { ...original, author: editActivityAuthor.trim(), action: editActivityAction.trim(), note: editActivityNote.trim() || undefined };
    try {
      const response = await fetch("/api/activities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: activityId, author: next.author, action: next.action, note: next.note ?? null }),
      });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "A alteração não foi salva.");
      onActivityChanged(activityId, next);
      setEditingActivityId(null);
      setFeedback("Registro atualizado.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Não foi possível salvar a alteração.");
    }
  }

  async function handleDeleteActivity(activityId: string) {
    const original = content.activity.find((item) => item.id === activityId);
    if (!original || !window.confirm(`Apagar “${original.action}” do histórico? O registro será removido definitivamente.`)) return;
    try {
      const response = await fetch(`/api/activities?id=${encodeURIComponent(activityId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Não foi possível apagar o registro.");
      onActivityChanged(activityId, null);
      setFeedback("Registro apagado do histórico.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Não foi possível apagar o registro.");
    }
  }

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    if (adjustOpen || commentOpen) {
      interactionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      interactionRef.current?.querySelector("textarea")?.focus({ preventScroll: true });
    }
  }, [adjustOpen, commentOpen]);
  useEffect(() => { if (editOpen) { dialogRef.current?.querySelector(".content-edit")?.scrollIntoView({ behavior: "smooth", block: "start" }); dialogRef.current?.querySelector<HTMLInputElement>(".content-edit input")?.focus({ preventScroll: true }); } }, [editOpen]);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { requestCloseRef.current(); return; }
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.altKey && !event.metaKey && !event.ctrlKey) {
        const active = document.activeElement as HTMLElement | null;
        if (active?.closest("input, textarea, select, [contenteditable='true']") || dialogRef.current?.querySelector(".cover-modal-backdrop")) return;
        event.preventDefault();
        goToRef.current(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (event.key === "Tab") {
        const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea, [tabindex="0"]') ?? []).filter(el => el.getClientRects().length && !el.classList.contains("sr-only"));
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKey); };
  }, []);
  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    Promise.all((content.attachments ?? []).map(async (item) => {
      if (item.url) {
        return [item.id, item.url] as const;
      }
      const blob = await getLocalFile(item.id);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return [item.id, url] as const;
    })).then((entries) => {
      if (active) setAttachmentUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== null)));
      else urls.forEach(URL.revokeObjectURL);
    }).catch(() => { if (active) setFileError("Não foi possível abrir os anexos locais."); });
    return () => { active = false; urls.forEach(URL.revokeObjectURL); };
  }, [content.attachments]);

  function startEdit() {
    setEditTitle(content.title);
    setEditCategory(content.category);
    setEditPublishedUrl(content.publishedUrl ?? "");
    setEditShared(!!content.sharedToStory);
    setEditExistingMedia(content.media ?? []);
    setEditFormat(content.format);
    setEditDate(content.date);
    setEditCaption([content.caption, content.cta].filter(Boolean).join("\n\n"));
    setEditMediaFiles([]);
    setEditMediaError("");
    setEditOpen(true);
  }
  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editTitle.trim() || !editDate || editSaving) return;
    const validation = validateMediaFiles(editMediaFiles, editFormat);
    if (validation) { setEditMediaError(validation); return; }
    if (!editMediaFiles.length && !mediaIsCompatible(editExistingMedia, editFormat)) {
      setEditMediaError("O arquivo atual não combina com o novo formato. Selecione uma nova mídia.");
      return;
    }
    const combined = [content.caption, content.cta].filter(Boolean).join("\n\n");
    const materialChanged = content.title !== editTitle.trim() || content.date !== editDate || content.format !== editFormat || combined !== editCaption.trim() || editMediaFiles.length > 0 || JSON.stringify(editExistingMedia) !== JSON.stringify(content.media ?? []) || editCategory.trim() !== content.category;
    const changed = materialChanged || editPublishedUrl.trim() !== (content.publishedUrl ?? "") || editShared !== !!content.sharedToStory;
    if (!changed) { setEditOpen(false); return; }
    setEditSaving(true);
    setEditMediaError("");
    const savedItems: Attachment[] = [];
    try {
      for (const file of editMediaFiles) {
        let fileUrl: string | undefined;
        try {
          const { uploadFileToStorage } = await import("@/lib/cloudStorage");
          fileUrl = await uploadFileToStorage(file, `posts/${content.id}-${Date.now()}-${file.name}`);
        } catch (error) {
          if (process.env.NODE_ENV === "production") throw error;
        }
        const id = uid();
        if (!fileUrl) {
          await saveLocalFile(id, file);
        }
        // Vídeo sem capa: usa o primeiro frame como capa automática (pode ser trocada depois).
        const autoCoverUrl = fileUrl ? await (await import("@/lib/cloudStorage")).uploadAutoCover(file, content.id) : undefined;
        savedItems.push({ id, name: file.name, type: file.type, size: file.size, addedAt: todayStamp(), url: fileUrl, ...(autoCoverUrl ? { coverUrl: autoCoverUrl } : {}) });
      }
    } catch (error) {
      setEditMediaError(`Não foi possível salvar a mídia.${error instanceof Error && error.message ? ` Motivo: ${error.message}` : ""}`);
      setEditSaving(false);
      return;
    }
    onUpdate((current) => {
      const media = editMediaFiles.length ? savedItems : editExistingMedia;
      // Mídias retiradas ou trocadas também saem dos anexos; senão voltariam ao recarregar.
      const keptIds = new Set(media.map((item) => item.id));
      const removedIds = new Set((current.media ?? []).filter((item) => !keptIds.has(item.id)).map((item) => item.id));
      const remainingAttachments = (current.attachments ?? []).filter((item) => !removedIds.has(item.id));
      const attachmentIds = new Set(remainingAttachments.map((item) => item.id));
      const attachments = [...remainingAttachments, ...media.filter((item) => !attachmentIds.has(item.id))];
      return {
        ...(materialChanged ? revision(current, "Conteúdo alterado. Nova aprovação necessária.") : { ...current, activity: [{ id: uid(), author: "Equipe Nurea", action: "Dados de publicação atualizados", at: todayStamp(), version: current.version }, ...current.activity] }),
        category: editCategory.trim(), publishedUrl: editPublishedUrl.trim() || undefined, sharedToStory: editShared,
        title: editTitle.trim(), date: editDate, format: editFormat, caption: editCaption.trim(), cta: "", media, attachments,
        slides: editFormat === "carrossel" ? (media?.length ? undefined : current.slides ?? [editTitle.trim()]) : undefined,
      };
    });
    setSlideIndex(0);
    setEditSaving(false);
    setEditOpen(false);
  }
  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    setFileError("");
    for (const file of files) {
      if (file.size > 100 * 1024 * 1024) { setFileError("Cada arquivo deve ter no máximo 100 MB."); continue; }
      let fileUrl: string | undefined;
      try {
        const { uploadFileToStorage } = await import("@/lib/cloudStorage");
        fileUrl = await uploadFileToStorage(file, `attachments/${content.id}-${Date.now()}-${file.name}`);
      } catch (error) {
        if (process.env.NODE_ENV === "production") {
          setFileError(error instanceof Error ? error.message : "Não foi possível enviar o anexo.");
          continue;
        }
      }
      const autoCoverUrl = fileUrl ? await (await import("@/lib/cloudStorage")).uploadAutoCover(file, content.id) : undefined;
      const id = uid();
      try {
        if (!fileUrl) {
          await saveLocalFile(id, file);
        }
        onUpdate((current) => ({
          ...revision(current, `Anexo adicionado: ${file.name}`),
          attachments: [...(current.attachments ?? []), { id, name: file.name, type: file.type, size: file.size, addedAt: todayStamp(), url: fileUrl, ...(autoCoverUrl ? { coverUrl: autoCoverUrl } : {}) }],
        }));
      } catch { setFileError("Não foi possível salvar o arquivo."); }
    }
  }
  async function removeAttachment(id: string) {
    const item = content.attachments?.find((attachment) => attachment.id === id);
    if (!item || !window.confirm(`Remover ${item.name}?`)) return;
    if (selectedAttachmentId === id) setSelectedAttachmentId(null);
    onUpdate((current) => ({
      ...revision(current, `Anexo removido: ${item.name}`),
      attachments: (current.attachments ?? []).filter((attachment) => attachment.id !== id),
      media: (current.media ?? []).filter((attachment) => attachment.id !== id),
    }));
    try { await deleteLocalFile(id); if (item.type.startsWith("video/")) await deleteLocalFile(`poster:${id}`); if (item.coverFileId) await deleteLocalFile(item.coverFileId); } catch { setFileError("O anexo saiu da publicação, mas não foi removido do armazenamento local."); }
  }
  async function uploadVideoCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await saveCoverFile(file);
  }
  async function saveCoverFile(file: File) {
    const video = (selectedAttachmentId ? content.attachments?.find(item => item.id === selectedAttachmentId && item.type.startsWith("video/")) : null)
      || content.attachments?.find(item => item.type.startsWith("video/"))
      || content.media?.find(item => item.type.startsWith("video/"));
    if (!file || !video || coverSaving) return;
    if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
      setFileError("Escolha uma imagem de até 20 MB para a capa.");
      return;
    }
    setCoverSaving(true);
    setFileError("");
    let coverUrl: string | undefined;
    try {
      const { uploadFileToStorage } = await import("@/lib/cloudStorage");
      coverUrl = await uploadFileToStorage(file, `covers/${content.id}-${Date.now()}-${file.name}`);
    } catch (error) {
      if (process.env.NODE_ENV === "production") {
        setFileError(error instanceof Error ? error.message : "Não foi possível enviar a capa.");
        setCoverSaving(false);
        return;
      }
    }
    const id = uid();
    try {
      if (!coverUrl) {
        await saveLocalFile(id, file);
      }
      const coverAttachment: Attachment = {
        id,
        name: `Capa · ${file.name}`,
        type: file.type,
        size: file.size,
        addedAt: todayStamp(),
        url: coverUrl,
      };
      onUpdate((current) => {
        const existingAttachments = current.attachments ?? [];
        const filteredAttachments = existingAttachments.filter(
          (item) => item.id !== video.coverFileId && !item.name.startsWith("Capa · ")
        );
        const nextAttachments = [...filteredAttachments, coverAttachment].map((item) =>
          item.id === video.id
            ? { ...item, coverFileId: id, coverUrl: coverUrl ?? item.coverUrl, coverScale: 100, coverOffsetX: 0, coverOffsetY: 0 }
            : item
        );
        const nextMedia = (current.media ?? []).map((item) =>
          item.id === video.id
            ? { ...item, coverFileId: id, coverUrl: coverUrl ?? item.coverUrl, coverScale: 100, coverOffsetX: 0, coverOffsetY: 0 }
            : item
        );
        return {
          ...revision(current, `Capa do vídeo enviada como anexo: ${file.name}`),
          coverUrl: coverUrl,
          coverFileId: id,
          coverScale: 100,
          coverOffsetX: 0,
          coverOffsetY: 0,
          attachments: nextAttachments,
          media: nextMedia,
        };
      });
      if (video.coverFileId) await deleteLocalFile(video.coverFileId).catch(() => {});
      setCoverDraft({ scale: 100, x: 0, y: 0 });
      setCoverEditorOpen(true);
    } catch {
      await deleteLocalFile(id).catch(() => {});
      setFileError("Não foi possível salvar a capa.");
    } finally { setCoverSaving(false); }
  }
  async function requestAdjustment(event: FormEvent) {
    event.preventDefault();
    if (!adjustText.trim()) return;
    const saved = await onAction("ajuste", adjustTarget ? `Ajuste solicitado · ${adjustTarget}` : "Ajuste solicitado", adjustText.trim());
    if (!saved) {
      // Mantém o texto para a pessoa tentar de novo.
      setFeedback("Não foi possível enviar o pedido de ajuste. Tente novamente.");
      return;
    }
    setFeedback(review && review.index < review.total - 1 ? "Pedido enviado! Abrindo o próximo post…" : "Pedido enviado. Você pode enviar outros ajustes quando quiser.");
    setAdjustOpen(false);
    setAdjustText("");
    setAdjustTarget("");
  }
  const caption = [content.caption, content.cta].filter(Boolean).join("\n\n");
  const selectedAttachment = content.attachments?.find((item) => item.id === selectedAttachmentId) ?? null;

  const coverVideo = (selectedAttachment?.type.startsWith("video/") ? selectedAttachment : null)
    || content.attachments?.find(item => item.type.startsWith("video/"))
    || content.media?.find(item => item.type.startsWith("video/"));

  const currentCoverAttachment = (coverVideo?.coverFileId ? content.attachments?.find(a => a.id === coverVideo.coverFileId) : null)
    || (content.attachments?.find(a => a.name.startsWith("Capa · ")))
    || null;

  const coverDisplayUrl = (currentCoverAttachment?.id ? attachmentUrls[currentCoverAttachment.id] : undefined)
    || currentCoverAttachment?.url
    || coverVideo?.coverUrl
    || content.coverUrl;

  function setAttachmentAsCover(attachment: Attachment) {
    if (!coverVideo) return;
    // Só grava endereço permanente; arquivos locais ficam referenciados por coverFileId.
    const url = attachment.url && !attachment.url.startsWith("blob:") ? attachment.url : undefined;
    onUpdate((current) => {
      const nextAttachments = (current.attachments ?? []).map((item) =>
        item.id === coverVideo.id ? { ...item, coverFileId: attachment.id, coverUrl: url ?? item.coverUrl } : item
      );
      const nextMedia = (current.media ?? []).map((item) =>
        item.id === coverVideo.id ? { ...item, coverFileId: attachment.id, coverUrl: url ?? item.coverUrl } : item
      );
      return {
        ...revision(current, `Capa do vídeo definida: ${attachment.name}`),
        coverUrl: url,
        coverFileId: attachment.id,
        attachments: nextAttachments,
        media: nextMedia,
      };
    });
    setFeedback(`"${attachment.name}" definida como capa do vídeo.`);
    setTimeout(() => setFeedback(""), 3000);
  }

  function openCoverEditor() {
    if (!coverDisplayUrl) {
      coverInputRef.current?.click();
      return;
    }
    const currentScale = coverVideo?.coverScale ?? content.coverScale ?? 100;
    const currentX = coverVideo?.coverOffsetX ?? content.coverOffsetX ?? 0;
    const currentY = coverVideo?.coverOffsetY ?? content.coverOffsetY ?? 0;
    setCoverDraft({
      scale: currentScale,
      x: currentX,
      y: currentY,
    });
    setCoverEditorOpen(true);
  }

  const coverVideoUrl = coverVideo ? (attachmentUrls[coverVideo.id] || coverVideo.url) : undefined;
  // Pede o vídeo com CORS (e sem reaproveitar a cópia em cache sem CORS) para poder copiar o frame.
  const frameVideoSrc = coverVideoUrl && /^https?:\/\//.test(coverVideoUrl)
    ? `${coverVideoUrl}${coverVideoUrl.includes("?") ? "&" : "?"}frame=1`
    : coverVideoUrl;

  function openFramePicker() {
    if (!coverVideoUrl) return;
    setFrameTime(0);
    setFrameDuration(0);
    setFrameReady(false);
    setFrameError("");
    setFramePickerOpen(true);
  }

  function seekFrame(time: number) {
    const video = frameVideoRef.current;
    if (!video) return;
    const max = Number.isFinite(video.duration) ? video.duration : frameDuration;
    const next = Math.max(0, Math.min(max || 0, time));
    video.currentTime = next;
    setFrameTime(next);
  }

  async function captureCurrentFrame() {
    const video = frameVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setFrameError("O vídeo ainda não carregou. Aguarde um instante e tente novamente.");
      return;
    }
    const ratio = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * ratio);
    canvas.height = Math.round(video.videoHeight * ratio);
    const context = canvas.getContext("2d");
    if (!context) { setFrameError("Seu navegador não permitiu capturar o frame."); return; }
    try {
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("vazio");
      const seconds = video.currentTime.toFixed(1).replace(".", ",");
      const file = new File([blob], `frame-${seconds}s.jpg`, { type: "image/jpeg" });
      setFramePickerOpen(false);
      await saveCoverFile(file);
    } catch {
      setFrameError("Não foi possível capturar este frame. Tente outro ponto do vídeo ou envie uma imagem de capa.");
    }
  }

  function formatSeconds(value: number) {
    const total = Math.max(0, value);
    const minutes = Math.floor(total / 60);
    const seconds = (total % 60).toFixed(1).padStart(4, "0");
    return `${minutes}:${seconds.replace(".", ",")}`;
  }

  // Vídeo aparece no formato vertical do Reels (9:16), sem cortar.
  const showsVideo = selectedAttachment
    ? selectedAttachment.type.startsWith("video/")
    : content.format === "reels" || Boolean(content.media?.[0]?.type.startsWith("video/"));

  // Pedidos de ajuste ficam numa seção própria, em destaque; o restante segue no histórico.
  const isAdjustment = (activity: Content["activity"][number]) => activity.action.startsWith("Ajuste solicitado");
  const adjustments = content.activity.filter(isAdjustment);
  const historyItems = content.activity.filter((activity) => !isAdjustment(activity));

  const instagramHandle = getInstagramHandle(clientSlug || clientName);
  const totalSlides = content.media?.length ?? content.slides?.length ?? 1;

  // ——— Movimento e gestos ———
  const requestCloseRef = useRef<() => void>(() => {});
  const goToRef = useRef<(direction: -1 | 1) => void>(() => {});
  const navigatingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const sync = () => setIsSheet(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Entrada: a folha sobe, o cartão nasce do card tocado, ou o post vizinho desliza para o lugar.
  useEffect(() => {
    const section = dialogRef.current;
    if (!isSheet && origin && section && !enterDirection) {
      setSheetOrigin(`${origin.x - section.offsetLeft}px ${origin.y - section.offsetTop}px`);
    }
    if (reduceMotion) {
      animate(sheetOpacity, 1, { duration: 0.18 });
      animate(scrimFade, 1, { duration: 0.18 });
      return;
    }
    animate(scrimFade, 1, { duration: 0.25, ease: "easeOut" });
    animate(sheetX, 0, springCalm);
    animate(sheetY, 0, springCalm);
    animate(sheetScale, 1, springCalm);
    animate(sheetOpacity, 1, { duration: 0.2, ease: "easeOut" });
    // Só na montagem: os valores iniciais já vieram de `entry`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A barra de ações flutua sobre o conteúdo; o corpo reserva o espaço dela.
  useEffect(() => {
    const bar = actionBarRef.current;
    const section = dialogRef.current;
    if (!bar || !section) return;
    const observer = new ResizeObserver(() => section.style.setProperty("--detail-bar-h", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  async function requestClose(velocity = 0) {
    const token = ++closingTokenRef.current;
    if (reduceMotion) {
      await Promise.all([animate(sheetOpacity, 0, { duration: 0.15 }), animate(scrimFade, 0, { duration: 0.15 })]);
    } else if (isSheet) {
      // Sai pelo mesmo caminho por onde entrou: para baixo, herdando a velocidade do dedo.
      await Promise.all([animate(sheetY, window.innerHeight, { type: "spring", bounce: 0, visualDuration: 0.3, velocity }), animate(sheetX, 0, springCalm)]);
    } else {
      await Promise.all([
        animate(sheetScale, 0.92, { type: "spring", bounce: 0, visualDuration: 0.22 }),
        animate(sheetOpacity, 0, { duration: 0.18 }),
        animate(scrimFade, 0, { duration: 0.2 }),
      ]);
    }
    if (token === closingTokenRef.current && mountedRef.current) onClose();
  }

  function hasNeighbor(direction: -1 | 1) {
    return direction < 0 ? position > 0 : position < total - 1;
  }

  async function leave(direction: -1 | 1, velocity = 0) {
    closingTokenRef.current++;
    if (reduceMotion) {
      await animate(sheetOpacity, 0, { duration: 0.12 });
      return;
    }
    const distance = isSheet ? window.innerWidth : 140;
    await Promise.all([
      animate(sheetX, -direction * distance, { type: "spring", bounce: 0, visualDuration: 0.26, velocity }),
      ...(isSheet ? [] : [animate(sheetOpacity, 0, { duration: 0.16 })]),
    ]);
  }

  async function goTo(direction: -1 | 1, velocity = 0) {
    if (!hasNeighbor(direction) || navigatingRef.current) return;
    navigatingRef.current = true;
    await leave(direction, velocity);
    onNavigate(direction);
    // Se nada substituiu este post, volta ao lugar em vez de ficar fora da tela.
    window.setTimeout(() => {
      if (!mountedRef.current) return;
      navigatingRef.current = false;
      animate(sheetX, 0, springCalm);
      animate(sheetOpacity, 1, { duration: 0.15 });
    }, 500);
  }

  useEffect(() => {
    requestCloseRef.current = () => { void requestClose(); };
    goToRef.current = (direction) => { void goTo(direction); };
    if (handleRef) handleRef.current = { leave: (direction) => leave(direction), close: () => requestClose() };
  });
  useEffect(() => () => { if (handleRef) handleRef.current = null; }, [handleRef]);

  function startGesture(event: ReactPointerEvent<HTMLElement>, zone: "grab" | "body") {
    if (event.button > 0 || gestureRef.current) return;
    if (!isSheet && (event.pointerType === "mouse" || zone === "grab")) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable='true'], .cover-modal-backdrop")) return;
    const onCarousel = zone === "body" && !!target.closest(".insta-media-frame") && !selectedAttachment && content.format === "carrossel" && totalSlides > 1;
    gestureRef.current = { id: event.pointerId, zone: onCarousel ? "carousel" : zone, startX: event.clientX, startY: event.clientY, baseX: sheetX.get(), baseY: sheetY.get(), axis: null, captured: false };
  }

  function moveGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    if (!gesture.axis) {
      const dx = event.clientX - gesture.startX;
      const dy = event.clientY - gesture.startY;
      if (Math.hypot(dx, dy) < 10) return;
      if (gesture.zone === "grab") gesture.axis = "y";
      else if (Math.abs(dx) > Math.abs(dy) * 1.2) gesture.axis = "x";
      else { gestureRef.current = null; return; } // gesto vertical no corpo: é rolagem
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.captured = true;
      // Pega a folha onde ela está agora (mesmo no meio de uma animação), sem salto.
      closingTokenRef.current++;
      sheetX.stop();
      sheetY.stop();
      gesture.baseX = sheetX.get();
      gesture.baseY = sheetY.get();
      gesture.startX = event.clientX;
      gesture.startY = event.clientY;
    }
    if (gesture.zone === "carousel") return;
    if (gesture.axis === "y") {
      const next = gesture.baseY + (event.clientY - gesture.startY);
      sheetY.set(next < 0 ? rubberband(next, window.innerHeight) : next);
    } else {
      const raw = gesture.baseX + (event.clientX - gesture.startX);
      sheetX.set(hasNeighbor(raw < 0 ? 1 : -1) ? raw : rubberband(raw, window.innerWidth));
    }
  }

  function endGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    gestureRef.current = null;
    if (!gesture.axis) return;
    if (gesture.zone === "carousel") {
      const dx = event.clientX - gesture.startX;
      if (Math.abs(dx) > 24) setSlideIndex((index) => Math.max(0, Math.min(totalSlides - 1, index + (dx < 0 ? 1 : -1))));
      return;
    }
    if (gesture.axis === "y") {
      const velocity = sheetY.getVelocity();
      if (sheetY.get() > 0 && sheetY.get() + project(velocity) > window.innerHeight * 0.3) void requestClose(velocity);
      else animate(sheetY, 0, { ...(Math.abs(velocity) > 300 ? springThrow : springCalm), velocity });
      return;
    }
    const velocity = sheetX.getVelocity();
    const projected = sheetX.get() + project(velocity);
    const width = window.innerWidth;
    const direction = projected < -width * 0.3 ? 1 : projected > width * 0.3 ? -1 : 0;
    if (direction && hasNeighbor(direction)) void goTo(direction, velocity);
    else animate(sheetX, 0, { ...(Math.abs(velocity) > 300 ? springThrow : springCalm), velocity });
  }

  function cancelGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.axis === "y") animate(sheetY, 0, springCalm);
    if (gesture.axis === "x") animate(sheetX, 0, springCalm);
  }

  return <div className={`modal-backdrop detail-backdrop ${isSheet ? "is-sheet" : ""}`} onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
    <motion.div className="detail-scrim" style={{ opacity: scrimOpacity }} onMouseDown={() => requestClose()} aria-hidden="true" />
    <motion.section ref={dialogRef} className={`content-detail ${isSheet ? "is-sheet" : ""}`} role="dialog" aria-modal="true" aria-label={`Publicação: ${content.title}`} style={{ x: sheetX, y: sheetY, scale: sheetScale, opacity: sheetOpacity, transformOrigin: sheetOrigin }}>
      <div className="content-detail-top" onPointerDown={(event) => startGesture(event, "grab")} onPointerMove={moveGesture} onPointerUp={endGesture} onPointerCancel={cancelGesture}>
        {isSheet && <span className="sheet-handle" aria-hidden="true" />}
        <span className="section-kicker">{review ? <>REVISÃO · {review.index + 1} DE {review.total}<i className="detail-top-sub"> · {content.format === "story" ? `STORY ${position + 1}` : `POST ${content.postNumber}`}</i></> : <>{content.format === "story" ? `STORY ${position + 1}` : `POST ${content.postNumber}`} · {formatLabel[content.format].toUpperCase()}</>}</span>
        <div className="detail-top-actions">
          <button type="button" className="icon-button detail-top-nav" onClick={() => { goTo(-1); }} disabled={position <= 0} aria-label="Post anterior"><ArrowLeft size={19} /></button>
          <button type="button" className="icon-button detail-top-nav" onClick={() => { goTo(1); }} disabled={position >= total - 1} aria-label="Próximo post"><ArrowRight size={19} /></button>
          <button ref={closeRef} className="icon-button" onClick={() => requestClose()} aria-label="Fechar publicação"><X size={21} /></button>
        </div>
      </div>
      <div className="content-detail-body" ref={bodyRef} onPointerDown={(event) => startGesture(event, "body")} onPointerMove={moveGesture} onPointerUp={endGesture} onPointerCancel={cancelGesture}>
        <div className="content-detail-date">
          <span className="date-icon"><CalendarDays size={21} /></span>
          <div><span>DATA DA POSTAGEM</span><strong>{fullDate(content.date)}</strong></div>
          {role === "equipe" && <button className="detail-inline-edit" onClick={() => { startEdit(); }}>Editar data</button>}
        </div>
        <div className="detail-quick-links"><button onClick={() => captionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Ver legenda</button><button onClick={() => attachmentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Anexos ({content.attachments?.length ?? 0})</button>{selectedAttachment && <button onClick={() => setSelectedAttachmentId(null)}>Voltar à publicação</button>}</div>
        <div className="content-detail-preview-col">
          <div className="insta-post-card">
            {/* Header */}
            <div className="insta-header">
              <div className="insta-header-user">
                <div className="insta-avatar">
                  {clientLogo ? (
                    <img src={clientLogo} alt={clientName} />
                  ) : (
                    <span>{clientName.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
                  )}
                </div>
                <div className="insta-user-meta">
                  <span className="insta-username">{instagramHandle}</span>
                  <span className="insta-location">Prévia do conteúdo · {clientName}</span>
                </div>
              </div>
              <div className="insta-header-actions">
                <MoreHorizontal size={18} aria-hidden="true" />
              </div>
            </div>

            {/* Media Frame */}
            <div className={`insta-media-frame ${content.format === "story" ? "is-story" : showsVideo ? "is-reels" : ""}`}>
              <MediaPreview
                content={content}
                brand={clientName}
                mode="detail"
                slideIndex={slideIndex}
                attachment={selectedAttachment}
              />
              {!selectedAttachment && content.format === "carrossel" && totalSlides > 1 && (
                <>
                  <div className="insta-carousel-badge">
                    {slideIndex + 1}/{totalSlides}
                  </div>
                  {slideIndex > 0 && (
                    <button
                      type="button"
                      className="insta-carousel-arrow insta-carousel-prev"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlideIndex((prev) => Math.max(0, prev - 1));
                      }}
                      aria-label="Página anterior"
                    >
                      <ChevronLeft size={18} />
                    </button>
                  )}
                  {slideIndex < totalSlides - 1 && (
                    <button
                      type="button"
                      className="insta-carousel-arrow insta-carousel-next"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
                      }}
                      aria-label="Próxima página"
                    >
                      <ChevronRight size={18} />
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Action Bar */}
            <div className="insta-action-bar">
              <div className="insta-actions-left">
                <Heart size={24} color="#262626" aria-hidden="true" />
                <MessageCircle size={24} color="#262626" aria-hidden="true" />
                <Send size={24} color="#262626" aria-hidden="true" />
              </div>

              {!selectedAttachment && content.format === "carrossel" && totalSlides > 1 && (
                <div className="insta-carousel-dots">
                  {Array.from({ length: totalSlides }).map((_, idx) => (
                    <span key={idx} className={`insta-dot ${idx === slideIndex ? "is-active" : ""}`} />
                  ))}
                </div>
              )}

              <div className="insta-actions-right">
                <Bookmark size={24} color="#262626" aria-hidden="true" />
              </div>
            </div>

            {/* Caption */}
            <div className="insta-caption-row">
              <p className="insta-caption-content">
                <strong className="insta-caption-author">{instagramHandle}</strong>{" "}
                <span>{content.title}</span>
              </p>
              {role === "equipe" && content.caption && (
                <p className="insta-caption-snippet">
                  {content.caption.length > 140 ? `${content.caption.slice(0, 140)}...` : content.caption}
                </p>
              )}
              <span className="insta-time-stamp">Simulação de visualização</span>
            </div>
          </div>
        </div>
        <div className="content-detail-columns">
          <div className="content-detail-main">
            <div className="content-detail-title"><div>{role === "equipe" && <span className="section-kicker">{content.category.toUpperCase()} · VERSÃO {content.version}</span>}<h2>{content.title}</h2></div><span className={`status-badge status-${content.status}`}><span className="status-dot" />{statusLabel[content.status]}</span></div>
            {editOpen && role === "equipe" ? <form className="edit-form content-edit" onSubmit={saveEdit}>
              <label>Título<input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} required /></label>
              <label>Categoria<input value={editCategory} onChange={event => setEditCategory(event.target.value)} /></label>
              <label>Tipo de conteúdo<select value={editFormat} onChange={(event) => { setEditFormat(event.target.value as ContentFormat); setEditMediaFiles([]); setEditMediaError(""); }}><option value="arte">Arte</option><option value="estatico">Estático</option><option value="carrossel">Carrossel</option><option value="reels">Reels / vídeo</option><option value="story">Story original</option></select></label>
              <label>Data da postagem<input type="date" value={editDate} onChange={(event) => setEditDate(event.target.value)} required /></label>
              <label>Legenda completa<textarea value={editCaption} onChange={(event) => setEditCaption(event.target.value)} rows={8} /></label>
              <label>Link da publicação<input type="url" value={editPublishedUrl} onChange={event => setEditPublishedUrl(event.target.value)} placeholder="https://www.instagram.com/p/..." /></label>
              {content.format !== "story" && <label className="inline-checkbox"><input type="checkbox" checked={editShared} onChange={event => setEditShared(event.target.checked)} /> Compartilhado no Story</label>}
              {editExistingMedia.length > 0 && <div className="media-edit-list"><strong>Mídia atual</strong>{editExistingMedia.map((item, index) => <div key={item.id}><span>{index + 1}. {item.name}</span><button type="button" className="text-button" disabled={index === 0} onClick={() => setEditExistingMedia(items => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })} aria-label={`Mover ${item.name} para antes`}>↑</button><button type="button" className="text-button" onClick={() => setEditExistingMedia(items => items.filter(file => file.id !== item.id))} aria-label={`Remover mídia ${item.name}`}>Remover</button></div>)}</div>}
              <label htmlFor="edit-media">{content.media?.length ? "Substituir mídia da publicação" : "Mídia da publicação"}</label>
              <input id="edit-media" className="media-file-input" type="file" accept={mediaAccept(editFormat)} multiple={editFormat === "carrossel"} onChange={(event) => { setEditMediaFiles(Array.from(event.target.files ?? [])); setEditMediaError(""); }} />
              <p>{editFormat === "carrossel" ? "Até 10 imagens, na ordem selecionada." : editFormat === "reels" ? "Um vídeo de até 100 MB." : editFormat === "story" ? "Uma imagem ou vídeo." : "Uma imagem de até 20 MB."} {content.media?.length ? "Se não selecionar outro arquivo, a mídia atual será mantida quando compatível." : "Sem arquivo, permanece a capa ilustrativa."}</p>
              {editMediaFiles.length > 0 && <div className="selected-media"><strong>Nova mídia</strong>{editMediaFiles.map((file, index) => <span key={index}>{index + 1}. {file.name}</span>)}</div>}
              {editMediaError && <p className="file-error" role="alert">{editMediaError}</p>}
              <p>Alterar conteúdo, data ou arquivos cria uma nova versão em preparação, mesmo em posts publicados. Link e marca de compartilhamento são dados de acompanhamento.</p>
              <div><button type="button" className="text-button" onClick={() => setEditOpen(false)}>Cancelar</button><button type="submit" className="primary-button" disabled={editSaving}>{editSaving ? "Salvando..." : "Salvar alterações"}</button></div>
            </form> : <>
              <div ref={captionRef} className="detail-section"><div className="detail-section-head"><FileText size={19} /><h3>Legenda</h3>{role === "equipe" && <button className="detail-inline-edit" onClick={startEdit}>Editar</button>}</div><div className="caption-block">{caption || "Legenda ainda não adicionada."}</div></div>
              <div ref={attachmentsRef} className="detail-section"><div className="detail-section-head"><Paperclip size={19} /><h3>Anexos</h3>{role === "equipe" && <><input ref={uploadRef} className="sr-only" type="file" multiple accept="image/*,video/*,.pdf,.doc,.docx" onChange={uploadFiles} aria-label="Selecionar anexos" /><button className="detail-inline-edit" onClick={() => uploadRef.current?.click()}><Plus size={15} /> Adicionar</button></>}</div>
                {(content.attachments ?? []).length ? <div className="attachment-list">{content.attachments!.map((item) => {
                  const isImage = item.type.startsWith("image/");
                  const isVideo = item.type.startsWith("video/");
                  const isCurrentCover = Boolean(
                    coverVideo && (
                      coverVideo.coverFileId === item.id ||
                      (currentCoverAttachment && currentCoverAttachment.id === item.id) ||
                      (coverVideo.coverUrl && (coverVideo.coverUrl === item.url || (attachmentUrls[item.id] && coverVideo.coverUrl === attachmentUrls[item.id])))
                    )
                  );
                  return (
                    <div className="attachment-row" key={item.id}>
                      {isImage || isVideo ? (
                        <button
                          type="button"
                          className={`attachment-preview-button ${selectedAttachmentId === item.id ? "is-selected" : ""}`}
                          onClick={() => {
                            setSelectedAttachmentId(item.id);
                            bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          aria-label={`Pré-visualizar ${item.name}`}
                          aria-pressed={selectedAttachmentId === item.id}
                        >
                          {isImage && (attachmentUrls[item.id] || item.url) ? (
                            <img src={attachmentUrls[item.id] || item.url} alt="" />
                          ) : (
                            <span className="attachment-icon">
                              {isVideo ? <Play size={20} fill="currentColor" /> : <Paperclip size={20} />}
                            </span>
                          )}
                          <span className="attachment-copy">
                            <strong>{item.name}</strong>
                            <small>
                              {(item.size / 1024 / 1024).toFixed(1)} MB · {isVideo ? "Vídeo · toque para assistir" : "Imagem · toque para ampliar"}
                            </small>
                          </span>
                        </button>
                      ) : (
                        (attachmentUrls[item.id] || item.url) ? (
                          <a
                            className="attachment-preview-button"
                            href={attachmentUrls[item.id] || item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Abrir ${item.name} em nova aba`}
                          >
                            <span className="attachment-icon"><Paperclip size={20} /></span>
                            <span className="attachment-copy">
                              <strong>{item.name}</strong>
                              <small>{(item.size / 1024 / 1024).toFixed(1)} MB · {item.type === "application/pdf" ? "PDF · toque para abrir" : "Arquivo · toque para abrir"}</small>
                            </span>
                          </a>
                        ) : (
                          <>
                            <span className="attachment-icon"><Paperclip size={20} /></span>
                            <div>
                              <strong>{item.name}</strong>
                              <small>{(item.size / 1024 / 1024).toFixed(1)} MB · Arquivo</small>
                            </div>
                          </>
                        )
                      )}
                      {coverVideo && isImage && role === "equipe" && (
                        isCurrentCover ? (
                          <span className="attachment-cover-tag" title="Esta imagem está definida como capa do vídeo">
                            <Check size={11} /> Capa
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="attachment-set-cover-btn"
                            onClick={() => setAttachmentAsCover(item)}
                            title="Definir como capa do vídeo"
                          >
                            Usar como capa
                          </button>
                        )
                      )}
                      {(attachmentUrls[item.id] || item.url) && (
                        <a href={downloadHref(attachmentUrls[item.id] || item.url!, item.name)} download={item.name} target="_blank" rel="noopener noreferrer" aria-label={`Baixar ${item.name}`}>
                          <Download size={18} />
                        </a>
                      )}
                      {role === "equipe" && (
                        <button onClick={() => removeAttachment(item.id)} aria-label={`Remover ${item.name}`}>
                          <X size={18} />
                        </button>
                      )}
                    </div>
                  );
                })}</div> : <p className="detail-empty">Nenhum anexo nesta publicação.</p>}{fileError && <p className="file-error" role="alert">{fileError}</p>}
                {coverVideo && role === "equipe" && (
                  <div className="video-cover-actions">
                    <input
                      ref={coverInputRef}
                      className="sr-only"
                      type="file"
                      accept="image/*"
                      onChange={uploadVideoCover}
                      aria-label="Imagem de capa do vídeo"
                    />
                    <div className="video-cover-btn-group">
                      <button
                        type="button"
                        className="outline-button"
                        disabled={coverSaving}
                        onClick={() => coverInputRef.current?.click()}
                      >
                        {coverSaving ? "Salvando capa..." : (coverDisplayUrl ? "Trocar capa do vídeo" : "Selecionar capa do vídeo")}
                      </button>
                      {coverVideoUrl && (
                        <button
                          type="button"
                          className="outline-button"
                          disabled={coverSaving}
                          onClick={openFramePicker}
                        >
                          Escolher frame do vídeo
                        </button>
                      )}
                      {coverDisplayUrl && (
                        <button
                          type="button"
                          className="primary-button"
                          onClick={openCoverEditor}
                        >
                          Ajustar enquadramento da capa (3:4)
                        </button>
                      )}
                    </div>
                    <p>
                      {coverDisplayUrl
                        ? "Capa personalizada vinculada aos anexos. Clique em 'Ajustar enquadramento' para reposicionar e aplicar zoom na prévia do feed."
                        : "Envie uma foto de capa ou escolha um frame do próprio vídeo. A capa será salva como anexo e exibida no feed e antes do play."}
                    </p>
                  </div>
                )}
              </div>
              {content.sharedToStory && <div className="shared-note"><CheckCircle2 size={16} /> Este post também foi compartilhado no Story.</div>}
              {content.status === "publicado" && content.publishedUrl && <a className="published-link" href={content.publishedUrl} target="_blank" rel="noopener noreferrer">Ver publicação no Instagram <ArrowRight size={15} /></a>}
            </>}
          </div>
          <aside className="content-detail-side"><div className="detail-section-head"><MessageCircle size={19} /><h3>Aprovação e atividade</h3></div>
            <div className="content-detail-actions" ref={interactionRef}>
              
              {role === "cliente" && adjustOpen && <form className="adjust-form" onSubmit={requestAdjustment}><label htmlFor="adjust-text">O que precisamos mudar?</label><textarea id="adjust-text" value={adjustText} onChange={(event) => setAdjustText(event.target.value)} rows={4} required /><label htmlFor="adjust-target">Parte do conteúdo (opcional)</label><select id="adjust-target" value={adjustTarget} onChange={(event) => setAdjustTarget(event.target.value)}><option value="">Publicação em geral</option><option value="arte ou vídeo">Arte ou vídeo</option><option value="legenda">Legenda</option><option value="capa">Capa</option><option value="carrossel">Página do carrossel</option></select><div><button type="button" className="text-button" onClick={() => setAdjustOpen(false)}>Cancelar</button><button className="primary-button" type="submit"><Send size={16} /> Enviar pedido</button></div></form>}
              {role === "cliente" && content.status !== "aguardando" && <p className="action-message">{content.status === "ajuste" ? "Seu pedido de ajuste foi enviado. A Nurea preparará uma nova versão." : content.status === "producao" ? "Conteúdo em preparação." : "Esta publicação não requer ação agora."}</p>}
              {role === "equipe" && !editOpen && <>
                <button className="outline-button" onClick={startEdit}>Editar conteúdo e arquivos</button>
                <button className="text-button danger-button" onClick={onDelete}>Excluir publicação</button>
                {(content.status === "producao" || content.status === "ajuste") && <button className="outline-button" onClick={() => onAction("aguardando", "Enviado para aprovação", undefined, "Equipe Nurea")}>Enviar para aprovação</button>}
                {content.status === "aprovado" && (
                  <>
                    <button className="primary-button" onClick={() => onAction("agendado", "Agendamento registrado", undefined, "Equipe Nurea")}>Marcar agendado</button>
                    <button className="outline-button" onClick={() => onAction("ajuste", "Reaberto para ajuste", undefined, "Equipe Nurea")}>Reabrir para ajuste</button>
                    <button className="outline-button" onClick={() => onAction("aguardando", "Retornado para aprovação", undefined, "Equipe Nurea")}>Voltar para aprovação</button>
                  </>
                )}
                {content.status === "agendado" && <div className="publish-form"><label htmlFor="published-url">Link da publicação (opcional)</label><input id="published-url" type="url" value={publishUrl} onChange={(event) => setPublishUrl(event.target.value)} placeholder="https://www.instagram.com/p/..." /><button className="primary-button" onClick={() => { onUpdate((current) => ({ ...current, status: "publicado", publishedUrl: publishUrl.trim() || undefined, activity: [{ id: uid(), author: "Equipe Nurea", action: "Publicação confirmada", at: todayStamp(), version: current.version }, ...current.activity] })); setPublishUrl(""); }}>Confirmar publicação</button></div>}
                {content.status === "publicado" && content.format !== "story" && !content.sharedToStory && <button className="outline-button" onClick={() => onUpdate((current) => ({ ...current, sharedToStory: true, activity: [{ id: uid(), author: "Equipe Nurea", action: "Compartilhado no Story", at: todayStamp(), version: current.version }, ...current.activity] }))}>Marcar compartilhamento no Story</button>}
              </>}
            </div>
            {commentOpen && (
              <form className="comment-form" onSubmit={event => {
                event.preventDefault();
                if (!comment.trim()) return;
                const author = role === "equipe" ? commentAuthor : "Cliente";
                onAction(content.status, "Comentário", comment.trim(), author);
                setComment("");
                setCommentOpen(false);
                setFeedback("Comentário registrado no histórico.");
              }}>
                <label htmlFor="post-comment">Seu comentário ou anotação</label>
                {role === "equipe" && (
                  <div style={{ marginBottom: "8px" }}>
                    <span style={{ fontSize: "10px", fontWeight: 600, color: "#5a685e", display: "block", marginBottom: "4px" }}>Identificar autor:</span>
                    <select
                      value={commentAuthor}
                      onChange={(e) => setCommentAuthor(e.target.value)}
                      style={{ width: "100%", padding: "6px 8px", fontSize: "11px", borderRadius: "6px", border: "1px solid #dcd7cb", background: "#fff" }}
                    >
                      <option value="Equipe Nurea">Equipe Nurea (padrão)</option>
                      <option value="Cliente (via WhatsApp)">Cliente (via WhatsApp)</option>
                      <option value="Cliente">Cliente</option>
                      <option value="Anotação interna">Anotação interna</option>
                    </select>
                  </div>
                )}
                <textarea id="post-comment" value={comment} onChange={event => setComment(event.target.value)} rows={3} required autoFocus />
                <p>Comentar não altera a aprovação do post.</p>
                <div>
                  <button type="button" className="text-button" onClick={() => setCommentOpen(false)}>Cancelar</button>
                  <button className="primary-button" type="submit">Enviar comentário</button>
                </div>
              </form>
            )}
            {adjustments.length > 0 && (
              <section className="adjustment-requests" aria-labelledby="adjustment-requests-title">
                <div className="adjustment-requests-head">
                  <h4 id="adjustment-requests-title">Pedidos de ajuste</h4>
                  <span>{adjustments.length} {adjustments.length === 1 ? "pedido" : "pedidos"}</span>
                </div>
                {adjustments.map((activity) => {
                  const target = activity.action.split("·")[1]?.trim();
                  const current = activity.version === content.version;
                  return (
                    <article key={activity.id} className={`adjustment-card ${current ? "is-current" : "is-previous"}`}>
                      <div className="adjustment-card-meta">
                        <span className="adjustment-badge">{current ? "Versão atual" : `Versão anterior · v${activity.version}`}</span>
                        {target && <span className="adjustment-target">{target}</span>}
                        {role === "equipe" && (
                          <button
                            type="button"
                            className="icon-button adjustment-delete"
                            title="Apagar este pedido"
                            aria-label="Apagar este pedido de ajuste"
                            onClick={() => handleDeleteActivity(activity.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      {activity.note ? <p>{activity.note}</p> : <p className="adjustment-empty">Sem descrição.</p>}
                      <small>{activity.author} · {formatActivityDate(activity.at)} · v{activity.version}</small>
                    </article>
                  );
                })}
              </section>
            )}
            <div className="content-detail-history">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                <h4>Histórico</h4>
              </div>
              {historyItems.length ? (
                historyItems.map((activity) => {
                  if (editingActivityId === activity.id) {
                    return (
                      <form
                        key={activity.id}
                        className="activity-inline-edit-box"
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSaveActivityEdit(activity.id);
                        }}
                        style={{ padding: "10px", background: "#f5f3ec", borderRadius: "8px", border: "1px solid #ded9cd", marginBottom: "8px" }}
                      >
                        <div style={{ display: "grid", gap: "3px", marginBottom: "6px" }}>
                          <label style={{ fontSize: "9px", fontWeight: 700, color: "#4d5b51" }}>Autor</label>
                          <input
                            type="text"
                            value={editActivityAuthor}
                            onChange={(e) => setEditActivityAuthor(e.target.value)}
                            required
                            style={{ padding: "4px 8px", fontSize: "11px", borderRadius: "5px", border: "1px solid #dcd7cb", background: "#fff" }}
                          />
                        </div>
                        <div style={{ display: "grid", gap: "3px", marginBottom: "6px" }}>
                          <label style={{ fontSize: "9px", fontWeight: 700, color: "#4d5b51" }}>Ação / Título</label>
                          <input
                            type="text"
                            value={editActivityAction}
                            onChange={(e) => setEditActivityAction(e.target.value)}
                            required
                            style={{ padding: "4px 8px", fontSize: "11px", borderRadius: "5px", border: "1px solid #dcd7cb", background: "#fff" }}
                          />
                        </div>
                        <div style={{ display: "grid", gap: "3px", marginBottom: "8px" }}>
                          <label style={{ fontSize: "9px", fontWeight: 700, color: "#4d5b51" }}>Mensagem / Observação</label>
                          <textarea
                            value={editActivityNote}
                            onChange={(e) => setEditActivityNote(e.target.value)}
                            rows={2}
                            style={{ padding: "6px 8px", fontSize: "11px", borderRadius: "5px", border: "1px solid #dcd7cb", background: "#fff" }}
                          />
                        </div>
                        <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setEditingActivityId(null)}
                            style={{ fontSize: "11px" }}
                          >
                            Cancelar
                          </button>
                          <button type="submit" className="primary-button" style={{ fontSize: "11px", padding: "4px 10px", minHeight: "28px" }}>
                            Salvar
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div className="activity-item" key={activity.id} style={{ position: "relative" }}>
                      <span className="activity-mark" />
                      <div style={{ flex: 1, minWidth: 0, paddingRight: role === "equipe" ? "44px" : "0" }}>
                        <strong>{activity.action}</strong>
                        <small>{activity.author} · {formatActivityDate(activity.at)} · v{activity.version}</small>
                        {activity.note && <p>{activity.note}</p>}
                      </div>
                      {role === "equipe" && (
                        <div style={{ position: "absolute", top: "2px", right: "0", display: "flex", gap: "2px" }}>
                          <button
                            type="button"
                            className="icon-button"
                            style={{ width: "22px", height: "22px", color: "#6a7b70" }}
                            title="Editar este registro"
                            onClick={() => {
                              setEditingActivityId(activity.id);
                              setEditActivityAuthor(activity.author);
                              setEditActivityAction(activity.action);
                              setEditActivityNote(activity.note || "");
                            }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            style={{ width: "22px", height: "22px", color: "#c94a29" }}
                            title="Apagar este registro"
                            onClick={() => handleDeleteActivity(activity.id)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="detail-empty">Ainda não há interações.</p>
              )}
            </div>
          </aside>
        </div>
        <div className="content-detail-nav"><button onClick={() => { goTo(-1); }} disabled={position <= 0}><ArrowLeft size={17} /> Anterior</button><span>{position + 1} / {total}</span><button onClick={() => { goTo(1); }} disabled={position >= total - 1}>Próxima <ArrowRight size={17} /></button></div>
      </div>
      {celebrate && <div className="approve-burst" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" /><path d="M20 33.5 28.5 42 45 24" /></svg></div>}
      <div className="review-action-bar" ref={actionBarRef}>
        <div className={`review-feedback ${feedback ? "has-message" : ""}`} role="status" aria-live="polite">
          {feedback || (content.status === "aprovado" ? "✓ Aprovado. Post pronto para agendamento." : content.status === "aguardando" ? "Confira a arte, a legenda e os anexos." : statusLabel[content.status])}
        </div>
        <div className="review-buttons">
          {role === "cliente" && content.status === "aguardando" && (
            <button className="primary-button approve-button" onClick={async () => { const saved = await onAction("aprovado", "Conteúdo aprovado"); if (saved) { setAdjustOpen(false); setCelebrate(true); window.setTimeout(() => setCelebrate(false), 1100); setFeedback(review && review.index < review.total - 1 ? "Aprovado! Abrindo o próximo post…" : "Aprovado! O feed foi atualizado."); } }}>
              <CheckCircle2 size={19} /> Aprovar post
            </button>
          )}
          {role === "cliente" && content.status !== "producao" && (
            <button className="outline-button" onClick={() => { setAdjustOpen(true); setCommentOpen(false); }}>
              Pedir ajuste
            </button>
          )}

          {/* Equipe / Admin review bar controls */}
          {role === "equipe" && (
            <>
              {content.status !== "aprovado" ? (
                <button
                  type="button"
                  className="primary-button approve-button admin-approve-btn"
                  onClick={() => {
                    onAction("aprovado", "Conteúdo aprovado", undefined, "Equipe Nurea");
                    setAdjustOpen(false);
                    setFeedback("✓ Post aprovado com sucesso! Feed atualizado.");
                  }}
                  title="Aprovar post"
                >
                  <CheckCircle2 size={18} /> Aprovar post
                </button>
              ) : (
                <span className="approved-pill-badge" style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "6px 12px", background: "#edf7ed", border: "1px solid #b7dfb9", borderRadius: "8px", color: "#1e5c2b", fontSize: "12px", fontWeight: 700 }}>
                  <CheckCircle2 size={15} /> Post aprovado
                </span>
              )}
            </>
          )}

          <button className="outline-button comment-button" aria-label={role === "equipe" ? "Comentar / Anotar" : "Comentar"} onClick={() => { setCommentOpen(true); setAdjustOpen(false); requestAnimationFrame(() => dialogRef.current?.querySelector(".comment-form")?.scrollIntoView({ behavior: "smooth", block: "center" })); }}>
            <MessageCircle size={16} /> <span className="btn-label">{role === "equipe" ? "Comentar / Anotar" : "Comentar"}</span>
          </button>
          {role === "equipe" && <button className="primary-button" onClick={startEdit}>Editar post</button>}
        </div>
      </div>
      {framePickerOpen && frameVideoSrc && (
        <div className="cover-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setFramePickerOpen(false); }}>
          <section className="cover-modal frame-picker" role="dialog" aria-modal="true" aria-labelledby="frame-picker-title">
            <button
              type="button"
              className="icon-button cover-modal-close"
              onClick={() => setFramePickerOpen(false)}
              aria-label="Fechar seleção de frame"
            >
              <X size={20} />
            </button>
            <span className="section-kicker">CAPA A PARTIR DO VÍDEO</span>
            <h2 id="frame-picker-title">Escolher frame do vídeo</h2>
            <p className="cover-modal-hint">
              Arraste a barra até o momento desejado. O frame mostrado vira a capa; depois você ajusta o enquadramento 3:4.
            </p>
            <div className="frame-picker-stage">
              <video
                ref={frameVideoRef}
                src={frameVideoSrc}
                crossOrigin="anonymous"
                muted
                playsInline
                preload="auto"
                onLoadedMetadata={(event) => {
                  const duration = event.currentTarget.duration;
                  setFrameDuration(Number.isFinite(duration) ? duration : 0);
                  event.currentTarget.currentTime = Math.min(0.1, Number.isFinite(duration) ? duration : 0.1);
                }}
                onLoadedData={() => setFrameReady(true)}
                onSeeked={(event) => setFrameTime(event.currentTarget.currentTime)}
                onError={() => setFrameError("Não foi possível abrir este vídeo para escolher o frame.")}
              />
              {!frameReady && !frameError && <div className="frame-picker-loading">Carregando vídeo…</div>}
            </div>
            <div className="cover-modal-controls">
              <label htmlFor="frame-time">
                Momento <strong>{formatSeconds(frameTime)}</strong> de {formatSeconds(frameDuration)}
              </label>
              <input
                id="frame-time"
                type="range"
                min="0"
                max={frameDuration || 0}
                step="0.04"
                value={frameTime}
                disabled={!frameReady}
                onChange={(event) => seekFrame(Number(event.target.value))}
              />
              <div className="cover-modal-helpers frame-picker-steps">
                <button type="button" className="text-button" disabled={!frameReady} onClick={() => seekFrame(frameTime - 1)}>− 1 s</button>
                <button type="button" className="text-button" disabled={!frameReady} onClick={() => seekFrame(frameTime - 1 / 30)}>‹ frame</button>
                <button type="button" className="text-button" disabled={!frameReady} onClick={() => seekFrame(frameTime + 1 / 30)}>frame ›</button>
                <button type="button" className="text-button" disabled={!frameReady} onClick={() => seekFrame(frameTime + 1)}>+ 1 s</button>
              </div>
              {frameError && <p className="file-error" role="alert">{frameError}</p>}
              <div className="cover-modal-actions">
                <button type="button" className="outline-button" onClick={() => setFramePickerOpen(false)}>
                  Cancelar
                </button>
                <button type="button" className="primary-button" disabled={!frameReady || coverSaving} onClick={() => void captureCurrentFrame()}>
                  Usar este frame como capa
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {coverEditorOpen && (
        <div className="cover-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setCoverEditorOpen(false); }}>
          <section className="cover-modal" role="dialog" aria-modal="true" aria-labelledby="cover-modal-title">
            <button
              type="button"
              className="icon-button cover-modal-close"
              onClick={() => setCoverEditorOpen(false)}
              aria-label="Fechar ajuste de capa"
            >
              <X size={20} />
            </button>
            <span className="section-kicker">ENQUADRAMENTO DO FEED (3:4)</span>
            <h2 id="cover-modal-title">Ajustar capa do vídeo</h2>
            <p className="cover-modal-hint">
              Arraste a imagem para reposicionar e ajuste o zoom para definir como ela ficará na prévia do feed.
            </p>

            <div
              className="cover-modal-preview cover-modal-preview-draggable"
              onPointerDown={(event) => {
                if (!coverDisplayUrl) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                coverDragRef.current = {
                  x: event.clientX,
                  y: event.clientY,
                  offsetX: coverDraft.x,
                  offsetY: coverDraft.y,
                };
              }}
              onPointerMove={(event) => {
                const start = coverDragRef.current;
                if (!start) return;
                const rect = event.currentTarget.getBoundingClientRect();
                setCoverDraft((draft) => ({
                  ...draft,
                  x: Math.max(-100, Math.min(100, start.offsetX + ((event.clientX - start.x) / rect.width) * 100)),
                  y: Math.max(-100, Math.min(100, start.offsetY + ((event.clientY - start.y) / rect.height) * 100)),
                }));
              }}
              onPointerUp={() => { coverDragRef.current = null; }}
              onPointerCancel={() => { coverDragRef.current = null; }}
            >
              {coverDisplayUrl ? (
                <img
                  src={coverDisplayUrl}
                  alt="Prévia do enquadramento"
                  draggable={false}
                  style={{
                    transform: `translate(${coverDraft.x}%, ${coverDraft.y}%) scale(${coverDraft.scale / 100})`,
                    transformOrigin: "center center",
                  }}
                />
              ) : (
                <div className="cover-modal-no-img">Nenhuma foto de capa selecionada</div>
              )}
              <div className="cover-modal-grid-overlay" aria-hidden="true">
                <div className="grid-line-h1" />
                <div className="grid-line-h2" />
                <div className="grid-line-v1" />
                <div className="grid-line-v2" />
              </div>
            </div>

            <div className="cover-modal-controls">
              <label htmlFor="cover-scale">
                Zoom <strong>{coverDraft.scale}%</strong>
              </label>
              <input
                id="cover-scale"
                type="range"
                min="100"
                max="250"
                step="1"
                value={coverDraft.scale}
                onChange={(event) =>
                  setCoverDraft((draft) => ({ ...draft, scale: Number(event.target.value) }))
                }
              />
              <div className="cover-modal-helpers">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setCoverDraft({ scale: 100, x: 0, y: 0 })}
                >
                  Restaurar enquadramento
                </button>
              </div>
              <div className="cover-modal-actions">
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => setCoverEditorOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    const roundedScale = Math.round(coverDraft.scale);
                    const roundedX = Math.round(coverDraft.x);
                    const roundedY = Math.round(coverDraft.y);
                    onUpdate((current) => {
                      const nextAttachments = (current.attachments ?? []).map((item) =>
                        item.id === coverVideo?.id ||
                        (currentCoverAttachment && item.id === currentCoverAttachment.id) ||
                        item.name?.startsWith("Capa · ") ||
                        item.type?.startsWith("video/")
                          ? { ...item, coverScale: roundedScale, coverOffsetX: roundedX, coverOffsetY: roundedY }
                          : item
                      );
                      const nextMedia = (current.media ?? []).map((item) => ({
                        ...item,
                        coverScale: roundedScale,
                        coverOffsetX: roundedX,
                        coverOffsetY: roundedY,
                      }));
                      return {
                        ...current,
                        coverScale: roundedScale,
                        coverOffsetX: roundedX,
                        coverOffsetY: roundedY,
                        attachments: nextAttachments,
                        media: nextMedia,
                      };
                    });
                    setCoverEditorOpen(false);
                    setFeedback("Enquadramento salvo com sucesso!");
                    setTimeout(() => setFeedback(""), 3000);
                  }}
                >
                  Aplicar enquadramento
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

    </motion.section>
  </div>;
}

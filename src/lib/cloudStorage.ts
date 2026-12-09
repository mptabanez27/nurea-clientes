async function readError(res: Response, fallback: string) {
  const data = await res.json().catch(() => ({}));
  return new Error(data.error || data.message || fallback);
}

// Envia o arquivo direto ao Supabase Storage por URL assinada, sem passar pelo
// servidor do portal (a Vercel recusa corpos acima de ~4,5 MB).
export async function uploadFileToStorage(
  file: File | Blob,
  path: string
): Promise<string> {
  const name = file instanceof File ? file.name : path.split("/").pop() || "arquivo";
  const type = file.type || "application/octet-stream";

  const sign = await fetch("/api/upload/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, name, type, size: file.size }),
  });
  if (!sign.ok) throw await readError(sign, "Não foi possível preparar o envio do arquivo.");
  const { signedUrl, url } = (await sign.json()) as { signedUrl: string; url: string };

  const upload = await fetch(signedUrl, {
    method: "PUT",
    headers: { "Content-Type": type, "cache-control": "max-age=3600", "x-upsert": "false" },
    body: file,
  });
  if (!upload.ok) {
    if (upload.status === 413) throw new Error("Arquivo acima do limite aceito pelo armazenamento.");
    throw await readError(upload, "Falha ao enviar o arquivo para o armazenamento.");
  }
  return url;
}

// Gera a capa automática (primeiro frame) de um vídeo e a envia ao Storage.
// Falhas não impedem salvar o vídeo: ele só fica sem capa automática.
export async function uploadAutoCover(file: File, prefix: string): Promise<string | undefined> {
  if (!file.type.startsWith("video/")) return undefined;
  try {
    const { createAutoCover } = await import("./videoPoster");
    const cover = await createAutoCover(file);
    if (!cover) return undefined;
    return await uploadFileToStorage(cover, `covers/${prefix}-${Date.now()}-${cover.name}`);
  } catch {
    return undefined;
  }
}

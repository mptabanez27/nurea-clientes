import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { requireAdmin } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

const folders = ["plans", "posts", "logos", "attachments", "covers"];

// Gera uma URL assinada para o navegador enviar o arquivo direto ao Storage.
// Assim o arquivo não passa pelo servidor do portal (a Vercel limita o corpo das requisições a ~4,5 MB).
export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const { path, name, type, size } = await req.json();
    const folder = String(path || "").split("/")[0];
    if (!folders.includes(folder)) {
      return NextResponse.json({ error: "Caminho de arquivo inválido." }, { status: 400 });
    }
    const fileType = String(type || "");
    const fileSize = Number(size || 0);
    const allowed = fileType === "application/pdf" || fileType.startsWith("image/") || fileType.startsWith("video/");
    const maxBytes = (folder === "logos" ? 5 : fileType.startsWith("video/") ? 100 : 20) * 1024 * 1024;
    if (!allowed || !fileSize || fileSize > maxBytes) {
      return NextResponse.json({ error: "Arquivo inválido ou acima do limite do formato." }, { status: 400 });
    }

    const extension = String(name || "").split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
    const cleanPath = `${folder}/${crypto.randomUUID()}.${extension}`;
    const storage = getSupabaseAdmin().storage.from("midias");
    const { data, error } = await storage.createSignedUploadUrl(cleanPath);
    if (error || !data) {
      return NextResponse.json({ error: `Erro no storage: ${error?.message || "sem URL de envio"}` }, { status: 500 });
    }
    const { data: publicData } = storage.getPublicUrl(cleanPath);
    return NextResponse.json({ signedUrl: data.signedUrl, path: cleanPath, url: publicData.publicUrl });
  } catch (err: any) {
    console.error("Erro ao preparar upload:", err);
    return NextResponse.json({ error: err?.message || "Erro ao preparar o envio." }, { status: 500 });
  }
}

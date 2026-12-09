import { NextRequest, NextResponse } from "next/server";
import { addActivityRecord, deleteActivityRecord, updateActivityRecord } from "@/lib/db";
import { getContentOwner, requireAdmin } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const { contentId, author, action, note, version } = await req.json();
    if (!contentId || !action) {
      return NextResponse.json({ error: "contentId e action são obrigatórios." }, { status: 400 });
    }
    if (!await getContentOwner(contentId)) return NextResponse.json({ error: "Conteúdo não encontrado." }, { status: 404 });
    const id = await addActivityRecord(contentId, author || "Equipe Nurea", action, note, version || 1);
    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error("Erro ao criar atividade:", err);
    return NextResponse.json({ error: err?.message || "Erro ao criar atividade." }, { status: 500 });
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const { id, author, action, note } = await req.json();
    if (!id || !String(action || "").trim() || !String(author || "").trim()) {
      return NextResponse.json({ error: "Registro, autor e ação são obrigatórios." }, { status: 400 });
    }
    // Registros só locais (ainda sem id do banco) não precisam ser gravados.
    if (uuid.test(id)) await updateActivityRecord(id, { author: String(author).trim(), action: String(action).trim(), note: note ?? null });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Erro ao editar atividade:", err);
    return NextResponse.json({ error: err?.message || "Erro ao editar o registro." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Registro não informado." }, { status: 400 });
    if (uuid.test(id)) await deleteActivityRecord(id);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Erro ao apagar atividade:", err);
    return NextResponse.json({ error: err?.message || "Erro ao apagar o registro." }, { status: 500 });
  }
}

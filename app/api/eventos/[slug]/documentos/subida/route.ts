/**
 * POST /api/eventos/[slug]/documentos/subida
 *   body: { requisito_id, mime, tamanio, documento?, codigo_acceso? }
 *
 * Endpoint PÚBLICO (87_). Emite el signed upload URL para un archivo de la
 * documentación que pide el evento, ANTES de inscribirse: el navegador sube
 * directo a Storage y manda el `path` con la inscripción. El archivo recién
 * cuenta cuando /inscribir lo encuentra en el buzón.
 *
 * Si el evento exige ingreso con código, la subida también lo pide: sin eso
 * cualquiera podría llenar el buzón de la organización.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadEventoRemotoBySlug } from '@/lib/eventos'
import { codigoAccesoValido, crearSubidaDocumento, MENSAJE_CODIGO_INVALIDO, mimeAdmitido } from '@/lib/eventos-documentacion'
import { MAX_DOCUMENTO_BYTES, normalizarDocumentosRequeridos } from '@/lib/eventos-documentacion-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SIN_CACHE = { 'Cache-Control': 'no-store' } as const

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    let body: Record<string, unknown>
    try {
      body = (await req.json()) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400, headers: SIN_CACHE })
    }
    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.documentosSubir))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const evento = await loadEventoRemotoBySlug(admin, slug)
    if (!evento || evento.estado !== 'abierto') {
      return NextResponse.json({ error: 'Las inscripciones están cerradas' }, { status: 409, headers: SIN_CACHE })
    }
    if (evento.acceso_con_codigo === true) {
      const doc = typeof body.documento === 'string' ? body.documento : ''
      const cod = typeof body.codigo_acceso === 'string' ? body.codigo_acceso : ''
      if (!(await codigoAccesoValido(admin, evento.id, doc, cod))) {
        return NextResponse.json({ error: MENSAJE_CODIGO_INVALIDO, codigo_invalido: true }, { status: 403, headers: SIN_CACHE })
      }
    }
    const req_ = normalizarDocumentosRequeridos(evento.documentos_requeridos).find((r) => r.id === body.requisito_id)
    if (!req_) return NextResponse.json({ error: 'Ese documento ya no se pide.' }, { status: 400, headers: SIN_CACHE })
    const mime = typeof body.mime === 'string' ? body.mime : ''
    if (!mimeAdmitido(req_, mime)) {
      return NextResponse.json({ error: req_.formatos === 'pdf' ? 'Este documento va en PDF.' : 'Formato no admitido: subí un PDF o una foto (JPG, PNG).' }, { status: 400, headers: SIN_CACHE })
    }
    if ((Number(body.tamanio) || 0) > MAX_DOCUMENTO_BYTES) {
      return NextResponse.json({ error: 'El archivo pasa de 10 MB.' }, { status: 400, headers: SIN_CACHE })
    }
    const s = await crearSubidaDocumento(admin, evento.empresa_id, evento.id, mime)
    if ('error' in s) return NextResponse.json(s, { status: 503, headers: SIN_CACHE })
    return NextResponse.json({ ok: true, ...s }, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/eventos/[slug]/documentos/subida] error:', err)
    return NextResponse.json({ error: 'No se pudo preparar la subida.' }, { status: 500, headers: SIN_CACHE })
  }
}

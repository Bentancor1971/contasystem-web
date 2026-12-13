/**
 * POST /api/documentacion/[token]/subida   body: { requisito_id, mime, tamanio }
 *
 * Endpoint PÚBLICO (87_). Signed upload URL para un archivo desde el link /r/.
 * El token es inadivinable (64 hex): es la credencial, como el /d/ del pago.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { crearSubidaDocumento, mimeAdmitido } from '@/lib/eventos-documentacion'
import { MAX_DOCUMENTO_BYTES } from '@/lib/eventos-documentacion-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { abrirLink, lugarLibre, SIN_CACHE } from '../_comun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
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
    const l = await abrirLink(admin, token)
    if ('error' in l) return NextResponse.json({ error: l.error }, { status: l.status, headers: SIN_CACHE })
    const req_ = l.vista.requeridos.find((r) => r.id === body.requisito_id)
    if (!req_) return NextResponse.json({ error: 'Ese documento ya no se pide.' }, { status: 400, headers: SIN_CACHE })
    if (lugarLibre(l.vista, req_) <= 0) {
      return NextResponse.json({ error: `Ya enviaste ${req_.max_archivos === 1 ? 'el archivo' : `los ${req_.max_archivos} archivos`} de este documento.` }, { status: 409, headers: SIN_CACHE })
    }
    const mime = typeof body.mime === 'string' ? body.mime : ''
    if (!mimeAdmitido(req_, mime)) {
      return NextResponse.json({ error: req_.formatos === 'pdf' ? 'Este documento va en PDF.' : 'Formato no admitido: subí un PDF o una foto (JPG, PNG).' }, { status: 400, headers: SIN_CACHE })
    }
    if ((Number(body.tamanio) || 0) > MAX_DOCUMENTO_BYTES) {
      return NextResponse.json({ error: 'El archivo pasa de 10 MB.' }, { status: 400, headers: SIN_CACHE })
    }
    const s = await crearSubidaDocumento(admin, l.vista.empresa_id, l.vista.evento.id, mime)
    if ('error' in s) return NextResponse.json(s, { status: 503, headers: SIN_CACHE })
    return NextResponse.json({ ok: true, ...s }, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/documentacion/[token]/subida] error:', err)
    return NextResponse.json({ error: 'No se pudo preparar la subida.' }, { status: 500, headers: SIN_CACHE })
  }
}

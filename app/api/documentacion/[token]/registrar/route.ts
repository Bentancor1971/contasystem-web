/**
 * POST /api/documentacion/[token]/registrar
 *   body: { archivos: [{ requisito_id, path, nombre, mime, tamanio }] }
 *
 * Endpoint PÚBLICO (87_). Anota los archivos que el navegador ya subió al buzón
 * desde el link /r/. Los que no están en Storage o no entran en el tope del
 * documento se descartan. Devuelve la vista actualizada.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizarArchivos, registrarArchivos, vistaDocumentacion } from '@/lib/eventos-documentacion'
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
    if (!(await permitido(admin, req, LIMITES.documentosRegistrar))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const l = await abrirLink(admin, token)
    if ('error' in l) return NextResponse.json({ error: l.error }, { status: l.status, headers: SIN_CACHE })
    // El tope por documento se toma con lo que ya hay: el que entra es lo libre.
    const archivos = normalizarArchivos(body.archivos, l.vista.requeridos)
    const porReq = new Map<string, number>()
    const admitidos = archivos.filter((a) => {
      const req_ = l.vista.requeridos.find((r) => r.id === a.requisito_id)!
      const n = (porReq.get(a.requisito_id) ?? 0) + 1
      porReq.set(a.requisito_id, n)
      return n <= lugarLibre(l.vista, req_)
    })
    const n = await registrarArchivos(admin, { token, empresaId: l.vista.empresa_id, eventoId: l.vista.evento.id, origen: 'link', archivos: admitidos })
    const vista = await vistaDocumentacion(admin, token)
    return NextResponse.json({ ok: true, registrados: n, descartados: archivos.length - n, vista }, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/documentacion/[token]/registrar] error:', err)
    return NextResponse.json({ error: 'No se pudo registrar lo subido.' }, { status: 500, headers: SIN_CACHE })
  }
}

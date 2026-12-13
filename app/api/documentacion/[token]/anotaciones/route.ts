/**
 * POST /api/documentacion/[token]/anotaciones
 *   body: { valores: { [campo_id]: string } }
 *
 * Endpoint PÚBLICO (87_, anotaciones del 13/12/2026). La persona corrige desde
 * su link /r/ los campos que completa ella, mientras el evento esté abierto.
 * Los obligatorios no se pueden vaciar. Devuelve la vista actualizada.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { guardarAnotacionesPersona, tokenDocValido, vistaDocumentacion } from '@/lib/eventos-documentacion'
import { anotacionesObligatoriasVacias, camposDePersona, normalizarValoresAnotacion } from '@/lib/eventos-documentacion-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { SIN_CACHE } from '../_comun'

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
    if (!(await permitido(admin, req, LIMITES.anotacionesGuardar))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    if (!tokenDocValido(token)) return NextResponse.json({ error: 'Link inválido' }, { status: 404, headers: SIN_CACHE })
    const vista = await vistaDocumentacion(admin, token)
    if (!vista) return NextResponse.json({ error: 'Link inválido' }, { status: 404, headers: SIN_CACHE })
    if (!vista.habilitado || !vista.evento.inscripcion_abierta) {
      return NextResponse.json({ error: 'La inscripción ya está cerrada: no se pueden cambiar las anotaciones.' }, { status: 409, headers: SIN_CACHE })
    }
    if (!camposDePersona(vista.campos).length) {
      return NextResponse.json({ error: 'Este evento no tiene campos para completar.' }, { status: 409, headers: SIN_CACHE })
    }
    const valores = normalizarValoresAnotacion(body.valores, vista.campos)
    // Lo que no vino queda como estaba: para validar se mira el resultado.
    const resultado = { ...vista.anotaciones, ...valores }
    const vacias = anotacionesObligatoriasVacias(vista.campos, resultado)
    if (vacias.length) {
      return NextResponse.json({ error: `Completá: ${vacias.join(', ')}.` }, { status: 400, headers: SIN_CACHE })
    }
    const r = await guardarAnotacionesPersona(admin, vista, valores)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500, headers: SIN_CACHE })
    const nueva = await vistaDocumentacion(admin, token)
    return NextResponse.json({ ok: true, cambiados: r.cambiados, vista: nueva }, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/documentacion/[token]/anotaciones] error:', err)
    return NextResponse.json({ error: 'No se pudieron guardar las anotaciones.' }, { status: 500, headers: SIN_CACHE })
  }
}

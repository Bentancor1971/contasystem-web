/**
 * POST /api/eventos/pago-link
 *   body: { token, referencia }
 *
 * Endpoint PÚBLICO del link único del mail de inscripción (/d/{token},
 * docs/supabase/86_eventos_link_pago_inscripcion.sql). El token identifica la
 * inscripción: no se pide la cédula, y puede reemplazar una declaración
 * pendiente sin el N° de inscripción. Lo demás es igual que el formulario del
 * evento (lib/evento-declarar-pago.ts).
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { tokenValido } from '@/lib/elecciones-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { declararPagoInscripcion, MAX_REF_PAGO } from '@/lib/evento-declarar-pago'
import { buscarInscripcionPorTokenPago, linkPersonalDe } from '@/lib/evento-link-pago'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export async function POST(req: Request) {
  try {
    let body: Record<string, unknown>
    try {
      body = (await req.json()) as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
    }
    if ('importe' in body) {
      return NextResponse.json({ error: 'No corresponde declarar un importe: se calcula con tu inscripción.' }, { status: 400 })
    }
    const token = str(body.token)
    const referencia = str(body.referencia)
    if (!tokenValido(token)) return NextResponse.json({ error: 'El link no es válido' }, { status: 400 })
    if (!referencia) return NextResponse.json({ error: 'Ingresá la referencia de la transferencia' }, { status: 400 })
    if (referencia.length > MAX_REF_PAGO) {
      return NextResponse.json({ error: `La referencia admite hasta ${MAX_REF_PAGO} caracteres` }, { status: 400 })
    }

    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.pago))) return NextResponse.json(RESPUESTA_429, { status: 429 })

    const encontrada = await buscarInscripcionPorTokenPago(admin, token)
    if (!encontrada || encontrada.evento.estado === 'anulado') {
      return NextResponse.json({ error: 'El link no es válido' }, { status: 404 })
    }
    // Con el link personal /i/ ya creado, el pago se avisa allá (con el
    // comprobante y las cuotas): la página redirige, esto es por si el
    // formulario quedó abierto desde antes.
    const personal = await linkPersonalDe(admin, encontrada.insc.id as string)
    if (personal?.vigente) {
      return NextResponse.json({ error: 'Tu inscripción ya tiene su página personal: volvé a abrir el link.', redirigir: `/i/${personal.token}` }, { status: 409 })
    }
    if (personal && !personal.vigente) {
      return NextResponse.json({ error: 'Tu inscripción no tiene pagos pendientes por acá. Si creés que es un error, comunicate con la organización.' }, { status: 409 })
    }

    return await declararPagoInscripcion(admin, { ...encontrada, referencia, porLink: true })
  } catch (err) {
    console.error('[POST /api/eventos/pago-link] error:', err)
    return NextResponse.json({ error: 'No se pudo registrar tu pago. Reintentá en unos segundos.' }, { status: 503 })
  }
}

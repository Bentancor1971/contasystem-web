/**
 * POST /api/eventos/[slug]/pago/buscar   body: { numero }
 *
 * Endpoint PÚBLICO. "Registrar mi pago" con la referencia del mail (IN1234) en
 * vez de la cédula: devuelve la inscripción para que la persona la reconozca
 * antes de dejar el comprobante. Las referencias son correlativas, así que se
 * muestra menos que por la cédula ("María P.", sin categoría ni mail; ver
 * `buscarInscripcionPorNumero`) y comparte el tope por IP de declarar el pago:
 * probar referencias de a una no rinde.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buscarInscripcionPorNumero, loadEventoRemotoBySlug } from '@/lib/eventos'
import { normalizarReferencia } from '@/lib/eventos-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params
    let body: { numero?: unknown }
    try {
      body = (await req.json()) as { numero?: unknown }
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
    }
    const numero = typeof body.numero === 'string' ? body.numero.trim() : ''
    if (!/^(INS|IN)\d+$/.test(normalizarReferencia(numero))) {
      return NextResponse.json(
        { error: 'Ingresá la referencia de tu inscripción, como figura en el mail (por ejemplo IN1234)' },
        { status: 400 },
      )
    }

    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.pago))) {
      return NextResponse.json(RESPUESTA_429, { status: 429 })
    }
    const evento = await loadEventoRemotoBySlug(admin, slug)
    if (!evento || evento.estado === 'anulado') {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
    }

    const previa = await buscarInscripcionPorNumero(admin, evento.id, numero)
    if (!previa) {
      return NextResponse.json(
        { error: 'No encontramos una inscripción con esa referencia en este evento' },
        { status: 404 },
      )
    }
    return NextResponse.json({ inscripcion_previa: previa }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[POST /api/eventos/[slug]/pago/buscar] error:', err)
    return NextResponse.json(
      { error: 'No se pudo buscar tu inscripción. Reintentá en unos segundos.' },
      { status: 503 },
    )
  }
}

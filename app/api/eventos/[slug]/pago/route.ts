/**
 * POST /api/eventos/[slug]/pago
 *   body: { documento?, numero?, referencia }
 *
 * La persona se identifica con la cédula o con la referencia de su inscripción
 * (IN1234, la del mail). Con las dos, entra por la cédula y la referencia
 * prueba que puede reemplazar un aviso anterior; con sólo la referencia, para
 * reemplazar hace falta además la cédula (las referencias son correlativas).
 *
 * Endpoint PÚBLICO. Registra la DECLARACIÓN de pago por transferencia de una
 * inscripción ya existente (típicamente una reserva). No confirma nada: deja
 * una fila 'pendiente' en pagos_evento_remoto para que el desktop la concilie.
 * El registro en sí está en lib/evento-declarar-pago.ts, compartido con el
 * link único del mail (/d/{token}).
 *
 * Va a una tabla aparte a propósito: la inscripción original puede estar ya
 * 'importado' y el desktop no la vuelve a bajar (ver docs/supabase/28_pagos_evento.sql).
 */

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buscarFilaPorNumero, elegirVigente, loadEventoRemotoBySlug } from '@/lib/eventos'
import { hashDocumento, normalizeDocumento } from '@/lib/documento'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { declararPagoInscripcion, MAX_REF_PAGO } from '@/lib/evento-declarar-pago'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface Body {
  documento?: unknown
  referencia?: unknown
  /**
   * N° de inscripción (IN1234, o INS-xxxx en las de antes de 85_) de SU acuse. Sólo se exige cuando ya hay una
   * declaración pendiente para esta inscripción (ver E10 más abajo): la cédula
   * sola es un dato semipúblico y no alcanza para probar que quien pide el
   * cambio es la misma persona.
   */
  numero?: unknown
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

const MAX_REF = MAX_REF_PAGO

export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params

    let body: Body
    try {
      body = (await req.json()) as Body
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
    }

    // E20/E10: el importe nunca lo manda la UI — si viene, es un body armado a
    // mano (o un bug), y aceptarlo dejaba pisar la referencia real de alguien
    // con un importe inventado. Se rechaza en vez de ignorarlo en silencio.
    if ('importe' in (body as Record<string, unknown>)) {
      return NextResponse.json(
        { error: 'No corresponde declarar un importe: se calcula con tu inscripción.' },
        { status: 400 },
      )
    }

    const documento = str(body.documento)
    const referencia = str(body.referencia)
    const numeroDeclarado = str(body.numero)

    // Sin cédula, por la referencia del mail.
    const porNumero = !documento && !!numeroDeclarado
    if (!porNumero && normalizeDocumento(documento).length < 6) {
      return NextResponse.json({ error: 'Ingresá una cédula válida o la referencia de tu inscripción' }, { status: 400 })
    }
    if (!referencia) {
      return NextResponse.json(
        { error: 'Ingresá la referencia de la transferencia' },
        { status: 400 },
      )
    }
    if (referencia.length > MAX_REF) {
      return NextResponse.json(
        { error: `La referencia admite hasta ${MAX_REF} caracteres` },
        { status: 400 },
      )
    }

    const admin = createAdminClient()

    // Tope por IP: el 404/200 de acá es un oráculo de asistencia.
    if (!(await permitido(admin, req, LIMITES.pago))) {
      return NextResponse.json(RESPUESTA_429, { status: 429 })
    }

    const evento = await loadEventoRemotoBySlug(admin, slug)
    if (!evento) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
    }
    // `loadEventoRemotoBySlug` ya filtra 'anulado' (da 404 antes de llegar acá);
    // esto es sólo defensa en profundidad si ese filtro cambiara algún día. A
    // propósito NO se exige 'abierto': declarar el pago de una preinscripción
    // que ya se hizo tiene que seguir andando con el evento cerrado (U3) — quien
    // ya tiene lugar reservado no pierde el derecho a pagarlo.
    if (evento.estado === 'anulado') {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
    }

    if (porNumero) {
      let fila: Record<string, unknown> | null
      try {
        fila = await buscarFilaPorNumero(admin, evento.id, numeroDeclarado)
      } catch (e) {
        console.error('[pago] error buscando por referencia:', e)
        return NextResponse.json(
          { error: 'No se pudo buscar tu inscripción. Reintentá en unos segundos.' },
          { status: 503 },
        )
      }
      if (!fila) {
        return NextResponse.json(
          { error: 'No encontramos una inscripción con esa referencia en este evento' },
          { status: 404 },
        )
      }
      return await declararPagoInscripcion(admin, { evento, insc: fila, referencia, porLink: false, identificadoPor: 'numero' })
    }

    const documentoHash = hashDocumento(documento)
    const { data: filasInsc, error: inscErr } = await admin
      .from('inscripciones_evento_remoto')
      // '*' y no la lista: items / otros_importe existen desde 83_ y una lista
      // fija rompería el pedido entero antes de aplicarlo.
      .select('*')
      .eq('evento_id', evento.id)
      .eq('documento_hash', documentoHash)
      .neq('estado', 'anulado')
      .order('created_at', { ascending: false })
      .limit(5)
    // Con una rechazada y una nueva conviven dos filas: el pago va a la vigente.
    const insc = elegirVigente(filasInsc ?? [])

    if (inscErr) {
      console.error('[pago] error buscando la inscripción:', inscErr)
      return NextResponse.json(
        { error: 'No se pudo buscar tu inscripción. Reintentá en unos segundos.' },
        { status: 503 },
      )
    }
    if (!insc) {
      return NextResponse.json(
        { error: 'No encontramos una inscripción con esa cédula en este evento' },
        { status: 404 },
      )
    }

    return await declararPagoInscripcion(admin, { evento, insc, referencia, porLink: false, numeroDeclarado, identificadoPor: 'cedula' })
  } catch (err) {
    console.error('[POST /api/eventos/[slug]/pago] error:', err)
    return NextResponse.json(
      { error: 'No se pudo registrar tu pago. Reintentá en unos segundos.' },
      { status: 503 },
    )
  }
}

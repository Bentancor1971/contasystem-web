/**
 * POST /api/eventos/[slug]/lookup   body: { documento, codigo_acceso? }
 *
 * Endpoint PÚBLICO. Resuelve la cédula contra el registro del evento y devuelve
 * quién es + el tipo de participante que le corresponde (socio / no_socio),
 * aplicando la regla de cuotas del evento. Usa service_role (RLS cerrado a anon).
 *
 * Evento con acceso por código (87_): sin el código personal que llegó por mail
 * no se resuelve la cédula — ni siquiera se dice si está en el padrón.
 */

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  buscarInscripcionPrevia,
  loadEventoRemotoBySlug,
  normalizarRegistroPermitido,
  proyectarResolucionPublica,
  resolverParticipante,
} from '@/lib/eventos'
import { normalizeDocumento } from '@/lib/documento'
import { codigoAccesoValido, MENSAJE_CODIGO_INVALIDO } from '@/lib/eventos-documentacion'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface Body {
  documento?: unknown
  codigo_acceso?: unknown
  /** "Registrar mi pago" por cédula: sólo busca la inscripción previa. */
  para_pago?: unknown
}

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

    const documentoRaw = typeof body.documento === 'string' ? body.documento : ''
    if (normalizeDocumento(documentoRaw).length < 6) {
      return NextResponse.json({ error: 'Cédula inválida' }, { status: 400 })
    }

    const admin = createAdminClient()

    // Tope por IP: este endpoint es el que martillaría quien quiera enumerar cédulas.
    if (!(await permitido(admin, req, LIMITES.lookup))) {
      return NextResponse.json(RESPUESTA_429, { status: 429 })
    }

    const evento = await loadEventoRemotoBySlug(admin, slug)
    if (!evento) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 })
    }

    // Registrar un pago no abre el formulario: con código o sin él, sólo se
    // contesta si ya hay una inscripción (lo mismo que dice el 409 de /inscribir).
    if (evento.acceso_con_codigo === true && body.para_pago === true) {
      const previa = await buscarInscripcionPrevia(admin, evento.id, documentoRaw)
      return NextResponse.json({ inscripcion_previa: previa })
    }

    if (evento.acceso_con_codigo === true) {
      const codigo = typeof body.codigo_acceso === 'string' ? body.codigo_acceso : ''
      if (!(await codigoAccesoValido(admin, evento.id, documentoRaw, codigo))) {
        return NextResponse.json({ error: MENSAJE_CODIGO_INVALIDO, codigo_invalido: true }, { status: 403 })
      }
    }

    // Llegar hasta acá en un evento con código = el código personal es válido:
    // quien lo tiene lo recibió en el mail de la ficha, así que ve sus datos en
    // claro (pedido del 13/12/2026). Sin código siguen enmascarados.
    const enClaro = evento.acceso_con_codigo === true

    const [r, previa] = await Promise.all([
      resolverParticipante(admin, evento, documentoRaw),
      // Si ya se inscribió, se avisa acá (con su modalidad y estado de pago) en
      // vez de dejar que llene todo el formulario y choque con el 409 al enviar.
      buscarInscripcionPrevia(admin, evento.id, documentoRaw, { enClaro }),
    ])

    // Proyección pública: tipo + categoría + datos ENMASCARADOS. El dato en
    // claro (nombre/mail/socio_id/cuotas) no se serializa salvo con el código
    // validado (`datos_ficha`); socio_id y cuotas, nunca (ver ResolucionPublica).
    return NextResponse.json(
      proyectarResolucionPublica(r, {
        documento: documentoRaw,
        inscripcionPrevia: previa,
        registroPermitido: normalizarRegistroPermitido(evento.registro_permitido),
        datosEnClaro: enClaro,
      }),
    )
  } catch (err) {
    // Acá también caen los errores que ahora propagan `padronDeEmpresa` y
    // `estadosSocioDeEmpresa` (E13): antes un error transitorio de PostgREST se
    // tragaba en silencio y seguía con el default (podía cambiar tarifa o
    // admisión sin que nadie se enterara). 503: es reintentable y no hay nada
    // roto del lado de quien pregunta.
    console.error('[POST /api/eventos/[slug]/lookup] error:', err)
    return NextResponse.json(
      { error: 'No se pudo verificar la cédula. Reintentá en unos segundos.' },
      { status: 503 },
    )
  }
}

/**
 * Registrar la DECLARACIÓN de pago de una inscripción ya encontrada. La usan
 * las dos puertas:
 *
 *   - POST /api/eventos/[slug]/pago — el formulario del evento: la persona se
 *     identifica con la cédula o con la referencia del mail (IN1234); para
 *     reemplazar un aviso, con las dos.
 *   - POST /api/eventos/pago-link — el link único del mail (/d/{token},
 *     docs/supabase/86_eventos_link_pago_inscripcion.sql): el token ya la
 *     identifica.
 *
 * No confirma nada: deja una fila 'pendiente' en pagos_evento_remoto para que
 * el desktop la concilie, y manda el acuse del pago declarado.
 */
import { after, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { maskMail } from '@/lib/eventos'
import { loadEventoWebConfig } from '@/lib/evento-web-config'
import { loadGmailAccountForEmpresa } from '@/lib/birthday-template-store'
import { enviarAcuseInscripcion } from '@/lib/evento-acuse'
import { normalizeDocumento } from '@/lib/documento'
import type { EstadoInscripcionRemota, EventoRemoto, ModalidadInscripcion } from '@/lib/eventos-types'
import { normalizarReferencia } from '@/lib/eventos-types'

/** Estados de inscripción para los que declarar un pago nuevo tiene sentido. */
export const ESTADOS_CON_PAGO_PENDIENTE = new Set(['pendiente', 'importado'])

export const MAX_REF_PAGO = 80

/**
 * Por qué esta inscripción no admite declarar un pago, o null si lo admite.
 * Sólo una reserva que sigue sin resolverse: una que ya declaró al inscribirse
 * (modalidad 'pago_transferencia'), que la organización confirmó o rechazó, no.
 */
export function motivoSinDeclaracion(insc: Record<string, unknown>): string | null {
  const modalidadInsc = (insc.modalidad as ModalidadInscripcion | null) ?? 'reserva'
  const estadoInsc = (insc.estado as EstadoInscripcionRemota | null) ?? 'pendiente'
  if (modalidadInsc === 'reserva' && ESTADOS_CON_PAGO_PENDIENTE.has(estadoInsc)) return null
  return estadoInsc === 'confirmado'
    ? 'Tu inscripción ya está confirmada por la organización. No tenés que registrar ningún pago.'
    : estadoInsc === 'rechazado'
      ? 'La organización rechazó esta inscripción. Comunicate con ellos para regularizar tu situación.'
      : estadoInsc === 'anulado'
        ? 'Esta inscripción fue anulada.'
        : 'Ya declaraste el pago de esta inscripción. La organización lo va a verificar contra el movimiento bancario.'
}

export async function declararPagoInscripcion(
  admin: SupabaseClient,
  p: {
    evento: EventoRemoto
    insc: Record<string, unknown>
    referencia: string
    /**
     * El link único ya prueba quién es: puede reemplazar una declaración
     * pendiente sin el N° de inscripción.
     */
    porLink: boolean
    /** Formulario: el N° de inscripción que escribió, para reemplazar. */
    numeroDeclarado?: string
    /**
     * Formulario: con qué se identificó. Por la referencia (IN1234, correlativa)
     * reemplazar un aviso pide además la cédula; por la cédula, la referencia.
     * Con las dos, entra por la cédula y la referencia se compara.
     */
    identificadoPor?: 'cedula' | 'numero'
  },
): Promise<NextResponse> {
  const { evento, insc, referencia, porLink } = p
  const numeroDeclarado = p.numeroDeclarado ?? ''

  // E10/E1: sólo tiene sentido declarar un pago NUEVO para una reserva que
  // sigue sin resolverse.
  const motivo = motivoSinDeclaracion(insc)
  if (motivo) return NextResponse.json({ error: motivo }, { status: 409 })

  // La moneda del pago es SIEMPRE la de la inscripción: acá no se elige nada.
  // Se paga en la moneda del precio, y el desktop bloquea la conciliación si
  // el pago declarado no coincide con la inscripción.
  const monedaPago = (insc.moneda_codigo as string | null) ?? evento.moneda_codigo

  const filaNueva = {
    inscripcion_id: insc.id as string,
    evento_id: evento.id,
    empresa_id: evento.empresa_id,
    documento_hash: insc.documento_hash as string,
    referencia,
    importe_declarado: null,
    moneda_codigo: monedaPago,
    estado: 'pendiente',
  }

  // E10: siempre se intenta INSERTAR (nunca un SELECT-luego-decido: esa
  // ventana es justo la carrera que dejaba pisar la declaración de un
  // tercero). `idx_pagos_evento_remoto_una_pendiente` (28_pagos_evento.sql)
  // es quien de verdad decide si ya había una pendiente.
  let actualizado = false
  const { error: insertErr } = await admin.from('pagos_evento_remoto').insert(filaNueva)
  if (insertErr) {
    if (insertErr.code === '23505') {
      // Ya había una declaración pendiente para esta inscripción. Por el
      // formulario, actualizarla exige el N° de SU inscripción (viene en su
      // acuse): la cédula sola es un dato semipúblico. Por el link, el token
      // ya lo prueba.
      if (!porLink && (!insc.numero || normalizarReferencia(numeroDeclarado) !== normalizarReferencia(insc.numero as string))) {
        if (p.identificadoPor === 'numero') {
          // `requiere_cedula`: el formulario pide la cédula y reenvía con las dos.
          return NextResponse.json(
            {
              error: 'Ya tenés una transferencia declarada sin verificar. Para reemplazarla, indicá también tu cédula.',
              requiere_cedula: true,
            },
            { status: 409 },
          )
        }
        // `requiere_numero` le dice al formulario que pida el número (revisión 27/11, §2.3).
        return NextResponse.json(
          {
            error: numeroDeclarado
              ? 'El N° de inscripción no coincide con el de tu acuse.'
              : 'Ya tenés una transferencia declarada sin verificar. Para reemplazarla, indicá el N° de inscripción que figura en el mail de tu inscripción.',
            requiere_numero: true,
          },
          { status: 409 },
        )
      }
      const { error: updateErr } = await admin
        .from('pagos_evento_remoto')
        .update({ referencia, moneda_codigo: monedaPago })
        .eq('inscripcion_id', insc.id)
        .eq('estado', 'pendiente')
      if (updateErr) {
        console.error('[pago] no se pudo actualizar la declaración:', updateErr)
        return NextResponse.json(
          { error: 'No se pudo actualizar tu declaración de pago. Reintentá en unos segundos.' },
          { status: 503 },
        )
      }
      actualizado = true
    } else if (insertErr.code === '42P01') {
      return NextResponse.json(
        { error: 'Falta aplicar la migración 28_pagos_evento.sql en Supabase.' },
        { status: 409 },
      )
    } else {
      console.error('[pago] no se pudo registrar el pago:', insertErr)
      return NextResponse.json(
        { error: 'No se pudo registrar tu declaración de pago. Reintentá en unos segundos.' },
        { status: 503 },
      )
    }
  }

  const total =
    Number(insc.importe) +
    Number(insc.transporte_importe ?? 0) +
    Number(insc.alimentacion_importe ?? 0) +
    (Number(insc.otros_importe) || 0)

  // ── Acuse por email. Va al mail que la persona dejó en su inscripción: acá
  //    no elige destino, así que esto no sirve para mandarle mails a un
  //    tercero (mismo criterio que /reenviar-acuse). Se arma como PAGO
  //    DECLARADO (con la referencia recién registrada), no como la reserva
  //    original: es lo que la persona acaba de hacer.
  //
  //    `after()` (P1/E9): el SMTP no tiene por qué demorar la respuesta — la
  //    declaración ya quedó guardada. `mail_mask` se resuelve ANTES de
  //    responder con una consulta liviana (¿hay casilla configurada?).
  const destino = ((insc.mail as string | null) ?? '').trim()
  const casillaAcuse = destino ? await loadGmailAccountForEmpresa(admin, evento.empresa_id) : null
  const mailMask = casillaAcuse && destino ? maskMail(destino) : null

  if (destino && casillaAcuse) {
    const cfg = await loadEventoWebConfig(admin, evento.id)
    after(() =>
      enviarAcuseInscripcion(admin, {
        evento,
        cfg,
        destino,
        documento: normalizeDocumento((insc.documento as string | null) ?? ''),
        nombre: (insc.nombre as string | null) ?? '',
        apellido: (insc.apellido as string | null) ?? '',
        inscripcion: {
          numero: (insc.numero as string | null) ?? null,
          categoria_nombre: (insc.categoria_nombre as string | null) ?? null,
          tipo_participante: (insc.tipo_participante as 'socio' | 'no_socio') ?? 'no_socio',
          importe: Number(insc.importe ?? 0),
          lleva_transporte: !!insc.lleva_transporte,
          transporte_importe: Number(insc.transporte_importe ?? 0),
          lleva_alimentacion: !!insc.lleva_alimentacion,
          alimentacion_importe: Number(insc.alimentacion_importe ?? 0),
          alimentacion_tipo: (insc.alimentacion_tipo as string | null) ?? null,
          otros_importe: Number(insc.otros_importe ?? 0) || 0,
          items: Array.isArray(insc.items) ? insc.items : [],
          planes: (insc.planes as Record<string, number> | null) ?? null,
          created_at: (insc.created_at as string | null) ?? null,
          moneda_codigo: monedaPago,
          modalidad: 'pago_transferencia',
          // A propósito sin `estado`: este mail acusa el pago que la persona
          // ACABA de declarar y que todavía hay que conciliar. Aunque la
          // inscripción original ya esté 'importado', la declaración nueva no
          // está verificada, así que no corresponde el comprobante de
          // "inscripción confirmada".
          referencia_transferencia: referencia,
          // El número se asignó al inscribirse; declarar el pago no lo cambia.
          // Se repite en este acuse para que la copia más reciente lo tenga.
          numero_sorteo: insc.numero_sorteo == null ? null : Number(insc.numero_sorteo),
        },
        cambios: [],
      }).then((acuse) => {
        if (!acuse.ok && acuse.motivo === 'error') {
          console.error('[pago] acuse no enviado:', acuse.error)
        }
      }),
    )
  }

  return NextResponse.json({
    ok: true,
    actualizado,
    numero: (insc.numero as string | null) ?? null,
    total,
    moneda_codigo: monedaPago,
    // Mail ENMASCARADO al que VA a salir el acuse (o null si no hay casilla o
    // no hay mail en la inscripción): la UI no promete un envío que no sabe si
    // va a ocurrir, pero tampoco espera al SMTP para contestar.
    mail_mask: mailMask,
  })
}

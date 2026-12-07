/**
 * Link único para avisar el pago de una inscripción web: /d/{token}
 * (docs/supabase/86_eventos_link_pago_inscripcion.sql).
 *
 * Viaja en el mail que sale al inscribirse. El token sale de
 * `inscripciones_evento_remoto.token_pago` y ya identifica a la persona: no se
 * pide la cédula (D1). Cuando el desktop validó la inscripción y subió su link
 * personal /i/ (84_), /d/ redirige ahí (D2), que tiene el estado de cuenta
 * completo y el comprobante.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EventoRemoto } from '@/lib/eventos-types'
import { datosDepositoDe, simboloDe } from '@/lib/eventos-types'
import { normalizarDatosDepositoMonedas, normalizarMonedas } from '@/lib/eventos'
import { cronogramaDeInscripcion } from '@/lib/evento-acuse'
import { primerPago } from '@/lib/recibo-evento-email'
import { motivoSinDeclaracion } from '@/lib/evento-declarar-pago'

export interface InscripcionPorToken {
  insc: Record<string, unknown>
  evento: EventoRemoto
}

/** La inscripción del token y su evento (aunque esté anulado), o null. */
export async function buscarInscripcionPorTokenPago(admin: SupabaseClient, token: string): Promise<InscripcionPorToken | null> {
  const { data: insc, error } = await admin
    .from('inscripciones_evento_remoto')
    // '*': items / otros_importe / planes existen desde 83_.
    .select('*')
    .eq('token_pago', token)
    .maybeSingle()
  // Sin 86_ la columna no existe: para la persona es un link que no anda.
  if (error || !insc) return null
  const { data: evento } = await admin.from('eventos_remoto').select('*').eq('id', insc.evento_id as string).maybeSingle()
  if (!evento) return null
  return { insc: insc as Record<string, unknown>, evento: evento as EventoRemoto }
}

/**
 * El link personal /i/ de esta inscripción, si el desktop ya lo subió.
 * `vigente: false` = existe pero está deshabilitado (ya no tiene nada que
 * pagar, o se anuló): /d/ no ofrece declarar.
 */
export async function linkPersonalDe(admin: SupabaseClient, inscripcionRemotaId: string): Promise<{ token: string; vigente: boolean } | null> {
  const { data, error } = await admin
    .from('cuentas_inscripcion_remoto')
    .select('token, habilitado')
    .eq('inscripcion_remota_id', inscripcionRemotaId)
    .order('habilitado', { ascending: false })
    .limit(1)
  if (error || !data?.length) return null
  return { token: data[0].token as string, vigente: !!data[0].habilitado }
}

const NF = new Intl.NumberFormat('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function fechaCorta(iso: string | null | undefined): string {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** Lo que muestra /d/: sin datos personales más allá de "María P.". */
export interface VistaLinkPago {
  evento_nombre: string
  evento_fecha: string
  nombre_visible: string
  referencia: string | null
  /** null con precio a definir. */
  total_texto: string | null
  /** Con cuotas: lo que corresponde pagar ahora ("$ 1.000,00 (cuota 1, vence el 10/12/2026)"). */
  a_pagar_texto: string | null
  datos_deposito: string | null
  /** null = puede declarar. */
  motivo: string | null
  /** Ya avisó un pago que todavía no se verificó: la referencia enmascarada. */
  declarada: string | null
}

export async function vistaLinkPago(admin: SupabaseClient, { insc, evento }: InscripcionPorToken): Promise<VistaLinkPago> {
  const moneda = (insc.moneda_codigo as string | null) ?? evento.moneda_codigo
  const simbolo = simboloDe(normalizarMonedas(evento), moneda)
  const total =
    Number(insc.importe ?? 0) + Number(insc.transporte_importe ?? 0) +
    Number(insc.alimentacion_importe ?? 0) + (Number(insc.otros_importe) || 0)
  const aDefinir = evento.tipo === 'con_costo' && evento.precio_a_definir === true
  const cronograma = cronogramaDeInscripcion(evento, {
    planes: (insc.planes as Record<string, number> | null) ?? null,
    items: Array.isArray(insc.items) ? insc.items : [],
    created_at: (insc.created_at as string | null) ?? null,
    importe: Number(insc.importe ?? 0),
    transporte_importe: Number(insc.transporte_importe ?? 0),
    alimentacion_importe: Number(insc.alimentacion_importe ?? 0),
  })
  const p = primerPago(total, cronograma)
  const aPagar = aDefinir || !p.cuota ? null
    : p.ahora > 0 ? `${simbolo} ${NF.format(p.ahora)} al contado, más las cuotas`
      : `${simbolo} ${NF.format(p.cuota.importe)} (cuota 1${p.cuota.vencimiento ? `, vence el ${fechaCorta(p.cuota.vencimiento)}` : ''})`

  const { data: pend } = await admin
    .from('pagos_evento_remoto')
    .select('referencia')
    .eq('inscripcion_id', insc.id as string)
    .eq('estado', 'pendiente')
    .limit(1)
  const refPend = String(pend?.[0]?.referencia ?? '')

  const apellido = String(insc.apellido ?? '').trim()
  return {
    evento_nombre: evento.nombre,
    evento_fecha: fechaCorta(evento.fecha_inicio),
    nombre_visible: `${String(insc.nombre ?? '').trim()}${apellido ? ` ${apellido[0].toUpperCase()}.` : ''}`,
    referencia: (insc.numero as string | null) ?? null,
    total_texto: aDefinir ? null : `${simbolo} ${NF.format(total)}`,
    a_pagar_texto: aPagar,
    datos_deposito: datosDepositoDe(
      { datos_deposito: evento.datos_deposito, datos_deposito_monedas: normalizarDatosDepositoMonedas(evento) }, moneda),
    motivo: evento.estado === 'anulado' ? 'El evento fue anulado.' : motivoSinDeclaracion(insc),
    declarada: refPend ? `•••${refPend.slice(-4)}` : null,
  }
}

/**
 * Acuse de inscripción por email (server-only).
 *
 * Único lugar donde se arma el mail de una inscripción: lo usan el alta
 * (POST /inscribir) y el reenvío de copia (POST /reenviar-acuse), para que la
 * persona reciba exactamente el mismo comprobante en ambos casos.
 *
 * Best-effort: nunca lanza. Devuelve el motivo para loguearlo.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  EstadoInscripcionRemota,
  EventoRemoto,
  EventoWebConfig,
  ModalidadInscripcion,
} from '@/lib/eventos-types'
import { datosDepositoDe, esSoloSorteo, formatNumeroSorteo, simboloDe } from '@/lib/eventos-types'
import { normalizarDatosDepositoMonedas, normalizarMonedas } from '@/lib/eventos'
import { esModoTotal, generarCronograma, hoyUruguay, normalizarConceptos, sumarPorVencimiento } from '@/lib/eventos-conceptos'
import { postulacionDe, presentacionUnicaDe } from '@/lib/eventos-documentacion-types'
import { buscarEntradaEmitida } from '@/lib/entradas'
import { loadGmailAccountForEmpresa } from '@/lib/birthday-template-store'
import { loadEmpresaBranding } from '@/lib/empresa-branding'
import { sendInscripcionEmail } from '@/lib/mailer'
import { qrPng } from '@/lib/qr'
import { aplicarVariables, escapeHtml, sanitizeHtml } from '@/lib/sanitize-html'
import type { CambioDato, EntradaRecibo, ReciboEventoEmailData } from '@/lib/recibo-evento-email'
import { importeAPagarTexto } from '@/lib/recibo-evento-email'

/** Datos de la inscripción tal como quedaron guardados (lo que se le comprueba). */
export interface InscripcionAcuse {
  numero: string | null
  categoria_nombre: string | null
  tipo_participante: 'socio' | 'no_socio'
  importe: number
  /**
   * Extras reservados. Van aparte del importe porque pueden ser sin costo
   * (importe 0) y el comprobante los tiene que listar igual.
   */
  lleva_transporte: boolean
  transporte_importe: number
  lleva_alimentacion: boolean
  alimentacion_importe: number
  alimentacion_tipo: string | null
  /** Fase 3 de conceptos (83_): la suma de los agregados y su detalle. Ausente = 0. */
  otros_importe?: number | null
  items?: { concepto_id?: string; nombre?: string; cantidad?: number; opcion?: string | null; importe?: number; cuotas?: number | null }[] | null
  /** En cuántas cuotas paga cada concepto ({concepto_id: n}); fase 5 lo muestra como cronograma. */
  planes?: Record<string, number> | null
  /** Cuándo se inscribió (la base del cronograma); sin él, hoy. */
  created_at?: string | null
  moneda_codigo: string
  modalidad: ModalidadInscripcion
  /**
   * Estado en el puente. Sólo 'confirmado' cambia el mail: es la confirmación
   * de la organización (todavía no la escribe el desktop, ver
   * docs/supabase/60_eventos_web_fixes.sql), y a partir de ahí el comprobante
   * deja de reclamar pagos y pasa a llevar la entrada al evento. 'importado'
   * sólo dice que el desktop RECIBIÓ la fila, no que la confirmó — se trata
   * igual que 'pendiente'/'pagado' acá. Omitirlo = tratarlo como no
   * confirmada, que es lo correcto para el alta y para la declaración de pago.
   */
  estado?: EstadoInscripcionRemota
  referencia_transferencia: string | null
  /**
   * Número correlativo sorteable. null = no participa del sorteo.
   * Este mail es el ÚNICO canal por el que la persona lo recibe: el lookup
   * público no lo expone (ver InscripcionPrevia), así que quien lo pierde lo
   * recupera reenviándose esta copia.
   */
  numero_sorteo: number | null
  /**
   * Código del link único para avisar el pago (/d/{token}, 86_). Ausente o null
   * = la base todavía no lo tiene: el mail lleva el link genérico del evento.
   */
  token_pago?: string | null
}

/**
 * Las cuotas que eligió en la web, con los vencimientos del plan publicado
 * (vacío si paga de contado). Lo usan el acuse y el link de pago /d/.
 */
export function cronogramaDeInscripcion(
  evento: EventoRemoto,
  inscripcion: Pick<InscripcionAcuse, 'planes' | 'items' | 'created_at' | 'importe' | 'transporte_importe' | 'alimentacion_importe'>,
): { concepto: string; numero: number; importe: number; vencimiento: string | null }[] {
  // Lo que va en cuotas, con los vencimientos del plan publicado. La base
  // es el día de la inscripción: las cuotas vencidas se suman a la
  // primera, igual que el desktop al validarla.
  const planes = inscripcion.planes && typeof inscripcion.planes === 'object' ? inscripcion.planes : {}
  if (!Object.keys(planes).length) return []
  const conceptos = normalizarConceptos(evento.conceptos)
  const base = (inscripcion.created_at || '').slice(0, 10) || hoyUruguay()
  const items = Array.isArray(inscripcion.items) ? inscripcion.items : []
  const lista = Object.entries(planes).flatMap(([id, n]) => {
    const c = conceptos.find(x => x.id === id)
    if (!c?.plan || !(Number(n) >= 1)) return []
    const importe = c.clave === 'costo_general' ? Number(inscripcion.importe)
      : c.clave === 'transporte' ? Number(inscripcion.transporte_importe)
      : c.clave === 'alimentacion' ? Number(inscripcion.alimentacion_importe)
      : Number(items.find(it => it.concepto_id === id)?.importe) || 0
    const nombre = c.clave === 'costo_general' ? 'Inscripción' : c.nombre
    return generarCronograma(c.plan, Number(n), importe, base).map(q => ({ concepto: nombre, numero: q.numero, importe: q.importe, vencimiento: q.vencimiento }))
  }).sort((a, b) => (a.vencimiento || '9999').localeCompare(b.vencimiento || '9999'))
  // Cuotas sobre el total: la persona eligió N cuotas para todo; el mail
  // las muestra sumadas por vencimiento ("Total · cuota 1").
  if (esModoTotal(conceptos)) return sumarPorVencimiento(lista).map(q => ({ concepto: 'Total', ...q }))
  return lista
}

export interface EnviarAcuseParams {
  evento: EventoRemoto
  cfg: EventoWebConfig
  /** Casilla a la que se envía (ya validada por el caller). */
  destino: string
  documento: string
  nombre: string
  apellido: string
  inscripcion: InscripcionAcuse
  /** Diferencias entre la ficha del socio y lo que escribió (sólo en el alta). */
  cambios?: CambioDato[]
  /** Origen público (https://host) para armar el link al registro de pago. */
  origen?: string | null
  /** Documentación del evento (87_): token del link /r/ y obligatorios que faltan. */
  documentacion?: { token: string; pendientes: string[]; pide_documentos?: boolean } | null
}

/**
 * Origen público del sitio a partir del request. Detrás del proxy de Vercel el
 * host real viaja en x-forwarded-*; `req.url` puede traer el interno.
 */
export function origenPublico(req: Request): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!host) return new URL(req.url).origin
  const proto = req.headers.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

export type ResultadoAcuse =
  | { ok: true }
  | { ok: false; motivo: 'sin_casilla' | 'sin_destino' | 'error'; error?: string }

/** Content-ID con el que el HTML referencia el QR adjunto (`src="cid:…"`). */
const CID_QR = 'entrada-qr'

/**
 * Entrada al evento lista para el mail: los datos que se muestran y el PNG del
 * QR para adjuntar. null = esta inscripción no lleva entrada, y el comprobante
 * sale igual con los datos del registro solos.
 *
 * Devuelve null en tres casos, todos normales:
 *   - el evento no emite entradas (se define en el desktop);
 *   - el desktop todavía no emitió la de esta persona;
 *   - no hay `origen` con qué armar el link (llamadores sin Request).
 *
 * Si falla el dibujo del QR se manda igual con `cidQr: null`: el link y el N.º
 * de recibo son el 90% del valor, y perderlos por un error de render sería peor.
 */
async function resolverEntrada(
  admin: SupabaseClient,
  evento: EventoRemoto,
  documento: string,
  origen: string | null | undefined,
): Promise<{ recibo: EntradaRecibo; png: Buffer | null } | null> {
  if (!origen) return null

  const entrada = await buscarEntradaEmitida(admin, evento.id, documento)
  if (!entrada) return null

  const url = `${origen}/a/${entrada.token}`
  let png: Buffer | null = null
  try {
    png = await qrPng(url)
  } catch (err) {
    console.warn(`[acuse] no se pudo generar el QR de la entrada · ${String(err)}`)
  }

  return {
    recibo: { url, reciboNumero: entrada.numero, cidQr: png ? CID_QR : null },
    png,
  }
}

export async function enviarAcuseInscripcion(
  admin: SupabaseClient,
  params: EnviarAcuseParams,
): Promise<ResultadoAcuse> {
  const { evento, cfg, destino, documento, inscripcion, origen } = params
  const to = destino.trim()
  if (!to) return { ok: false, motivo: 'sin_destino' }

  try {
    // Las dos son independientes entre sí (P3): antes se esperaban en serie
    // aunque ninguna depende del resultado de la otra.
    const [cuenta, marca] = await Promise.all([
      // Sólo se puede enviar si la empresa tiene casilla Gmail configurada.
      loadGmailAccountForEmpresa(admin, evento.empresa_id),
      // Identidad y colores de quien ORGANIZA, que no tienen por qué coincidir
      // con el remitente: la casilla Gmail puede estar compartida entre
      // empresas de un grupo (y el `from_name` elegido a propósito). Sin fila
      // de branding se cae al comportamiento viejo —marca = nombre del
      // remitente— para no romper a ninguna empresa a la que todavía no le
      // corrió el push del desktop.
      loadEmpresaBranding(admin, evento.empresa_id),
    ])
    if (!cuenta) return { ok: false, motivo: 'sin_casilla' }

    // Copia oculta a la casilla remitente: default de la empresa, excepción por
    // evento. Un evento de inscripción masiva puede apagarla sin que la
    // organización pierda el registro en los demás.
    const copiaOculta = cfg.copia_oculta ?? cuenta.copiaOcultaAcuse

    // Confirmada por la organización: el comprobante cambia de naturaleza. Ya no
    // hay trámite pendiente que reclamar, y si el desktop emitió la entrada, ESA
    // es la parte útil del mail (ver el bloque de entrada en el recibo).
    //
    // 'importado' NO es esto (E1): sólo dice que el desktop bajó la fila a su
    // cola, no que alguien validó el pago. El desktop escribe 'confirmado' al
    // validar (autoPushEstadoInscripcionWeb), pero este mail sólo sale así en el
    // reenvío de copia: la web no manda nada cuando llega la confirmación.
    const confirmada = inscripcion.estado === 'confirmado'
    const entrada = confirmada
      ? await resolverEntrada(admin, evento, documento, origen)
      : null

    const { data, override } = prepararAcuse(
      params,
      marca?.empresa ?? { nombre: cuenta.fromName },
      entrada?.recibo ?? null,
    )

    const envio = await sendInscripcionEmail({
      cuenta,
      to,
      branding: marca?.branding,
      copiaOculta,
      override,
      data,
      attachments: entrada?.png
        ? [
            {
              filename: 'entrada-qr.png',
              content: entrada.png,
              cid: CID_QR,
              contentType: 'image/png',
            },
          ]
        : undefined,
    })
    if (!envio.ok) return { ok: false, motivo: 'error', error: envio.error }
    return { ok: true }
  } catch (err) {
    return { ok: false, motivo: 'error', error: err instanceof Error ? err.message : 'Error' }
  }
}

/** El acuse listo para dibujar: los datos del recibo y, si aplica, la plantilla propia. */
export interface AcusePreparado {
  data: ReciboEventoEmailData
  override: { asunto: string | null; html: string | null; anexarComoPagar?: boolean }
}

/**
 * Arma el acuse SIN enviarlo ni tocar la base: todas las decisiones del mail
 * (registro sin costo, solo sorteo, plantilla propia, link de pago, número de
 * sorteo con ceros) viven acá. Lo usan el envío real y la vista previa que pide
 * el desktop (/api/preview/acuse), para que lo que se revisa sea lo que sale.
 *
 * `entrada` es la entrada ya resuelta (sólo en una inscripción confirmada con
 * entrada emitida); null = el mail sale sin el bloque de entrada.
 */
export function prepararAcuse(
  { evento, cfg, documento, nombre, apellido, inscripcion, cambios = [], origen, documentacion }: Omit<EnviarAcuseParams, 'destino'>,
  empresa: ReciboEventoEmailData['empresa'],
  entrada: EntradaRecibo | null,
): AcusePreparado {
  const total =
    Number(inscripcion.importe) +
    Number(inscripcion.transporte_importe) +
    Number(inscripcion.alimentacion_importe) +
    (Number(inscripcion.otros_importe) || 0)

  // Registro sin costo: evento sin costo cuya inscripción no genera pago. Sus
  // plantillas propias son de flujos de pago (preinscripción a pagar / pago
  // declarado), que acá no aplican: se ignoran y se usa el recibo branded, ya
  // adaptado para no mencionar pagos (y que sí incluye el número de sorteo).
  const registroSinCosto = evento.tipo !== 'con_costo' && total === 0
  // Precio a definir (81_): el total es provisorio y no se muestra ni se pide.
  const precioADefinir = evento.tipo === 'con_costo' && evento.precio_a_definir === true

  // Evento que existe sólo para el sorteo: el comprobante habla del sorteo y
  // no del evento. Se resuelve con los mismos flags que el formulario público
  // y /inscribir, para que los tres cuenten la misma historia.
  const soloSorteo = esSoloSorteo({
    marcado: evento.solo_sorteo === true,
    tipo: evento.tipo,
    sorteoVisible: !!evento.sorteo_disponible && cfg.mostrar_sorteo,
    transporteVisible: !!evento.transporte_disponible && cfg.mostrar_transporte,
    alimentacionVisible: !!evento.alimentacion_disponible && cfg.mostrar_alimentacion,
  })

  const confirmada = inscripcion.estado === 'confirmado'

  // Moneda de ESTA inscripción (la que eligió la persona, no la base del
  // evento): define con qué símbolo se muestran los importes y a qué cuenta
  // se le pide transferir. Nadie transfiere dólares a una cuenta en pesos.
  const monedaSimbolo = simboloDe(normalizarMonedas(evento), inscripcion.moneda_codigo)
  const datosDeposito = datosDepositoDe(
    {
      datos_deposito: evento.datos_deposito,
      datos_deposito_monedas: normalizarDatosDepositoMonedas(evento),
    },
    inscripcion.moneda_codigo,
  )

  // Número de sorteo con los ceros del evento ("01", "001"), el mismo en el
  // cuerpo por defecto y en la variable de las plantillas propias.
  const numeroSorteo =
    inscripcion.numero_sorteo == null ? null : formatNumeroSorteo(inscripcion.numero_sorteo, evento)

  const cronograma = cronogramaDeInscripcion(evento, inscripcion)

  // Plantilla según la modalidad: pago declarado usa la propia (con el aviso de
  // verificación de transferencia); preinscripción usa la suya. Si el campo del
  // caso está vacío, cae al recibo branded por defecto.
  //
  // Una inscripción CONFIRMADA también las ignora, por el mismo motivo que el
  // registro sin costo: las dos plantillas propias que existen están redactadas
  // para un trámite pendiente (pagá / vamos a verificar), ninguna sirve para
  // quien ya está confirmado, y además el HTML propio reemplaza el cuerpo
  // entero — se llevaría puesta la entrada con el QR, que es lo único que la
  // persona necesita en la puerta.
  const esPago = inscripcion.modalidad === 'pago_transferencia'
  const sinPlantillaPropia = registroSinCosto || confirmada
  const asuntoTpl = sinPlantillaPropia ? null : esPago ? cfg.mail_acuse_pago_asunto : cfg.mail_acuse_asunto
  const htmlTpl = sinPlantillaPropia ? null : esPago ? cfg.mail_acuse_pago_html : cfg.mail_acuse_html

  // Link al registro de pago: sólo tiene sentido en la preinscripción con pago
  // pendiente y sólo si el form público lo ofrece (misma condición que
  // EventoForm/RegistrarPago: transferencia habilitada y datos de depósito
  // cargados). En un registro sin costo no hay pago que registrar.
  // Con 86_ es el link ÚNICO de esta inscripción (/d/): no pide la cédula y,
  // cuando el desktop crea el link personal /i/, lleva ahí.
  const urlPago =
    !esPago && !registroSinCosto && origen && cfg.permitir_pago_transferencia && datosDeposito
      ? inscripcion.token_pago ? `${origen}/d/${inscripcion.token_pago}` : `${origen}/e/${evento.slug}?pago=1`
      : null

  const data: ReciboEventoEmailData = {
    empresa,
    eventoNombre: evento.nombre,
    eventoFecha: evento.fecha_inicio,
    eventoFechaFin: evento.fecha_fin,
    socioNombre: `${nombre} ${apellido}`.trim(),
    socioDocumento: documento,
    categoriaNombre: inscripcion.categoria_nombre,
    tipoParticipante: inscripcion.tipo_participante,
    importe: Number(inscripcion.importe),
    llevaTransporte: !!inscripcion.lleva_transporte,
    transporteImporte: Number(inscripcion.transporte_importe),
    llevaAlimentacion: !!inscripcion.lleva_alimentacion,
    alimentacionImporte: Number(inscripcion.alimentacion_importe),
    alimentacionTipo: inscripcion.alimentacion_tipo,
    cronograma,
    otrosConceptos: (Array.isArray(inscripcion.items) ? inscripcion.items : []).map(it => ({
      nombre: String(it?.nombre || 'Concepto'), cantidad: Math.max(1, Number(it?.cantidad) || 1),
      opcion: it?.opcion ?? null, importe: Number(it?.importe) || 0, cuotas: Number(it?.cuotas) || null,
    })),
    total,
    monedaCodigo: inscripcion.moneda_codigo,
    monedaSimbolo,
    modalidad: inscripcion.modalidad,
    registroSinCosto,
    precioADefinir,
    soloSorteo,
    confirmada,
    entrada,
    datosDeposito,
    numero: inscripcion.numero,
    numeroSorteo,
    urlPago,
    referenciaDeclarada: inscripcion.referencia_transferencia,
    cambios,
    // Presentación única (88_): lo adjuntado es definitivo, el acuse no ofrece
    // el link /r/ (ni el recuadro "Documentación" ni {link_documentacion}).
    documentacion: documentacion && origen && !presentacionUnicaDe(evento)
      ? { url: `${origen}/r/${documentacion.token}`, pendientes: documentacion.pendientes, pide_documentos: documentacion.pide_documentos !== false }
      : null,
    postulacion: postulacionDe(evento),
  }

  // Plantilla propia del evento (si la cargaron en /configuracion/eventos).
  // El asunto es texto plano; el cuerpo es HTML (variables escapadas y saneado).
  const varsTexto: Record<string, string> = {
    nombre: `${nombre} ${apellido}`.trim(),
    evento: evento.nombre,
    numero: inscripcion.numero ?? '',
    // Vacío si no participa del sorteo: una plantilla propia que use
    // {numero_sorteo} en un evento sin sorteo no muestra nada, no "null".
    numero_sorteo: numeroSorteo ?? '',
    total: precioADefinir ? 'a informar por la organización' : `${monedaSimbolo} ${total.toFixed(2)}`,
    // Pago por depósito (docs/eventos-pago-por-deposito-propuesta.md, fase 1):
    // la referencia a escribir en el depósito, la cuenta y lo que hay que
    // depositar primero (lo de contado o, si todo va en cuotas, la primera).
    referencia: inscripcion.numero ?? '',
    datos_deposito: datosDeposito ?? '',
    importe_a_pagar: importeAPagarTexto(data),
    link_documentacion: data.documentacion?.url ?? '',
  }
  const varsHtml = Object.fromEntries(
    Object.entries(varsTexto).map(([k, v]) => [k, escapeHtml(v)]),
  )
  // La cuenta se escribe en varias líneas en el desktop: en HTML van con <br>.
  varsHtml.datos_deposito = escapeHtml(datosDeposito ?? '').replace(/\r\n?/g, '\n').trim().replace(/\n/g, '<br>')

  return {
    override: {
      asunto: asuntoTpl ? aplicarVariables(asuntoTpl, varsTexto) : null,
      html: htmlTpl ? sanitizeHtml(aplicarVariables(htmlTpl, varsHtml)) : null,
      // Una plantilla propia de preinscripción que no trae {datos_deposito}
      // (las de ejemplo guardadas antes de la fase 1 decían "coordiná el pago")
      // se queda sin cuenta ni referencia: el mailer le agrega el recuadro
      // "Cómo pagar" al final. Sólo sale si hay un pago que pedir.
      anexarComoPagar: !!htmlTpl && !esPago && !htmlTpl.includes('{datos_deposito}'),
    },
    data,
  }
}

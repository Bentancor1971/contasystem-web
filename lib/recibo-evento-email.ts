/**
 * Recibo de inscripción a evento para email — MISMO formato/tipo que los
 * recibos que envía el desktop (contasystem-desktop email-templates.ts:
 * baseLayout + generarReciboEventoHTML). Portado al web para que el acuse
 * inmediato tenga la misma identidad visual que el recibo formal.
 *
 * Branding por defecto (coincide con el de A.T.R.I.: #230d66 / #e57c15 /
 * #0892d9, sin logo). Si en el futuro se sincroniza el branding por empresa,
 * pasar un `branding` parcial.
 *
 * HTML email-safe: tablas + estilos inline.
 */

import { etiquetaCuotas } from './eventos-conceptos'

export type ModalidadInscripcion = 'reserva' | 'pago_transferencia'

export interface CambioDato {
  campo: string
  anterior: string
  nuevo: string
}

export interface BrandingConfig {
  logo_url: string | null
  color_primary: string
  color_accent: string
  color_secondary: string
  footer_text: string | null
  mostrar_documento: boolean
}

const DEFAULT_BRANDING: BrandingConfig = {
  logo_url: null,
  color_primary: '#230d66',
  color_accent: '#e57c15',
  color_secondary: '#0892d9',
  footer_text: null,
  mostrar_documento: false,
}

export interface DatoEmpresa {
  nombre: string
  razon_social?: string | null
  rut?: string | null
  direccion?: string | null
  telefono?: string | null
  email?: string | null
  pagina_web?: string | null
}

/**
 * Entrada al evento tal como se la muestra el recibo. La emite el desktop junto
 * con el recibo de cobro; la web sólo la reenvía (ver buscarEntradaEmitida).
 */
export interface EntradaRecibo {
  /** Link a /a/{token}: la pantalla pública que redibuja el QR. */
  url: string
  /** Número de RECIBO del desktop ('RC-042'), o null si la entrada no tiene. */
  reciboNumero: string | null
  /**
   * `cid` del PNG adjunto con el QR. null = se manda sólo el link (no se pudo
   * generar la imagen). El mail nunca queda sin salida: el link siempre está.
   */
  cidQr: string | null
}

export interface ReciboEventoEmailData {
  empresa: DatoEmpresa
  eventoNombre: string
  eventoFecha: string | null // ISO
  /**
   * Cierre del evento (ISO). Sólo se usa en el modo `soloSorteo`, donde
   * `eventoFecha`–`eventoFechaFin` es el período en que se reciben registros:
   * ahí el recibo muestra el rango, porque la fecha de inicio sola es el día
   * que se abrió el formulario y no le dice nada a quien se anota.
   */
  eventoFechaFin?: string | null
  socioNombre: string
  socioDocumento: string
  categoriaNombre: string | null
  tipoParticipante: 'socio' | 'no_socio'
  importe: number
  /**
   * Reservó transporte / alimentación. Se pasa aparte del importe porque el
   * extra puede ser SIN COSTO (importe 0) y hay que mostrarlo igual: es lo que
   * la persona pidió, no un renglón de plata.
   */
  llevaTransporte?: boolean
  transporteImporte: number
  llevaAlimentacion?: boolean
  alimentacionImporte: number
  alimentacionTipo: string | null
  /**
   * Conceptos agregados que eligió en la tienda (fase 3 de conceptos), cada uno
   * con su importe ya multiplicado por la cantidad. `cuotas` = en cuántas paga.
   */
  otrosConceptos?: { nombre: string; cantidad: number; opcion: string | null; importe: number; cuotas?: number | null }[]
  /**
   * Fase 5: el cronograma de lo que eligió pagar en cuotas (la primera se paga
   * en su vencimiento). Vacío o ausente = todo al contado.
   */
  cronograma?: { concepto: string; numero: number; importe: number; vencimiento: string | null }[]
  total: number
  monedaCodigo: string
  /**
   * Símbolo de la moneda de la inscripción ('$', 'U$S'…), tal como lo cargó el
   * desktop. Si no viene se muestra el código, que también es inequívoco.
   */
  monedaSimbolo?: string | null
  modalidad: ModalidadInscripcion
  /**
   * Registro sin costo: inscripción gratis sin pago posible. Adapta la leyenda
   * (sin importe, sin datos de pago, sin "coordiná el pago") y el asunto. El
   * número de sorteo, si lo hay, se muestra igual. Lo resuelve el caller.
   */
  registroSinCosto?: boolean
  /**
   * Precio a definir (docs/eventos-puente-propuesta.md §1): el total lo informa
   * la organización después. Sin importes ni "importe a pagar"; los datos de
   * depósito y el botón para registrar una transferencia quedan.
   */
  precioADefinir?: boolean
  /**
   * El evento existe sólo para el sorteo (ver `esSoloSorteo`). Manda sobre
   * `registroSinCosto` y sobre `confirmada` en el saludo y el asunto: los dos
   * dicen "te esperamos", y a un sorteo no se va a ningún lado. El número
   * —abajo, en su recuadro— pasa a ser el contenido del mail.
   */
  soloSorteo?: boolean
  /**
   * La organización ya confirmó la inscripción (estado 'importado' del puente).
   * Manda sobre `modalidad`: sin esto, la copia que pide alguien ya confirmado
   * sale con el texto del trámite pendiente —"registrá tu pago", "vamos a
   * verificar la transferencia"— que era verdad el día que se inscribió y ahora
   * es falso. Saca los llamados a pagar y cambia el asunto.
   */
  confirmada?: boolean
  /** Entrada emitida por el desktop, si el evento las usa y ya salió la de esta persona. */
  entrada?: EntradaRecibo | null
  /** Datos de la cuenta donde depositar (texto libre del evento). */
  datosDeposito: string | null
  numero: string | null
  /**
   * Número correlativo del sorteo. null = no participa.
   * OJO: el rango arranca en 0 por defecto, así que 0 es un número VÁLIDO.
   * Chequear siempre `!= null`, nunca por truthiness. Llega ya formateado con
   * los ceros del evento (`formatNumeroSorteo`); el número crudo también sirve.
   */
  numeroSorteo?: number | string | null
  /** Link al formulario público de "registrar mi pago" (sólo preinscripción). */
  urlPago?: string | null
  /** Referencia de transferencia que la persona declaró (modalidad "pago realizado"). */
  referenciaDeclarada?: string | null
  cambios: CambioDato[]
  /**
   * Documentación del evento (87_): el link /r/ de esta inscripción y los
   * documentos obligatorios que dejó para después. null = el evento no pide.
   * pide_documentos=false: el link es sólo por las anotaciones (13/12/2026).
   */
  documentacion?: { url: string; pendientes: string[]; pide_documentos?: boolean } | null
  /**
   * Postulación (88_): en un registro sin costo todavía no confirmado, el
   * saludo y el asunto dicen "postulación" y `texto` reemplaza el "te esperamos".
   */
  postulacion?: { texto: string } | null
}

function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Igual que `esc()`, pero además pasa los saltos de línea a <br>. Hace falta
 * para el texto que se escribe a mano en el desktop: `white-space:pre-line` lo
 * respeta Gmail pero no Outlook, que lo manda todo a un solo párrafo.
 */
function escNl(s: string): string {
  return esc(s).replace(/\r\n?/g, '\n').trim().replace(/\n/g, '<br>')
}

/** `moneda` es lo que precede al número: el símbolo del evento o, si no hay, el código. */
function formatImporte(n: number, moneda: string): string {
  return `${moneda} ${n.toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/**
 * Las cuotas juntas por vencimiento (08/12): lo que se paga cada fecha, con
 * el detalle por concepto. Antes salía una fila por concepto ("Inscripción ·
 * cuota 1", "Transporte · cuota 1") y no se veía cuánto era la cuota. Las sin
 * vencimiento no se juntan entre sí: van por su número.
 */
function cuotasPorVencimiento(cronograma: { concepto: string; numero: number; importe: number; vencimiento: string | null }[]) {
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
  const por = new Map<string, { vencimiento: string | null; importe: number; detalle: { concepto: string; importe: number }[] }>()
  for (const q of cronograma) {
    const k = q.vencimiento ? q.vencimiento.slice(0, 10) : `~${String(q.numero).padStart(4, '0')}`
    const g = por.get(k) ?? { vencimiento: q.vencimiento, importe: 0, detalle: [] }
    g.importe = r2(g.importe + (Number(q.importe) || 0))
    g.detalle.push({ concepto: q.concepto, importe: Number(q.importe) || 0 })
    por.set(k, g)
  }
  return [...por.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g)
}

function fechaCorta(iso: string | null): string {
  return iso ? iso.slice(0, 10).split('-').reverse().join('/') : ''
}

/**
 * Lo primero que tiene que depositar (docs/eventos-pago-por-deposito-propuesta.md
 * fase 1): lo de contado ahora y, si hay cuotas, la primera —todas las del primer
 * vencimiento juntas, que es como las muestra el cronograma—. Sin cronograma
 * todo es "ahora". Es el importe de `{importe_a_pagar}` en las plantillas propias.
 */
export function primerPago(
  total: number,
  cronograma: { numero: number; importe: number; vencimiento: string | null }[] = [],
): { ahora: number; cuota: { importe: number; vencimiento: string | null } | null } {
  const r2 = (n: number) => Math.round(n * 100) / 100
  if (!cronograma.length) return { ahora: r2(total), cuota: null }
  const financiado = cronograma.reduce((s, q) => s + (Number(q.importe) || 0), 0)
  const venc = cronograma.map((q) => q.vencimiento).filter((v): v is string => !!v).sort()[0] ?? null
  const primeras = venc ? cronograma.filter((q) => q.vencimiento === venc) : cronograma.filter((q) => q.numero === 1)
  return {
    ahora: r2(Math.max(0, total - financiado)),
    cuota: { importe: r2(primeras.reduce((s, q) => s + (Number(q.importe) || 0), 0)), vencimiento: venc },
  }
}

/**
 * Lo que tiene que pagar primero, en texto: lo de contado si hay, si no la
 * primera cuota. '' con precio a definir. Es `{importe_a_pagar}`.
 */
export function importeAPagarTexto(d: Pick<ReciboEventoEmailData, 'total' | 'cronograma' | 'monedaCodigo' | 'monedaSimbolo' | 'precioADefinir'>): string {
  if (d.precioADefinir) return ''
  const M = d.monedaSimbolo?.trim() || d.monedaCodigo
  const p = primerPago(d.total, d.cronograma || [])
  if (p.ahora > 0 || !p.cuota) return formatImporte(p.ahora, M)
  return `${formatImporte(p.cuota.importe, M)}${p.cuota.vencimiento ? ` (cuota 1, vence el ${fechaCorta(p.cuota.vencimiento)})` : ' (cuota 1)'}`
}

/**
 * ¿El mail le pide un pago a esta persona? Preinscripción con algo que pagar,
 * todavía sin confirmar. Con datos de depósito es el "pago por depósito con
 * referencia"; sin ellos, la preinscripción de siempre (coordina con la
 * organización) con el importe y el número.
 */
function pidePago(d: ReciboEventoEmailData): boolean {
  return d.confirmada !== true && d.modalidad !== 'pago_transferencia' && d.registroSinCosto !== true &&
    !!(d.datosDeposito || d.numero)
}

/**
 * Recuadro "Cómo pagar": la cuenta, lo que hay que depositar primero y la
 * referencia bien grande, con la indicación de escribirla en el depósito. Es lo
 * que permite conciliar el depósito contra la inscripción desde el extracto.
 * Lo usa el recibo por defecto y se agrega al final de una plantilla propia que
 * no lo incluye (ver `comoPagarParaPlantilla`). '' si no hay pago que pedir.
 */
function tablaComoPagar(d: ReciboEventoEmailData, C: ReturnType<typeof getColors>): string {
  if (!pidePago(d)) return ''
  const M = d.monedaSimbolo?.trim() || d.monedaCodigo
  const aDefinir = d.precioADefinir === true
  const cronograma = d.cronograma || []
  const conCuotas = cronograma.length > 0 && !aDefinir
  const p = primerPago(d.total, cronograma)
  const fila = (label: string, valor: string, gris = false) =>
    `<tr${gris ? ' style="background-color:#fafafa;"' : ''}><td style="padding:10px 16px;font-size:13px;color:#94949b;width:170px;">${label}</td><td style="padding:10px 16px;font-size:15px;color:${C.grayText};font-weight:bold;">${valor}</td></tr>`
  const importes = aDefinir
    ? ''
    : !conCuotas
      ? fila(d.datosDeposito ? 'Importe a depositar' : 'Importe a pagar', formatImporte(d.total, M), true)
      : [
          p.ahora > 0 ? fila('A pagar ahora', formatImporte(p.ahora, M), true) : '',
          p.cuota ? fila('Primera cuota', `${formatImporte(p.cuota.importe, M)}${p.cuota.vencimiento ? ` <span style="font-weight:normal;font-size:13px;">· vence el ${fechaCorta(p.cuota.vencimiento)}</span>` : ''}`) : '',
        ].join('')
  const indicacion = d.datosDeposito
    ? `Escribila en el <strong>concepto o la referencia del depósito</strong>: así identificamos tu pago.${conCuotas ? ' Usá la misma en cada cuota.' : ''}`
    : 'Mencionala al coordinar el pago con la organización.'
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${C.primary};border-radius:8px;overflow:hidden;">
                <tr style="background-color:${C.primary};"><td colspan="2" style="padding:10px 16px;color:${C.white};font-size:15px;font-weight:bold;">Cómo pagar</td></tr>
                ${d.datosDeposito ? `<tr><td colspan="2" style="padding:12px 16px 2px;font-size:13px;color:#94949b;">Depositá o transferí a esta cuenta:</td></tr>
                <tr><td colspan="2" style="padding:2px 16px 12px;font-size:14px;color:${C.grayText};line-height:20px;">${escNl(d.datosDeposito)}</td></tr>` : ''}
                ${importes}
                ${d.numero ? `<tr><td colspan="2" style="padding:16px;text-align:center;border-top:1px solid ${C.grayLight};">
                  <p style="margin:0;font-size:12px;color:#94949b;text-transform:uppercase;letter-spacing:1px;">Tu referencia</p>
                  <p style="margin:6px 0 0;font-size:30px;font-weight:bold;color:${C.accent};font-family:Consolas,Menlo,monospace;letter-spacing:2px;">${esc(d.numero)}</p>
                  <p style="margin:8px 0 0;font-size:13px;color:${C.grayText};">${indicacion}</p>
                </td></tr>` : ''}
              </table>`
}

/** Las mismas indicaciones de `tablaComoPagar`, en texto plano. */
function lineasComoPagar(d: ReciboEventoEmailData): string[] {
  if (!pidePago(d)) return []
  const M = d.monedaSimbolo?.trim() || d.monedaCodigo
  const aDefinir = d.precioADefinir === true
  const cronograma = d.cronograma || []
  const conCuotas = cronograma.length > 0 && !aDefinir
  const p = primerPago(d.total, cronograma)
  const out = ['', 'CÓMO PAGAR']
  if (d.datosDeposito) out.push('Depositá o transferí a esta cuenta:', d.datosDeposito)
  if (!aDefinir) {
    if (!conCuotas) out.push(`${d.datosDeposito ? 'Importe a depositar' : 'Importe a pagar'}: ${formatImporte(d.total, M)}`)
    else {
      if (p.ahora > 0) out.push(`A pagar ahora: ${formatImporte(p.ahora, M)}`)
      if (p.cuota) out.push(`Primera cuota: ${formatImporte(p.cuota.importe, M)}${p.cuota.vencimiento ? ` · vence el ${fechaCorta(p.cuota.vencimiento)}` : ''}`)
    }
  }
  if (d.numero) {
    out.push(`Tu referencia: ${d.numero}`)
    out.push(d.datosDeposito
      ? `Escribila en el concepto o la referencia del depósito: así identificamos tu pago.${conCuotas ? ' Usá la misma en cada cuota.' : ''}`
      : 'Mencionala al coordinar el pago con la organización.')
  }
  if (d.urlPago) out.push('', `Después de depositar, avisanos acá: ${d.urlPago}`)
  return out
}

/**
 * Para una plantilla propia de preinscripción que no trae los datos del pago:
 * el recuadro "Cómo pagar" listo para pegar al final. Una plantilla propia
 * reemplaza el cuerpo entero, y sin esto la persona se quedaba sin saber a qué
 * cuenta depositar ni qué referencia escribir (las plantillas de ejemplo que se
 * guardaron antes de la fase 1 decían "coordiná el pago"). '' si no hay pago
 * que pedir.
 */
/** Recuadro "Documentación": el link /r/ y lo que falta. */
function bloqueDocumentacion(d: ReciboEventoEmailData, C: ReturnType<typeof getColors>): string {
  const doc = d.documentacion
  if (!doc) return ''
  if (doc.pide_documentos === false) {
    return `
              <div style="padding:14px 16px;background-color:#f0f9ff;border-left:3px solid ${C.secondary};border-radius:0 4px 4px 0;">
                <p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:${C.grayText};">Tu inscripción</p>
                <p style="margin:0 0 8px;font-size:13px;color:${C.grayText};">En este link podés ver lo que nos contaste, corregirlo mientras la inscripción esté abierta y leer las novedades que te dejemos:</p>
                <a href="${esc(doc.url)}" target="_blank" style="display:inline-block;padding:10px 20px;font-size:14px;font-weight:bold;color:${C.white};background-color:${C.primary};border-radius:6px;text-decoration:none;">Ver mi inscripción</a>
                <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Si el botón no funciona, copiá este enlace: <a href="${esc(doc.url)}" style="color:${C.secondary};">${esc(doc.url)}</a></p>
              </div>`
  }
  const falta = doc.pendientes.length > 0
  return `
              <div style="padding:14px 16px;background-color:${falta ? '#fffbeb' : '#f0f9ff'};border-left:3px solid ${falta ? C.accent : C.secondary};border-radius:0 4px 4px 0;">
                <p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:${C.grayText};">Documentación</p>
                ${falta
                  ? `<p style="margin:0 0 6px;font-size:13px;color:${C.grayText};">Todavía falta que nos envíes:</p><ul style="margin:0 0 8px 18px;padding:0;font-size:13px;color:${C.grayText};">${doc.pendientes.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
                  : `<p style="margin:0 0 8px;font-size:13px;color:${C.grayText};">Recibimos lo que adjuntaste; lo vamos a revisar.</p>`}
                <p style="margin:0 0 8px;font-size:13px;color:${C.grayText};">En este link podés subir lo que falte y ver cómo quedó cada documento:</p>
                <a href="${esc(doc.url)}" target="_blank" style="display:inline-block;padding:10px 20px;font-size:14px;font-weight:bold;color:${C.white};background-color:${C.primary};border-radius:6px;text-decoration:none;">Mi documentación</a>
                <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Si el botón no funciona, copiá este enlace: <a href="${esc(doc.url)}" style="color:${C.secondary};">${esc(doc.url)}</a></p>
              </div>`
}

/** Para una plantilla propia: el recuadro de documentación al final, si la plantilla no trae el link. */
export function documentacionParaPlantilla(d: ReciboEventoEmailData, html: string, branding?: Partial<BrandingConfig>): string {
  if (!d.documentacion || html.includes(d.documentacion.url)) return ''
  const bloque = bloqueDocumentacion(d, getColors({ ...DEFAULT_BRANDING, ...branding }))
  return `<div style="margin:20px 0 0;max-width:600px;font-family:Arial,Helvetica,sans-serif;">${bloque}</div>`
}

export function comoPagarParaPlantilla(d: ReciboEventoEmailData, branding?: Partial<BrandingConfig>): string {
  const tabla = tablaComoPagar(d, getColors({ ...DEFAULT_BRANDING, ...branding }))
  return tabla ? `<div style="margin:20px 0 0;max-width:600px;font-family:Arial,Helvetica,sans-serif;">${tabla}</div>` : ''
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

function fechaLarga(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${d} de ${MESES[m - 1]} de ${y}`
}

/**
 * Período "del X al Y", sin repetir lo que las dos puntas comparten. Devuelve
 * '' si no hay dos fechas distintas: ahí el recibo cae a la fecha sola.
 */
function fechaPeriodo(desdeIso: string | null, hastaIso: string | null): string {
  if (!desdeIso || !hastaIso || desdeIso >= hastaIso) return ''
  const [y1, m1, d1] = desdeIso.split('-').map(Number)
  const [y2, m2, d2] = hastaIso.split('-').map(Number)
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return ''
  if (y1 !== y2) return `del ${d1} de ${MESES[m1 - 1]} de ${y1} al ${d2} de ${MESES[m2 - 1]} de ${y2}`
  if (m1 !== m2) return `del ${d1} de ${MESES[m1 - 1]} al ${d2} de ${MESES[m2 - 1]} de ${y2}`
  return `del ${d1} al ${d2} de ${MESES[m2 - 1]} de ${y2}`
}

function getColors(b: BrandingConfig) {
  return {
    primary: b.color_primary,
    accent: b.color_accent,
    secondary: b.color_secondary,
    grayText: '#656464',
    grayLight: '#d9d9d9',
    white: '#ffffff',
  }
}

function baseLayout(empresa: DatoEmpresa, contenido: string, b: BrandingConfig): string {
  const C = getColors(b)
  const logoHtml = b.logo_url
    ? `<img src="${esc(b.logo_url)}" alt="${esc(empresa.nombre)}" width="180" style="display:block;margin:0 auto 8px;max-width:180px;height:auto;" />`
    : ''
  const razon = empresa.razon_social || empresa.nombre
  const headerContent = `${logoHtml}<p style="margin:0;font-size:22px;font-weight:bold;color:${C.white};letter-spacing:1px;">${esc(empresa.nombre)}</p>${razon && razon !== empresa.nombre ? `<p style="margin:4px 0 0;font-size:13px;color:rgba(255,255,255,0.8);">${esc(razon)}</p>` : ''}`
  const footerExtra = b.footer_text
    ? `<tr><td style="padding:8px 32px 0;text-align:center;font-size:12px;color:rgba(255,255,255,0.7);">${esc(b.footer_text)}</td></tr>`
    : ''
  const contactoParts: string[] = []
  if (empresa.telefono) contactoParts.push(`Tel: ${esc(empresa.telefono)}`)
  if (empresa.email) contactoParts.push(`<a href="mailto:${esc(empresa.email)}" style="color:${C.white};text-decoration:none;">${esc(empresa.email)}</a>`)

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Recibo de inscripción</title></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;">
    <tr><td align="center" style="padding:24px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:${C.white};border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background-color:${C.primary};padding:24px 32px;text-align:center;">${headerContent}</td></tr>
        <tr><td style="background-color:${C.accent};height:4px;font-size:0;line-height:0;">&nbsp;</td></tr>
        ${contenido}
        <tr>
          <td style="background-color:${C.primary};padding:20px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr><td style="color:${C.white};font-size:13px;line-height:20px;text-align:center;">
                <strong>${esc(razon)}</strong>${empresa.rut ? `<br/>RUT: ${esc(empresa.rut)}` : ''}
                ${empresa.direccion ? `<br/>${esc(empresa.direccion)}` : ''}
                ${contactoParts.length ? `<br/>${contactoParts.join(' | ')}` : ''}
                ${empresa.pagina_web ? `<br/><a href="${esc(empresa.pagina_web)}" target="_blank" style="color:${C.white};text-decoration:underline;font-weight:bold;">${esc(empresa.pagina_web.replace(/^https?:\/\//, ''))}</a>` : ''}
              </td></tr>
              ${footerExtra}
            </table>
          </td>
        </tr>
        <tr><td style="padding:12px 32px;text-align:center;font-size:11px;color:#94949b;">${esc(empresa.nombre)} · Acuse automático de inscripción</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`
}

export function renderReciboEventoEmail(
  d: ReciboEventoEmailData,
  branding?: Partial<BrandingConfig>,
): { subject: string; html: string; text: string } {
  const b = { ...DEFAULT_BRANDING, ...branding }
  const C = getColors(b)
  // Con qué se rotulan los importes. Todos los de este recibo están en la misma
  // moneda —la de la inscripción—, así que se resuelve una sola vez.
  const M = d.monedaSimbolo?.trim() || d.monedaCodigo
  const registroSinCosto = d.registroSinCosto === true
  const aDefinir = d.precioADefinir === true
  const soloSorteo = d.soloSorteo === true
  const esTransferencia = d.modalidad === 'pago_transferencia'
  // Pago por depósito con referencia (docs/eventos-pago-por-deposito-propuesta.md):
  // preinscripción con cuenta publicada. El saludo ya dice qué hacer, y el
  // recuadro "Cómo pagar" va arriba de todo.
  const porDeposito = pidePago(d) && !!d.datosDeposito
  const conRef = (html: boolean) => d.numero ? ` ${html ? `<strong>${esc(d.numero)}</strong>` : d.numero}` : ''
  const saludoDeposito = (html: boolean) => aDefinir
    ? `Tu preinscripción quedó registrada. El costo te lo informa la organización; cuando deposites, escribí tu referencia${conRef(html)} en el concepto del depósito.`
    : `Tu inscripción quedó registrada. Para confirmar tu lugar, depositá o transferí a la cuenta que figura abajo y escribí tu referencia${conRef(html)} en el concepto del depósito.`
  const saludoPreinscripcion = aDefinir
    ? `Tu preinscripción quedó registrada. El costo te lo informa la organización; cuando hagas un pago, registralo en${d.urlPago ? ':' : ' el formulario de inscripción del evento.'}`
    : `Tu preinscripción quedó registrada. Recuerda realizar el pago correspondiente y registrar el mismo en${d.urlPago ? ':' : ' el formulario de inscripción del evento.'}`
  const etiquetaReserva = porDeposito && !aDefinir ? 'Pago por depósito (pendiente)' : 'Preinscripción (pago después)'
  const comoPagar = tablaComoPagar(d, C)
  // Solo sorteo: la fila de fecha pasa a ser el período de registro (ver
  // `eventoFechaFin`). Sin período cargado se muestra la fecha sola, como siempre.
  const periodoRegistro = soloSorteo ? fechaPeriodo(d.eventoFecha, d.eventoFechaFin ?? null) : ''
  const fechaEtiqueta = periodoRegistro ? 'Registros' : 'Fecha'
  const fecha = periodoRegistro || fechaLarga(d.eventoFecha)
  // El 0 es un número de sorteo válido (el rango arranca ahí por defecto).
  const tieneSorteo = d.numeroSorteo != null
  // Ya confirmada: no hay trámite pendiente que reclamarle a nadie. Apaga los
  // dos bloques de pago y el botón de "registrar mi pago".
  const confirmada = d.confirmada === true
  // Postulación (88_): sólo en el registro sin costo que espera la decisión.
  const postulacion = !soloSorteo && !confirmada && registroSinCosto && d.postulacion ? d.postulacion : null
  const etiquetaNumero = postulacion ? 'N.º de postulación' : 'N.º de inscripción'
  const modalidadSinCosto = postulacion ? 'Postulación' : 'Registro sin costo'
  const entrada = d.entrada ?? null
  // El importe de la inscripción va en su propia fila, como los demás
  // conceptos: el total de arriba tiene que poder rearmarse sumando las filas.
  const conImporteInscripcion = !registroSinCosto && !aDefinir && Number(d.importe) > 0
  // Las cuotas por vencimiento (08/12): cuánto es cada una, y debajo del
  // importe total "2 cuotas de $ 3.300" (con lo de contado, si hay).
  const gruposCuotas = aDefinir ? [] : cuotasPorVencimiento(d.cronograma || [])
  const variosConceptosCuotas = new Set((d.cronograma || []).map((q) => q.concepto)).size > 1
  const contadoAhora = primerPago(d.total, d.cronograma || []).ahora
  const resumenCuotas = gruposCuotas.length
    ? `${contadoAhora > 0 ? `${formatImporte(contadoAhora, M)} al contado y ` : ''}${etiquetaCuotas(gruposCuotas.map((g) => g.importe), (n) => formatImporte(n, M))}`
    : ''

  const contenido = `
          <!-- Saludo -->
          <tr>
            <td style="padding:28px 32px 8px;">
              <p style="margin:0;font-size:16px;color:${C.grayText};">Hola, <strong style="color:${C.primary};">${esc(d.socioNombre)}</strong></p>
              <p style="margin:8px 0 0;font-size:14px;color:${C.grayText};">${soloSorteo
                ? (tieneSorteo
                  ? 'Registro confirmado para el sorteo.'
                  : 'Tu registro quedó guardado.')
                : confirmada
                ? `Tu inscripción está confirmada. No tenés que hacer nada más; te esperamos.${entrada ? ' Abajo va tu entrada al evento.' : ''}`
                : postulacion
                ? `Recibimos tu postulación a <strong>${esc(d.eventoNombre)}</strong>. ${esc(postulacion.texto)}`
                : registroSinCosto
                ? 'Tu inscripción quedó registrada. No tenés que hacer nada más; te esperamos. Próximamente recibirás confirmación definitiva.'
                : esTransferencia
                ? 'Recibimos tu inscripción y tu declaración de pago. Vamos a verificar la transferencia y te enviaremos recibo con la confirmación definitiva.'
                : porDeposito
                ? saludoDeposito(true)
                : saludoPreinscripcion}</p>
            </td>
          </tr>

          ${comoPagar ? `
          <!-- Cómo pagar: cuenta, importe y referencia para escribir en el
               depósito (docs/eventos-pago-por-deposito-propuesta.md). Arriba de
               todo porque es lo único que la persona tiene que hacer. -->
          <tr>
            <td style="padding:16px 32px 4px;">
              ${comoPagar}
            </td>
          </tr>` : ''}

          ${entrada ? `
          <!-- Entrada al evento: es lo más parecido al recibo formal que la web
               puede reenviar, y lo único de este mail que se usa en la puerta.
               Por eso va arriba de todo. El QR viaja adjunto (cid) porque Gmail
               no muestra SVG inline ni data: URIs; el link es el respaldo para
               quien tenga las imágenes bloqueadas. -->
          <tr>
            <td style="padding:20px 32px 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${C.primary};border-radius:8px;overflow:hidden;">
                <tr style="background-color:${C.primary};"><td style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Tu entrada al evento</td></tr>
                <tr>
                  <td style="padding:20px 16px;text-align:center;">
                    ${entrada.cidQr ? `<img src="cid:${esc(entrada.cidQr)}" alt="Código QR de tu entrada" width="200" style="display:block;margin:0 auto 12px;width:200px;max-width:100%;height:auto;border:0;" />` : ''}
                    <p style="margin:0;font-size:13px;color:${C.grayText};">Mostrá este código en la puerta. Lo escanea la organización al ingresar.</p>
                    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px auto 0;">
                      <tr><td style="background-color:${C.accent};border-radius:6px;">
                        <a href="${esc(entrada.url)}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:bold;color:${C.white};text-decoration:none;">Ver mi entrada</a>
                      </td></tr>
                    </table>
                    <p style="margin:10px 0 0;font-size:12px;color:#94949b;">Si no ves el código, abrí este enlace: <a href="${esc(entrada.url)}" style="color:${C.secondary};">${esc(entrada.url)}</a></p>
                  </td>
                </tr>
                ${entrada.reciboNumero ? `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;text-align:center;font-size:13px;color:${C.grayText};">Recibo N.º <strong>${esc(entrada.reciboNumero)}</strong></td></tr>` : ''}
              </table>
            </td>
          </tr>` : ''}

          ${!confirmada && !esTransferencia && !registroSinCosto && d.urlPago ? `
          <!-- Botón: registrar el pago -->
          <tr>
            <td style="padding:12px 32px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background-color:${C.accent};border-radius:6px;">
                    <a href="${esc(d.urlPago)}" target="_blank" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:bold;color:${C.white};text-decoration:none;">Registrar mi pago</a>
                  </td>
                </tr>
              </table>
              <p style="margin:8px 0 0;font-size:12px;color:#94949b;">${porDeposito ? 'Después de depositar, avisanos con este botón para que lo verifiquemos más rápido. ' : ''}Si el botón no funciona, copiá este enlace: <a href="${esc(d.urlPago)}" style="color:${C.secondary};">${esc(d.urlPago)}</a></p>
            </td>
          </tr>` : ''}

          ${!registroSinCosto && !aDefinir ? `
          <!-- Monto destacado -->
          <tr>
            <td style="padding:20px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.primary};border-radius:8px;">
                <tr><td style="padding:24px;text-align:center;">
                  <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.8);text-transform:uppercase;letter-spacing:1px;">Importe total</p>
                  <p style="margin:8px 0 0;font-size:32px;font-weight:bold;color:${C.white};">${formatImporte(d.total, M)}</p>
                  ${gruposCuotas.length ? `<p style="margin:8px 0 0;font-size:15px;color:${C.white};">${esc(resumenCuotas)}</p>` : ''}
                </td></tr>
              </table>
            </td>
          </tr>` : ''}

          ${tieneSorteo ? `
          <!-- Número de sorteo: es el dato que la persona tiene que conservar,
               y este mail es el único lugar donde lo recibe. -->
          <tr>
            <td style="padding:0 32px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${C.accent};border-radius:8px;">
                <tr><td style="padding:20px;text-align:center;">
                  <p style="margin:0;font-size:13px;color:#94949b;text-transform:uppercase;letter-spacing:1px;">Tu número para el sorteo</p>
                  <p style="margin:6px 0 0;font-size:40px;font-weight:bold;color:${C.accent};line-height:1.1;">${esc(String(d.numeroSorteo))}</p>
                  <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Guardá este número: es el que participa del sorteo.</p>
                </td></tr>
              </table>
            </td>
          </tr>` : ''}

          <!-- Datos del evento -->
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.grayLight};border-radius:6px;overflow:hidden;">
                <tr style="background-color:${C.accent};"><td colspan="2" style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Evento: ${esc(d.eventoNombre)}</td></tr>
                ${fecha ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;width:160px;">${fechaEtiqueta}</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(fecha)}</td></tr>` : ''}
                <tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Participante</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(d.socioNombre)}</td></tr>
                ${b.mostrar_documento ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Documento</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${esc(d.socioDocumento)}</td></tr>` : ''}
                ${d.categoriaNombre ? `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Categoría</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${esc(d.categoriaNombre)} · ${d.tipoParticipante === 'socio' ? 'Socio' : 'No socio'}</td></tr>` : ''}
                ${conImporteInscripcion ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Inscripción</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${formatImporte(d.importe, M)}</td></tr>` : ''}
                ${d.llevaTransporte || d.transporteImporte > 0 ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Transporte</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${aDefinir ? 'Sí' : d.transporteImporte > 0 ? formatImporte(d.transporteImporte, M) : 'Sí · sin costo'}</td></tr>` : ''}
                ${d.llevaAlimentacion || d.alimentacionTipo || d.alimentacionImporte > 0 ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Alimentación</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${d.alimentacionTipo ? esc(d.alimentacionTipo) : 'Sí'}${d.alimentacionImporte > 0 && !aDefinir ? ` · ${formatImporte(d.alimentacionImporte, M)}` : ''}</td></tr>` : ''}
                ${(d.otrosConceptos || []).map(o => `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">${esc(o.nombre)}</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${o.cantidad > 1 ? `${o.cantidad} · ` : ''}${o.opcion ? `${esc(o.opcion)} · ` : ''}${aDefinir ? 'Sí' : o.importe > 0 ? formatImporte(o.importe, M) : 'sin costo'}${o.cuotas && o.cuotas > 0 ? ` · en ${o.cuotas} cuota${o.cuotas === 1 ? '' : 's'}` : ''}</td></tr>`).join('')}
                <tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Modalidad</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${registroSinCosto ? modalidadSinCosto : esTransferencia ? (confirmada ? 'Pago realizado' : 'Pago realizado (a verificar)') : etiquetaReserva}</td></tr>
                ${confirmada ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Estado</td><td style="padding:10px 16px;font-size:14px;color:#15803d;font-weight:bold;">Confirmada</td></tr>` : ''}
                ${confirmada && esTransferencia && d.referenciaDeclarada ? `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Referencia declarada</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${esc(d.referenciaDeclarada)}</td></tr>` : ''}
                ${(registroSinCosto || confirmada) && d.numero ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">${etiquetaNumero}</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(d.numero)}</td></tr>` : ''}
              </table>
            </td>
          </tr>

          ${(d.cronograma || []).length && !aDefinir ? `
          <!-- Cuotas (fase 5 de conceptos y cuotas) -->
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.grayLight};border-radius:6px;overflow:hidden;">
                <tr style="background-color:${C.accent};"><td colspan="3" style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Tus cuotas: ${esc(etiquetaCuotas(gruposCuotas.map((g) => g.importe), (n) => formatImporte(n, M)))}</td></tr>
                ${gruposCuotas.map((g, i) => `<tr${i % 2 ? ' style="background-color:#fafafa;"' : ''}><td style="padding:8px 16px;font-size:13px;color:${C.grayText};">Cuota ${i + 1}${variosConceptosCuotas ? `<br><span style="font-size:11px;color:#94949b;">${g.detalle.map((x) => `${esc(x.concepto)} ${formatImporte(x.importe, M)}`).join(' · ')}</span>` : ''}</td><td style="padding:8px 16px;font-size:13px;color:${C.grayText};">${g.vencimiento ? esc(fechaCorta(g.vencimiento)) : 'sin vencimiento'}</td><td style="padding:8px 16px;font-size:13px;color:${C.grayText};text-align:right;font-weight:bold;">${formatImporte(g.importe, M)}</td></tr>`).join('')}
                <tr><td colspan="3" style="padding:10px 16px;font-size:12px;color:#94949b;">La primera cuota se paga en su vencimiento. Cuando la organización confirme tu inscripción te llega tu link personal, donde registrás los pagos.</td></tr>
              </table>
            </td>
          </tr>` : ''}

          ${!confirmada && esTransferencia && d.datosDeposito ? `
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.primary};border-radius:6px;overflow:hidden;">
                <tr style="background-color:${C.primary};"><td colspan="2" style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Pago declarado</td></tr>
                <tr><td colspan="2" style="padding:12px 16px;font-size:13px;color:${C.grayText};">${escNl(d.datosDeposito)}</td></tr>
                ${aDefinir ? '' : `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;width:160px;">Importe</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${formatImporte(d.total, M)}</td></tr>`}
                ${d.referenciaDeclarada ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Referencia declarada</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(d.referenciaDeclarada)}</td></tr>` : ''}
              </table>
              <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Vamos a verificar tu transferencia para confirmar la inscripción.</p>
            </td>
          </tr>` : ''}

          ${d.documentacion ? `
          <tr>
            <td style="padding:8px 32px 8px;">${bloqueDocumentacion(d, C)}
            </td>
          </tr>` : ''}

          ${d.cambios.length > 0 ? `
          <tr>
            <td style="padding:8px 32px 8px;">
              <div style="padding:12px 16px;background-color:#fffbeb;border-left:3px solid ${C.accent};border-radius:0 4px 4px 0;">
                <p style="margin:0 0 6px;font-size:13px;font-weight:bold;color:#92400e;">Actualizamos tus datos</p>
                ${d.cambios.map((c) => `<p style="margin:2px 0;font-size:13px;color:#92400e;">${esc(c.campo)}: <span style="text-decoration:line-through;opacity:.7;">${esc(c.anterior || '—')}</span> → <strong>${esc(c.nuevo || '—')}</strong></p>`).join('')}
              </div>
            </td>
          </tr>` : ''}

          <tr><td style="height:16px;"></td></tr>`

  const subject = soloSorteo
    ? `Registro confirmado para el sorteo — ${d.eventoNombre}`
    : confirmada
    ? `Inscripción confirmada — ${d.eventoNombre}`
    : postulacion
    ? `Postulación recibida — ${d.eventoNombre}`
    : registroSinCosto
    ? `Inscripción registrada — ${d.eventoNombre}`
    : esTransferencia
    ? `Inscripción con pago declarado — ${d.eventoNombre}`
    : porDeposito && !aDefinir
    ? `Inscripción registrada: cómo pagar — ${d.eventoNombre}`
    : `Preinscripción — ${d.eventoNombre}`

  const html = baseLayout(d.empresa, contenido, b)

  const lineas: string[] = [
    `${soloSorteo ? 'Registro confirmado para el sorteo' : confirmada ? 'Inscripción confirmada' : postulacion ? 'Postulación recibida' : registroSinCosto ? 'Inscripción registrada' : esTransferencia ? 'Inscripción con pago declarado' : porDeposito && !aDefinir ? 'Inscripción registrada: cómo pagar' : 'Preinscripción'} — ${d.eventoNombre}`,
    '',
    `Hola ${d.socioNombre},`,
    soloSorteo
      ? (tieneSorteo
        ? 'Registro confirmado para el sorteo.'
        : 'Tu registro quedó guardado.')
      : confirmada
      ? `Tu inscripción está confirmada. No tenés que hacer nada más; te esperamos.${entrada ? ' Abajo va tu entrada al evento.' : ''}`
      : postulacion
      ? `Recibimos tu postulación a ${d.eventoNombre}. ${postulacion.texto}`
      : registroSinCosto
      ? 'Tu inscripción quedó registrada. No tenés que hacer nada más; te esperamos. Próximamente recibirás confirmación definitiva.'
      : esTransferencia
      ? 'Recibimos tu inscripción y tu declaración de pago. Vamos a verificar la transferencia y te enviaremos recibo con la confirmación definitiva.'
      : porDeposito
      ? saludoDeposito(false)
      : `${saludoPreinscripcion.replace(/:$/, '')}${d.urlPago ? `:\n${d.urlPago}` : ''}`,
    fecha ? `${fechaEtiqueta}: ${fecha}` : '',
    d.categoriaNombre ? `Categoría: ${d.categoriaNombre} (${d.tipoParticipante === 'socio' ? 'Socio' : 'No socio'})` : '',
    conImporteInscripcion ? `Inscripción: ${formatImporte(d.importe, M)}` : '',
    d.llevaTransporte || d.transporteImporte > 0 ? `Transporte: ${aDefinir ? 'Sí' : d.transporteImporte > 0 ? formatImporte(d.transporteImporte, M) : 'Sí · sin costo'}` : '',
    d.llevaAlimentacion || d.alimentacionTipo || d.alimentacionImporte > 0 ? `Alimentación: ${d.alimentacionTipo || 'Sí'}${d.alimentacionImporte > 0 && !aDefinir ? ` · ${formatImporte(d.alimentacionImporte, M)}` : ''}` : '',
    ...(d.otrosConceptos || []).map(o => `${o.nombre}: ${o.cantidad > 1 ? `${o.cantidad} · ` : ''}${o.opcion ? `${o.opcion} · ` : ''}${aDefinir ? 'Sí' : o.importe > 0 ? formatImporte(o.importe, M) : 'sin costo'}${o.cuotas && o.cuotas > 0 ? ` · en ${o.cuotas} cuota${o.cuotas === 1 ? '' : 's'}` : ''}`),
    `Modalidad: ${registroSinCosto ? modalidadSinCosto : esTransferencia ? (confirmada ? 'Pago realizado' : 'Pago realizado (a verificar)') : etiquetaReserva}`,
    confirmada ? 'Estado: Confirmada' : '',
    registroSinCosto || confirmada ? (d.numero ? `${etiquetaNumero}: ${d.numero}` : '') : '',
    registroSinCosto ? '' : aDefinir ? 'Costo: lo informa la organización' : `Total: ${formatImporte(d.total, M)}${resumenCuotas ? ` (${resumenCuotas})` : ''}`,
  ].filter(Boolean)
  // Cómo pagar va arriba, después del saludo, como en el HTML.
  const pago = lineasComoPagar(d)
  // (filter(Boolean) ya sacó la línea en blanco: título, "Hola", saludo.)
  if (pago.length) lineas.splice(3, 0, ...pago, '')
  if ((d.cronograma || []).length && !aDefinir) {
    lineas.push('', `TUS CUOTAS: ${etiquetaCuotas(gruposCuotas.map((g) => g.importe), (n) => formatImporte(n, M))}`)
    gruposCuotas.forEach((g, i) => {
      lineas.push(`Cuota ${i + 1} · ${g.vencimiento ? fechaCorta(g.vencimiento) : 'sin vencimiento'} · ${formatImporte(g.importe, M)}${variosConceptosCuotas ? ` (${g.detalle.map((x) => `${x.concepto} ${formatImporte(x.importe, M)}`).join(' · ')})` : ''}`)
    })
  }
  if (entrada) {
    lineas.push('', 'TU ENTRADA AL EVENTO')
    if (entrada.reciboNumero) lineas.push(`Recibo N.º ${entrada.reciboNumero}`)
    lineas.push('Mostrá el código QR en la puerta. Si no lo ves en el mail, abrí:', entrada.url)
  }
  if (tieneSorteo) {
    lineas.push('', `TU NÚMERO PARA EL SORTEO: ${d.numeroSorteo}`, 'Guardá este número: es el que participa del sorteo.')
  }
  if (!confirmada && esTransferencia && d.datosDeposito) {
    lineas.push('', 'Pago declarado:', d.datosDeposito)
    if (!aDefinir) lineas.push(`Importe: ${formatImporte(d.total, M)}`)
    if (d.referenciaDeclarada) lineas.push(`Referencia declarada: ${d.referenciaDeclarada}`)
  }
  if (d.documentacion?.pide_documentos === false) {
    lineas.push('', 'TU INSCRIPCIÓN', `Mirá y corregí lo que nos contaste, y leé nuestras novedades, en: ${d.documentacion.url}`)
  } else if (d.documentacion) {
    lineas.push('', 'DOCUMENTACIÓN')
    if (d.documentacion.pendientes.length) lineas.push(`Falta que nos envíes: ${d.documentacion.pendientes.join(', ')}`)
    lineas.push(`Subila y mirá cómo quedó cada documento en: ${d.documentacion.url}`)
  }
  if (d.cambios.length > 0) {
    lineas.push('', 'Actualizamos tus datos:')
    for (const c of d.cambios) lineas.push(`- ${c.campo}: ${c.anterior || '—'} -> ${c.nuevo || '—'}`)
  }
  lineas.push('', `${d.empresa.nombre} · Acuse automático.`)

  return { subject, html, text: lineas.join('\n') }
}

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
  const saludoPreinscripcion = aDefinir
    ? `Tu preinscripción quedó registrada. El costo te lo informa la organización; cuando hagas un pago, registralo en${d.urlPago ? ':' : ' el formulario de inscripción del evento.'}`
    : `Tu preinscripción quedó registrada. Recuerda realizar el pago correspondiente y registrar el mismo en${d.urlPago ? ':' : ' el formulario de inscripción del evento.'}`
  const esTransferencia = d.modalidad === 'pago_transferencia'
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
  const entrada = d.entrada ?? null
  // El importe de la inscripción va en su propia fila, como los demás
  // conceptos: el total de arriba tiene que poder rearmarse sumando las filas.
  const conImporteInscripcion = !registroSinCosto && !aDefinir && Number(d.importe) > 0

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
                : registroSinCosto
                ? 'Tu inscripción quedó registrada. No tenés que hacer nada más; te esperamos. Próximamente recibirás confirmación definitiva.'
                : esTransferencia
                ? 'Recibimos tu inscripción y tu declaración de pago. Vamos a verificar la transferencia y te enviaremos recibo con la confirmación definitiva.'
                : saludoPreinscripcion}</p>
            </td>
          </tr>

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
              <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Si el botón no funciona, copiá este enlace: <a href="${esc(d.urlPago)}" style="color:${C.secondary};">${esc(d.urlPago)}</a></p>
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
                <tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Modalidad</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${registroSinCosto ? 'Registro sin costo' : esTransferencia ? (confirmada ? 'Pago realizado' : 'Pago realizado (a verificar)') : 'Preinscripción (pago después)'}</td></tr>
                ${confirmada ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Estado</td><td style="padding:10px 16px;font-size:14px;color:#15803d;font-weight:bold;">Confirmada</td></tr>` : ''}
                ${confirmada && esTransferencia && d.referenciaDeclarada ? `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;">Referencia declarada</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};">${esc(d.referenciaDeclarada)}</td></tr>` : ''}
                ${(registroSinCosto || confirmada) && d.numero ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">N.º de inscripción</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(d.numero)}</td></tr>` : ''}
              </table>
            </td>
          </tr>

          ${(d.cronograma || []).length && !aDefinir ? `
          <!-- Cuotas (fase 5 de conceptos y cuotas) -->
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.grayLight};border-radius:6px;overflow:hidden;">
                <tr style="background-color:${C.accent};"><td colspan="3" style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Tus cuotas</td></tr>
                ${(d.cronograma || []).map((q, i) => `<tr${i % 2 ? ' style="background-color:#fafafa;"' : ''}><td style="padding:8px 16px;font-size:13px;color:${C.grayText};">${esc(q.concepto)} · cuota ${q.numero}</td><td style="padding:8px 16px;font-size:13px;color:${C.grayText};">${q.vencimiento ? esc(q.vencimiento.split('-').reverse().join('/')) : 'sin vencimiento'}</td><td style="padding:8px 16px;font-size:13px;color:${C.grayText};text-align:right;">${formatImporte(q.importe, M)}</td></tr>`).join('')}
                <tr><td colspan="3" style="padding:10px 16px;font-size:12px;color:#94949b;">La primera cuota se paga en su vencimiento. Cuando la organización confirme tu inscripción te llega tu link personal, donde registrás los pagos.</td></tr>
              </table>
            </td>
          </tr>` : ''}

          ${!confirmada && !esTransferencia && !registroSinCosto && (d.datosDeposito || d.numero) ? `
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.primary};border-radius:6px;overflow:hidden;">
                <tr style="background-color:${C.primary};"><td colspan="2" style="padding:10px 16px;color:${C.white};font-size:14px;font-weight:bold;">Datos para el pago</td></tr>
                ${d.datosDeposito ? `<tr><td colspan="2" style="padding:12px 16px;font-size:13px;color:${C.grayText};">${escNl(d.datosDeposito)}</td></tr>` : ''}
                ${aDefinir ? '' : `<tr style="background-color:#fafafa;"><td style="padding:10px 16px;font-size:13px;color:#94949b;width:180px;">Importe a pagar</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${formatImporte(d.total, M)}</td></tr>`}
                ${d.numero ? `<tr><td style="padding:10px 16px;font-size:13px;color:#94949b;">Referencia de inscripción</td><td style="padding:10px 16px;font-size:14px;color:${C.grayText};font-weight:bold;">${esc(d.numero)}</td></tr>` : ''}
              </table>
              <p style="margin:8px 0 0;font-size:12px;color:#94949b;">Después de transferir, registrá el pago con el botón de arriba para que podamos verificarlo.</p>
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
    : registroSinCosto
    ? `Inscripción registrada — ${d.eventoNombre}`
    : esTransferencia
    ? `Inscripción con pago declarado — ${d.eventoNombre}`
    : `Preinscripción — ${d.eventoNombre}`

  const html = baseLayout(d.empresa, contenido, b)

  const lineas: string[] = [
    `${soloSorteo ? 'Registro confirmado para el sorteo' : confirmada ? 'Inscripción confirmada' : registroSinCosto ? 'Inscripción registrada' : esTransferencia ? 'Inscripción con pago declarado' : 'Preinscripción'} — ${d.eventoNombre}`,
    '',
    `Hola ${d.socioNombre},`,
    soloSorteo
      ? (tieneSorteo
        ? 'Registro confirmado para el sorteo.'
        : 'Tu registro quedó guardado.')
      : confirmada
      ? `Tu inscripción está confirmada. No tenés que hacer nada más; te esperamos.${entrada ? ' Abajo va tu entrada al evento.' : ''}`
      : registroSinCosto
      ? 'Tu inscripción quedó registrada. No tenés que hacer nada más; te esperamos. Próximamente recibirás confirmación definitiva.'
      : esTransferencia
      ? 'Recibimos tu inscripción y tu declaración de pago. Vamos a verificar la transferencia y te enviaremos recibo con la confirmación definitiva.'
      : `${saludoPreinscripcion.replace(/:$/, '')}${d.urlPago ? `:\n${d.urlPago}` : ''}`,
    fecha ? `${fechaEtiqueta}: ${fecha}` : '',
    d.categoriaNombre ? `Categoría: ${d.categoriaNombre} (${d.tipoParticipante === 'socio' ? 'Socio' : 'No socio'})` : '',
    conImporteInscripcion ? `Inscripción: ${formatImporte(d.importe, M)}` : '',
    d.llevaTransporte || d.transporteImporte > 0 ? `Transporte: ${aDefinir ? 'Sí' : d.transporteImporte > 0 ? formatImporte(d.transporteImporte, M) : 'Sí · sin costo'}` : '',
    d.llevaAlimentacion || d.alimentacionTipo || d.alimentacionImporte > 0 ? `Alimentación: ${d.alimentacionTipo || 'Sí'}${d.alimentacionImporte > 0 && !aDefinir ? ` · ${formatImporte(d.alimentacionImporte, M)}` : ''}` : '',
    ...(d.otrosConceptos || []).map(o => `${o.nombre}: ${o.cantidad > 1 ? `${o.cantidad} · ` : ''}${o.opcion ? `${o.opcion} · ` : ''}${aDefinir ? 'Sí' : o.importe > 0 ? formatImporte(o.importe, M) : 'sin costo'}${o.cuotas && o.cuotas > 0 ? ` · en ${o.cuotas} cuota${o.cuotas === 1 ? '' : 's'}` : ''}`),
    `Modalidad: ${registroSinCosto ? 'Registro sin costo' : esTransferencia ? (confirmada ? 'Pago realizado' : 'Pago realizado (a verificar)') : 'Preinscripción (pago después)'}`,
    confirmada ? 'Estado: Confirmada' : '',
    registroSinCosto || confirmada ? (d.numero ? `N.º de inscripción: ${d.numero}` : '') : '',
    registroSinCosto ? '' : aDefinir ? 'Costo: lo informa la organización' : `Total: ${formatImporte(d.total, M)}`,
  ].filter(Boolean)
  if ((d.cronograma || []).length && !aDefinir) {
    lineas.push('', 'TUS CUOTAS')
    for (const q of d.cronograma || []) {
      lineas.push(`${q.concepto} · cuota ${q.numero} · ${q.vencimiento ? q.vencimiento.split('-').reverse().join('/') : 'sin vencimiento'} · ${formatImporte(q.importe, M)}`)
    }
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
  if (!confirmada && !esTransferencia && !registroSinCosto && (d.datosDeposito || d.numero)) {
    lineas.push('', 'Datos para el pago:')
    if (d.datosDeposito) lineas.push(d.datosDeposito)
    if (!aDefinir) lineas.push(`Importe a pagar: ${formatImporte(d.total, M)}`)
    if (d.numero) lineas.push(`Referencia de inscripción: ${d.numero}`)
    if (d.urlPago) lineas.push('', `Registrá tu pago acá: ${d.urlPago}`)
  }
  if (d.cambios.length > 0) {
    lineas.push('', 'Actualizamos tus datos:')
    for (const c of d.cambios) lineas.push(`- ${c.campo}: ${c.anterior || '—'} -> ${c.nuevo || '—'}`)
  }
  lineas.push('', `${d.empresa.nombre} · Acuse automático.`)

  return { subject, html, text: lineas.join('\n') }
}

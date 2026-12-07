/**
 * Plantillas de ejemplo para /configuracion/eventos.
 *
 * Antes vivían como `placeholder` de los campos (texto fantasma, no editable).
 * Ahora se cargan como valor inicial cuando el evento todavía no tiene nada
 * guardado: quedan a la vista, sirven de referencia y se pueden editar.
 *
 * Ojo con las variables: sólo los mails las interpolan ({nombre} {evento}
 * {numero} {numero_sorteo} {total}, y desde la fase 1 del pago por depósito
 * {referencia} {datos_deposito} {importe_a_pagar}). El encabezado/pie de la página pública y el certificado se
 * sanean y se insertan tal cual, así que ahí una llave sale literal.
 */

import type { EventoWebConfig } from '@/lib/eventos-types'

/** Todos los campos de texto/HTML de la config. */
type CampoTexto = {
  [K in keyof EventoWebConfig]: EventoWebConfig[K] extends string | null ? K : never
}[keyof EventoWebConfig]

/**
 * Campos que arrancan con un ejemplo cargado.
 *
 * Las leyendas del formulario quedan FUERA a propósito: su valor por defecto se
 * decide en runtime según el evento sea con costo o sin costo, así que
 * precargarlas acá haría que al guardar quedara un texto fijo y se perdiera esa
 * adaptación. En la pantalla se muestran vacías, con el default como placeholder.
 */
export type CampoPlantilla = Exclude<
  CampoTexto,
  'leyenda_socio' | 'leyenda_no_socio' | 'leyenda_datos_ficha' | 'leyenda_sorteo'
>

export const PLANTILLAS_EJEMPLO: Record<CampoPlantilla, string> = {
  // El encabezado de ejemplo es invitación de punta a punta —"te esperamos",
  // "completá el formulario", "el cupo es limitado"—, así que va marcado entero:
  // arriba del cartel de inscripciones cerradas no hay una sola frase que siga
  // siendo cierta.
  pagina_html_encabezado: `<p data-solo-abierto>Te esperamos en esta nueva edición. Completá el formulario con tu cédula
y en un minuto quedás inscripto.</p>
<p data-solo-abierto><strong>Importante:</strong> el cupo es limitado y se asigna por orden de inscripción.</p>`,

  // El párrafo de la confirmación va marcado: con las inscripciones cerradas se
  // recorta solo (ver MARCA_SOLO_ABIERTO en lib/sanitize-html). El del contacto
  // no, porque ahí es cuando más falta hace.
  pagina_html_pie: `<p>Por consultas escribinos a <a href="mailto:contacto@ejemplo.com">contacto@ejemplo.com</a>.</p>
<p data-solo-abierto>Vas a recibir la confirmación por correo. Si no te llega, revisá la carpeta de spam.</p>`,

  mail_acuse_asunto: 'Preinscripción registrada — {evento}',

  // Pago por depósito con referencia (docs/eventos-pago-por-deposito-propuesta.md):
  // la cuenta, lo que hay que depositar y la referencia para el concepto.
  mail_acuse_html: `<p>Hola {nombre},</p>
<p>Registramos tu inscripción a <strong>{evento}</strong>.</p>
<p>Para confirmar tu lugar, depositá o transferí <strong>{importe_a_pagar}</strong>
a esta cuenta:</p>
<p>{datos_deposito}</p>
<p>En el concepto o la referencia del depósito escribí <strong>{referencia}</strong>:
así identificamos tu pago.</p>
<p>¡Gracias y nos vemos pronto!</p>`,

  mail_acuse_pago_asunto: 'Inscripción con pago declarado — {evento}',

  mail_acuse_pago_html: `<p>Hola {nombre},</p>
<p>Recibimos tu inscripción a <strong>{evento}</strong> con el número
<strong>{numero}</strong> y la declaración de tu transferencia por
<strong>{total}</strong>.</p>
<p>Vamos a verificar el pago con el banco. Cuando esté confirmado, tu inscripción
queda cerrada y no tenés que hacer nada más.</p>
<p>¡Gracias!</p>`,

  certificado_html: `<p>Este certificado es válido y fue emitido por la organización del evento.</p>
<p>Podés verificar su autenticidad ingresando nuevamente a esta misma dirección.</p>`,
}

/**
 * Config lista para editar: los campos que vienen vacíos arrancan con el
 * ejemplo. Guardar deja el ejemplo como plantilla real del evento; borrar el
 * campo y guardar vuelve al recibo/diseño por defecto.
 */
export function conPlantillasEjemplo(cfg: EventoWebConfig): EventoWebConfig {
  const out = { ...cfg }
  for (const k of Object.keys(PLANTILLAS_EJEMPLO) as CampoPlantilla[]) {
    if (!out[k]?.trim()) out[k] = PLANTILLAS_EJEMPLO[k]
  }
  return out
}

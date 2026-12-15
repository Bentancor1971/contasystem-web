'use client'

/**
 * Formulario público de inscripción (modelo puente).
 *
 * Flujo: cédula → "Verificar" → resuelve socio + tipo de participante
 * (socio/no_socio según cuotas pendientes) → muestra las categorías con el
 * precio que le corresponde → inscribe. El importe lo fija el server.
 */

import { useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, Loader2, Search, Ticket, Info, X, Landmark, CalendarClock, AlertCircle, Mail, Receipt, Gift, FolderOpen } from 'lucide-react'
import type {
  ClaveLeyenda,
  EventoFormProps,
  InscripcionPrevia,
  ModalidadElegida,
  ModalidadInscripcion,
  MonedaEvento,
  ResolucionPublica,
  TipoParticipante,
} from '@/lib/eventos-types'
import { cuotasPosibles, enCuotasDe, esModoTotal, etiquetaCuotas, generarCronograma, hoyUruguay, pagosDelPlan, precioConcepto, sumarPorVencimiento, type ConceptoPublico } from '@/lib/eventos-conceptos'
import { FormaDePago, FormaDePagoTotal, TiendaConceptos, type LineaFinanciable, type SeleccionConcepto } from './TiendaConceptos'
import {
  ALIMENTACION_SIN_RESTRICCION,
  datosDepositoDe,
  elegibleParaSorteo,
  motivoNoPuedeInscribirse,
  precioExtra,
  simboloDe,
  textoCuposSorteo,
} from '@/lib/eventos-types'
import { RegistrarPago } from './RegistrarPago'
import { DocumentosEvento, obligatoriosSinElegir, type SeleccionDocumentos } from './DocumentosEvento'
import { AnotacionesEvento, anotacionesSinCompletar, type ValoresAnotacion } from './AnotacionesEvento'
import { RevisionPresentacion, type DocumentoEnRevision } from './RevisionPresentacion'
import { subirArchivoDocumento } from '@/lib/documentos-cliente'
import type { ArchivoDocumentoCliente, PostulacionPublica } from '@/lib/eventos-documentacion-types'

/**
 * A nivel módulo: el formato no depende de nada por request y crearlo de nuevo
 * en cada llamada (antes vivía dentro de `formatImporte`) es trabajo tirado —
 * esta función se llama por cada importe que se pinta en la pantalla de éxito.
 */
const NF_IMPORTE = new Intl.NumberFormat('es-UY', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Importe con el símbolo de SU moneda. El símbolo sale de las monedas del
 * evento (`$`, `U$S`…), nunca fijo: un importe en dólares rotulado con `$` es
 * el error más caro que puede cometer esta pantalla.
 */
function formatImporte(n: number, codigo: string, monedas: MonedaEvento[]): string {
  return `${simboloDe(monedas, codigo)} ${NF_IMPORTE.format(n)}`
}

/**
 * Barra de cupo de transporte: banda cualitativa + color, relleno por banda (no
 * el % exacto). Mismo criterio que la barra de cupo del evento en page.tsx.
 */
/** Clave de cuotasSel con la elección única de las cuotas sobre el total. */
const CUOTAS_TOTAL = '__total__'

const BARRA_TRANSPORTE = {
  baja:  { texto: 'Lugares disponibles', fill: '34%', texto_cls: 'text-status-ok',   barra_cls: 'bg-status-ok' },
  media: { texto: 'Últimos lugares',     fill: '70%', texto_cls: 'text-status-warn', barra_cls: 'bg-status-warn' },
  alta:  { texto: 'Casi completo',       fill: '92%', texto_cls: 'text-status-no',   barra_cls: 'bg-status-no' },
} as const

/** Barra del rango de números del sorteo. Espejo de BARRA_TRANSPORTE. */
const BARRA_SORTEO = {
  baja:  { texto: 'Números disponibles', fill: '34%', texto_cls: 'text-status-ok',   barra_cls: 'bg-status-ok' },
  media: { texto: 'Últimos números',     fill: '70%', texto_cls: 'text-status-warn', barra_cls: 'bg-status-warn' },
  alta:  { texto: 'Casi sin números',    fill: '92%', texto_cls: 'text-status-no',   barra_cls: 'bg-status-no' },
} as const

/**
 * Cómo se le explica a la persona una inscripción que YA tiene, según cómo se
 * registró (modalidad) y en qué estado quedó. `pendientePago` decide si además
 * se le muestran los datos de transferencia y el importe a abonar.
 */
function describirInscripcionPrevia(
  p: InscripcionPrevia,
  registroSinCosto: boolean,
  postulacion: PostulacionPublica | null = null,
): {
  titulo: string
  detalle: string
  pendientePago: boolean
  rechazada: boolean
} {
  if (p.estado === 'rechazado') {
    // Desde 65_ la cédula queda libre: puede corregir y anotarse de nuevo.
    return {
      titulo: 'Tu inscripción fue rechazada',
      detalle: p.motivo_rechazo
        ? 'La organización rechazó esta inscripción. Abajo va el motivo; si lo podés corregir, anotate de nuevo.'
        : 'La organización rechazó esta inscripción. Si sabés qué corregir, podés anotarte de nuevo; si no, comunicate con ellos.',
      pendientePago: false,
      rechazada: true,
    }
  }
  // 'confirmado' es el ÚNICO estado que significa que la organización validó
  // el pago (o dio por buena la inscripción, en un registro sin costo). Lo
  // escribe el desktop desde 65_ (marcar_estado_inscripcion_desktop).
  if (p.estado === 'confirmado') {
    return {
      titulo: 'Tu inscripción está confirmada',
      detalle: 'La organización confirmó tu inscripción. No tenés que hacer nada más.',
      pendientePago: false,
      rechazada: false,
    }
  }
  if (p.estado === 'pagado' || p.modalidad === 'pago_transferencia') {
    return {
      titulo: 'Ya te inscribiste y declaraste el pago',
      detalle:
        'Registramos tu transferencia. La organización la va a verificar para confirmar tu inscripción.',
      pendientePago: false,
      rechazada: false,
    }
  }
  // Postulación (88_): todavía la está estudiando la comisión.
  if (registroSinCosto && postulacion) {
    return {
      titulo: 'Ya te postulaste',
      detalle: `Recibimos tu postulación. ${postulacion.texto}`,
      pendientePago: false,
      rechazada: false,
    }
  }
  if (registroSinCosto) {
    return {
      titulo: 'Ya estás inscripto',
      detalle: 'Tu inscripción ya quedó registrada. No tenés que hacer nada más.',
      pendientePago: false,
      rechazada: false,
    }
  }
  // 'importado' (E1) = el desktop bajó la fila a su cola local: la
  // organización YA LA RECIBIÓ, pero eso no es lo mismo que haber verificado
  // un pago. Sigue en modalidad 'reserva', así que puede seguir sin abonar —
  // se le sigue ofreciendo declarar el pago (ver RegistrarPago, que acepta
  // 'pendiente' e 'importado').
  if (p.estado === 'importado') {
    return {
      titulo: 'Tu inscripción fue recibida por la organización',
      detalle:
        'La organización ya recibió tu preinscripción. Todavía no verificamos ningún pago: si ya transferiste, declarálo abajo; si no, hacelo para confirmar tu lugar.',
      pendientePago: true,
      rechazada: false,
    }
  }
  return {
    titulo: 'Ya tenés una preinscripción',
    detalle:
      'Tu cupo está reservado, pero todavía figura como impago. Para confirmar tu lugar tenés que abonar el importe de abajo.',
    pendientePago: true,
    rechazada: false,
  }
}

/**
 * Dato que ya está en la ficha del socio: se muestra ENMASCARADO y no se edita.
 * Es informativo (para que la persona se reconozca); el server usa el valor real
 * de la ficha al inscribir. Si un dato cambió, lo actualiza la organización.
 */
function DatoDeFicha({ id, valor }: { id: string; valor: string }) {
  return (
    <input
      id={id}
      className="field bg-paper-2 text-ink-2 cursor-not-allowed"
      value={valor}
      readOnly
      tabIndex={-1}
      aria-readonly="true"
    />
  )
}

/** Enumeración en castellano: "A", "A y B", "A, B y C". */
function enumerar(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

/** Valor de `categoriaId` cuando el participante elige la opción de categoría libre. */
const OTROS = '__otros__'
/** Valor del select de tipo de alimentación cuando elige "Otros". */
const ALIM_OTROS = '__otros_alim__'

/** Campos que se pueden marcar como obligatorios sin completar. */
type CampoObligatorio =
  | 'nombre' | 'apellido' | 'mail' | 'telefono'
  | 'categoria' | 'categoria_otros' | 'alimentacion_otros' | 'referencia'

/**
 * id del elemento al que se salta cuando ese campo falta. Tiene que existir en
 * el DOM: si se renombra un id acá o en el JSX, el scroll deja de encontrarlo
 * (el resaltado igual funciona, pero la persona tiene que buscarlo a mano).
 */
const ANCLA: Record<CampoObligatorio, string> = {
  nombre: 'nombre',
  apellido: 'apellido',
  mail: 'mail',
  telefono: 'telefono',
  categoria: 'categoria-bloque',
  categoria_otros: 'categoria-otros',
  alimentacion_otros: 'alimentacion-otros',
  referencia: 'referencia',
}

interface Resultado {
  numero: string | null
  categoria_nombre: string | null
  importe: number
  moneda_codigo: string
  tipo_participante: string
  lleva_transporte: boolean
  transporte_importe: number
  lleva_alimentacion: boolean
  alimentacion_importe: number
  alimentacion_tipo: string | null
  participa_sorteo: boolean
  /** Correlativo asignado. OJO: 0 es válido — comparar contra null, no truthiness. */
  numero_sorteo: number | null
  /** El mismo número con los ceros del evento ("01"). Falta en respuestas viejas. */
  numero_sorteo_texto?: string | null
  /** Pidió sorteo pero el rango ya estaba agotado. */
  sorteo_completo: boolean
  total: number
  /** Lo de contado (total menos lo que va en cuotas). Falta en respuestas viejas. */
  a_pagar_ahora?: number
  modalidad: ModalidadInscripcion
  /** Cuenta a la que transferir, en la moneda de la inscripción. Ver `datosDepositoDe`. */
  datos_deposito: string | null
  /**
   * Mail ENMASCARADO al que salió (o va a salir) la confirmación. null cuando
   * no hay casilla configurada o no se pudo resolver un destino: ahí NO se le
   * promete un mail que no va a llegar (E9).
   */
  mail_mask: string | null
  /** Link /r/ de la documentación (87_) y los obligatorios que dejó para después. */
  documentacion?: { url: string; pendientes: string[]; pide_documentos?: boolean } | null
}

/**
 * Leyenda propia del evento, ya saneada por el server. Cadena vacía = no hay
 * leyenda cargada y se usa el texto por defecto (que se adapta a con/sin costo).
 */
function Leyenda({ html, children }: { html: string; children: React.ReactNode }) {
  if (!html) return <>{children}</>
  return <div className="evento-html" dangerouslySetInnerHTML={{ __html: html }} />
}

export function EventoForm({
  evento,
  leyendas,
  abrirRegistrarPago = false,
}: {
  evento: EventoFormProps
  /** Leyendas propias del evento, saneadas. '' en las que no tienen texto propio. */
  leyendas: Record<ClaveLeyenda, string>
  /** Viene de ?pago=1 (link del mail de preinscripción): arranca en el registro de pago. */
  abrirRegistrarPago?: boolean
}) {
  // "Registro sin costo": evento sin costo cuya inscripción no puede generar
  // ningún pago (sin transporte ni alimentación con costo). Ahí el formulario no
  // menciona pagos: no hay "preinscripción a pagar después", sólo un registro.
  // Un evento sin costo CON transporte o alimentación paga conserva las
  // modalidades de pago normales (todavía hay algo que abonar).
  // Precio a definir (docs/eventos-puente-propuesta.md §1): sólo preinscripción
  // y ningún importe a la vista; el total lo informa la organización después.
  const aDefinir = evento.tipo === 'con_costo' && evento.precio_a_definir === true

  const registroSinCosto =
    evento.tipo !== 'con_costo' &&
    !(evento.transporte.disponible && evento.config.mostrar_transporte && evento.transporte.con_costo) &&
    !(evento.alimentacion.disponible && evento.config.mostrar_alimentacion && evento.alimentacion.con_costo) &&
    // Un concepto agregado con costo (fase 3) también es algo que pagar.
    !(evento.conceptos ?? []).some((c) => !c.clave && c.con_costo)

  // ── Moneda elegida ──────────────────────────────────────────────
  // Con una sola moneda no hay nada que elegir: no se muestra el selector y todo
  // funciona como antes. Con más de una, la persona elige y TODA su inscripción
  // queda en esa moneda (categoría, locomoción y alimentación). Nunca se
  // convierte un importe: cada moneda tiene su propio precio cargado a mano.
  const monedas = evento.monedas
  // En un registro sin costo no hay precio ni pago: la moneda no cambia nada y
  // preguntarla sería ruido. Se usa la base y listo.
  const eligeMoneda = monedas.length > 1 && !registroSinCosto
  // Preseleccionada: la primera de la lista (la base del evento).
  const [moneda, setMoneda] = useState(monedas[0]?.codigo ?? evento.moneda_codigo)
  /** Importe con el símbolo de su moneda; por defecto, la elegida. */
  const fmt = (n: number, codigo: string = moneda) => formatImporte(n, codigo, monedas)

  // Cuenta donde transferir en la moneda elegida. Si el evento no cargó una
  // propia para esa moneda cae a la única de siempre (ver `datosDepositoDe`).
  const datosDeposito = datosDepositoDe(evento, moneda)

  // Modalidades ofrecidas antes de pedir la cédula. "Pago realizado" sólo tiene
  // sentido si la config web lo permite y hay dónde transferir (datos de
  // depósito cargados PARA ESA MONEDA). Misma condición que el servidor en
  // /inscribir, así que lo que se ofrece acá es lo que el server va a aceptar.
  //
  // En un registro sin costo esas dos modalidades no aplican (no hay pago): si
  // la organización habilitó CUALQUIERA de las dos, se ofrece una única acción
  // "Registro" que manda una inscripción común (el servidor la fuerza a reserva,
  // importe 0). Si no habilitó ninguna, la inscripción web sigue deshabilitada.
  const pagoRealizadoDisponible =
    !registroSinCosto &&
    !aDefinir &&
    evento.permitir_pago_realizado &&
    evento.config.permitir_pago_transferencia &&
    !!datosDeposito
  // Pago por depósito con referencia (docs/eventos-pago-por-deposito-propuesta.md,
  // D1): con cuenta publicada para la moneda elegida, la preinscripción se
  // presenta como lo que es —te inscribís y depositás con tu referencia—. Por
  // dentro sigue siendo la modalidad `reserva`; sin cuenta queda como siempre.
  const pagoPorDeposito = !registroSinCosto && !aDefinir && !!datosDeposito
  const preinscripcionDisponible = aDefinir
    ? true
    : registroSinCosto
      ? evento.permitir_preinscripcion || evento.permitir_pago_realizado
      : evento.permitir_preinscripcion
  const modalidadesDisponibles: ModalidadElegida[] = [
    ...(pagoRealizadoDisponible ? (['pago_realizado'] as const) : []),
    ...(preinscripcionDisponible ? (['preinscripcion'] as const) : []),
  ]
  // Tercera opción, que NO es una modalidad de inscripción: el que ya se
  // preinscribió y vuelve sólo a declarar la transferencia. Requiere lo mismo
  // que "pago realizado" salvo la modalidad del evento (ver RegistrarPago). En un
  // registro sin costo no hay pago que declarar, así que no se ofrece.
  const registrarPagoDisponible =
    !registroSinCosto && evento.config.permitir_pago_transferencia && !!datosDeposito
  // Se saltea la pantalla de elección sólo si hay UNA sola cosa para elegir. Con
  // el registro de pago disponible siempre hay al menos dos.
  const modalidadUnica =
    modalidadesDisponibles.length === 1 && !registrarPagoDisponible
      ? modalidadesDisponibles[0]
      : null

  // Lo elegido en esa pantalla: una modalidad de inscripción o el registro de pago.
  // Con ?pago=1 se salta la elección y se entra directo a declarar el pago.
  const [modalidadElegida, setModalidadElegida] = useState<
    ModalidadElegida | 'registrar_pago' | null
  >(abrirRegistrarPago && registrarPagoDisponible ? 'registrar_pago' : modalidadUnica)
  const [documento, setDocumento] = useState('')
  // Ingreso con código (87_): el código personal que llegó en el mail del evento.
  const [codigoAcceso, setCodigoAcceso] = useState('')
  const [verificando, setVerificando] = useState(false)
  // Documentación (87_): archivos elegidos por documento pedido.
  const [docsSel, setDocsSel] = useState<SeleccionDocumentos>({})
  const [docsDespues, setDocsDespues] = useState(false)
  // "Revisá tu presentación" (14/12/2026): la foto de lo que se va a enviar.
  // Se toma al abrir —mientras está abierta el formulario no cambia— y así los
  // links locales de los archivos no se rehacen en cada render.
  const [revision, setRevision] = useState<{
    modalidad: ModalidadInscripcion
    nombre: string
    datos: { etiqueta: string; valor: string }[]
    anotaciones: { nombre: string; valor: string }[]
    documentos: DocumentoEnRevision[]
  } | null>(null)
  const [docsResaltar, setDocsResaltar] = useState(false)
  const [subiendoDocs, setSubiendoDocs] = useState<string | null>(null)
  // Anotaciones que completa la persona (87_, 13/12/2026).
  const [anotVal, setAnotVal] = useState<ValoresAnotacion>({})
  const [anotResaltar, setAnotResaltar] = useState(false)
  const [resuelto, setResuelto] = useState<ResolucionPublica | null>(null)

  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [mail, setMail] = useState('')
  const [telefono, setTelefono] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [categoriaOtros, setCategoriaOtros] = useState('')
  const [llevaTransporte, setLlevaTransporte] = useState(false)
  const [llevaAlimentacion, setLlevaAlimentacion] = useState(false)
  // Opt-in al sorteo: arranca apagado. Participa sólo quien lo pide.
  const [participaSorteo, setParticipaSorteo] = useState(false)
  // Preseleccionado en el default: reservar alimentación no obliga a elegir tipo.
  const [alimentacionTipo, setAlimentacionTipo] = useState(ALIMENTACION_SIN_RESTRICCION)
  const [alimentacionOtros, setAlimentacionOtros] = useState('')
  const [referenciaTransferencia, setReferenciaTransferencia] = useState('')
  // Fase 3 de conceptos: lo elegido en la tienda y en cuántas cuotas paga cada concepto.
  const [agregados, setAgregados] = useState<Record<string, SeleccionConcepto>>({})
  const [cuotasSel, setCuotasSel] = useState<Record<string, number>>({})

  // Obligatorios que quedaron vacíos al intentar continuar. Se marcan todos de
  // una vez (antes salía un toast con el primero nomás, así que había que
  // reintentar para descubrir el siguiente) y cada uno se apaga al escribirlo.
  const [faltantes, setFaltantes] = useState<Set<CampoObligatorio>>(new Set())
  const falta = (campo: CampoObligatorio) => faltantes.has(campo)
  const claseField = (campo: CampoObligatorio, extra = '') =>
    ['field', falta(campo) ? 'field-error' : '', extra].filter(Boolean).join(' ')
  function limpiarFalta(campo: CampoObligatorio) {
    setFaltantes((prev) => {
      if (!prev.has(campo)) return prev
      const next = new Set(prev)
      next.delete(campo)
      return next
    })
  }

  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  // Inscripción que esta cédula YA tiene en el evento (detectada al verificar,
  // o al chocar con el 409 si alguien se inscribió mientras completaba el form).
  const [yaInscripto, setYaInscripto] = useState<InscripcionPrevia | null>(null)
  // Esta cédula no cumple la política de admisión del evento (registro_permitido).
  // Guarda el motivo para explicarlo en vez de abrir un formulario que el server
  // va a rechazar igual.
  const [rechazo, setRechazo] = useState<string | null>(null)
  // U3: el cupo se completó justo antes de que terminara de enviar el
  // formulario (409 de /inscribir). No tiene sentido devolverle el formulario
  // entero para que lo reintente: se reemplaza por la misma tarjeta de
  // "inscripciones cerradas" que ve quien llega después de que se cerró.
  const [cupoAgotado, setCupoAgotado] = useState(false)
  // Reenvío de la copia del comprobante: pide confirmación antes de mandar el mail.
  const [confirmandoCopia, setConfirmandoCopia] = useState(false)
  const [enviandoCopia, setEnviandoCopia] = useState(false)
  const [copiaEnviada, setCopiaEnviada] = useState(false)

  // "Con la organización", con su mail si el evento lo tiene (prolijidad, tanda 4).
  const contacto = evento.email_contacto
  const conLaOrganizacion = (
    <>con la organización{contacto ? <> (<a className="underline" href={`mailto:${contacto}`}>{contacto}</a>)</> : null}</>
  )
  const conLaOrganizacionTexto = `con la organización${contacto ? ` (${contacto})` : ''}`

  const tipo: TipoParticipante = resuelto?.tipo_participante ?? 'no_socio'
  const conCosto = evento.tipo === 'con_costo'

  // Quien está en el padrón ya tiene sus datos en la ficha: se muestran
  // enmascarados y no hace falta re-escribirlos (el server los completa al
  // inscribir con los datos reales). Vale para todo el padrón, no sólo para el
  // socio al día: el lookup entrega los `*_mask` a cualquiera que resuelva (ver
  // ResolucionPublica), y el server completa por `part.encontrado`, no por tipo.
  // Cada `*EnFicha` es true sólo si ese dato existe en la ficha.
  // En un evento con ingreso por código, validado el código, el lookup manda
  // además los datos EN CLARO (`datos_ficha`): se muestran completos.
  const fichaEnClaro = resuelto?.datos_ficha ?? null
  const nombreFicha = (fichaEnClaro ? fichaEnClaro.nombre : resuelto?.nombre_mask) || null
  const apellidoFicha = (fichaEnClaro ? fichaEnClaro.apellido : resuelto?.apellido_mask) || null
  const mailFicha = (fichaEnClaro ? fichaEnClaro.mail : resuelto?.mail_mask) || null
  const telefonoFicha = (fichaEnClaro ? fichaEnClaro.telefono : resuelto?.telefono_mask) || null
  const nombreEnFicha = !!nombreFicha
  const apellidoEnFicha = !!apellidoFicha
  const mailEnFicha = !!mailFicha
  const telefonoEnFicha = !!telefonoFicha
  // Hay al menos un dato traído de la ficha: habilita el aviso de "no se editan acá".
  const hayDatosEnFicha =
    nombreEnFicha || apellidoEnFicha || mailEnFicha || telefonoEnFicha

  // Socio por estado de registro (Activo) pero con cuotas pendientes. Es el
  // ÚNICO que ve los avisos de cuotas: al resto del padrón —estados que no son
  // de socio— hablarle de deuda no le aplica y confunde. Lo resuelve el server
  // (la lista de estados que cuentan como socio es de la empresa); ver
  // `socio_con_deuda` en ResolucionPublica.
  const socioConDeuda = !!resuelto?.socio_con_deuda

  // Config web del evento. Los flags `mostrar_*` sólo OCULTAN: nunca habilitan
  // algo que el desktop no configuró (transporte/alimentación disponibles).
  const cfg = evento.config
  // En eventos con costo la categoría define el precio: no se puede ocultar.
  const categoriaVisible = conCosto || cfg.mostrar_categoria
  const permitirOtros = cfg.permitir_categoria_otros

  /**
   * Vacía lo que la persona escribió sobre sí misma. Se llama al cambiar de
   * cédula: si no, los datos del inscripto anterior quedan en los campos y el
   * server los toma como escritos (sólo completa desde la ficha lo que viene
   * vacío), guardando la inscripción del nuevo con el mail/teléfono del previo.
   */
  function limpiarDatosPersona() {
    setNombre('')
    setApellido('')
    setMail('')
    setTelefono('')
    setCategoriaId('')
    setCategoriaOtros('')
    setLlevaTransporte(false)
    setLlevaAlimentacion(false)
    setParticipaSorteo(false)
    setAlimentacionTipo(ALIMENTACION_SIN_RESTRICCION)
    setAlimentacionOtros('')
    setReferenciaTransferencia('')
    setAgregados({})
    setCuotasSel({})
    setDocsSel({})
    setDocsDespues(false)
    setDocsResaltar(false)
    setAnotVal({})
    setAnotResaltar(false)
    // Los campos quedan vacíos de nuevo: arrastrar el resaltado del inscripto
    // anterior sería marcarle errores a alguien que todavía no intentó nada.
    setFaltantes(new Set())
  }

  // Vuelve el formulario al estado inicial (útil en modo kiosco, para el siguiente inscripto).
  function cerrarFormulario() {
    setDocumento('')
    setCodigoAcceso('')
    setVerificando(false)
    setResuelto(null)
    limpiarDatosPersona()
    setEnviando(false)
    setResultado(null)
    setYaInscripto(null)
    setConfirmandoCopia(false)
    setEnviandoCopia(false)
    setCopiaEnviada(false)
    // Vuelve a la pantalla de elección (o a la única modalidad disponible).
    setModalidadElegida(modalidadUnica)
  }

  /**
   * Cambia la moneda de la inscripción. No convierte nada: cada moneda tiene sus
   * propios precios, así que lo único que hay que hacer es soltar lo que dejó de
   * ser válido con la moneda nueva.
   */
  function cambiarMoneda(codigo: string) {
    if (codigo === moneda) return
    setMoneda(codigo)
    // La categoría marcada puede no tener tarifa en la moneda nueva. No debería
    // pasar —el desktop no deja publicar un evento con precios faltantes—, pero
    // si pasa es mejor deseleccionarla que dejarla marcada sin precio.
    if (conCosto && categoriaId && categoriaId !== OTROS) {
      const c = evento.categorias.find(
        (x) => x.categoria_id === categoriaId && x.moneda_codigo === codigo,
      )
      const precio = c ? (tipo === 'socio' ? c.precio_socio : c.precio_no_socio) : null
      if (precio == null) setCategoriaId('')
    }
    // Sin datos de cuenta en la moneda nueva no hay dónde transferir: se vuelve
    // a la elección de modalidad en vez de pedir una referencia que no se puede
    // pagar (es la misma condición que aplica el servidor).
    if (modalidadElegida === 'pago_realizado' && !datosDepositoDe(evento, codigo)) {
      setModalidadElegida(null)
    }
  }

  /**
   * Elección de moneda. Va SIEMPRE antes de que se vean precios: es lo que
   * determina cuáles se muestran. Con una sola moneda no se renderiza nada.
   */
  const selectorMoneda = !eligeMoneda ? null : (
    <div>
      <p className="label-mono mb-2">¿En qué moneda querés pagar?</p>
      <div className="flex flex-wrap gap-3">
        {monedas.map((m) => {
          const sel = m.codigo === moneda
          return (
            <button
              key={m.codigo}
              type="button"
              onClick={() => cambiarMoneda(m.codigo)}
              aria-pressed={sel}
              className={[
                'flex items-baseline gap-2 rounded-xl border px-4 py-3 transition',
                sel
                  ? 'border-ink bg-paper-2 shadow-[2px_2px_0_var(--color-ink)]'
                  : 'border-line hover:border-ink',
              ].join(' ')}
            >
              <span className="font-mono font-semibold">{m.simbolo}</span>
              <span className="text-sm">{m.nombre}</span>
            </button>
          )
        })}
      </div>
      <p className="text-[12px] text-ink-3 mt-2">
        Los precios se muestran en la moneda que elijas, y el pago se hace en esa misma moneda.
      </p>
    </div>
  )

  // Categorías de la MONEDA ELEGIDA. La misma categoría llega una vez por cada
  // moneda del evento: sin este filtro la grilla la mostraría repetida.
  const categoriasMoneda = evento.categorias.filter((c) => c.moneda_codigo === moneda)

  // Precio visible por categoría según el tipo de participante resuelto.
  const precioDe = (c: EventoFormProps['categorias'][number]): number | null =>
    tipo === 'socio' ? c.precio_socio : c.precio_no_socio

  // Transporte: costo según tipo de participante y moneda elegida (0 si sin
  // costo, oculto o no lo pide). Sin precio cargado en esa moneda vale 0: no se
  // convierte desde otra.
  const transp = evento.transporte
  const transporteVisible = transp.disponible && cfg.mostrar_transporte
  // Si el cupo de transporte está lleno, la opción se bloquea: nunca cuenta.
  const llevaTransporteEfectivo = transporteVisible && llevaTransporte && !transp.completo
  const precioTransporte = transp.con_costo
    ? (precioExtra(evento.extras_precio, 'transporte', tipo, moneda) ?? 0)
    : 0
  const transporteImporte = llevaTransporteEfectivo ? precioTransporte : 0
  // Alimentación: espejo de transporte. El tipo es una preferencia (no cambia precio).
  const alim = evento.alimentacion
  const alimentacionVisible = alim.disponible && cfg.mostrar_alimentacion
  const precioAlimentacion = alim.con_costo
    ? (precioExtra(evento.extras_precio, 'alimentacion', tipo, moneda) ?? 0)
    : 0
  const alimentacionImporte =
    alimentacionVisible && llevaAlimentacion && !alim.completo ? precioAlimentacion : 0
  // Sorteo: opt-in. `mostrar_sorteo` sólo oculta; habilitarlo es del desktop.
  // La elegibilidad usa el MISMO predicado que /inscribir, que la re-aplica
  // server-side. Sale de `tipo`, que ya trae aplicada la tolerancia de cuotas.
  const sorteo = evento.sorteo
  const sorteoVisible = sorteo.disponible && cfg.mostrar_sorteo
  const sorteoElegible = elegibleParaSorteo(
    { disponible: sorteoVisible, solo_socios: sorteo.solo_socios },
    tipo,
  )
  // Rango agotado: se muestra pero bloqueado (igual que el cupo de transporte).
  // La inscripción al evento sigue disponible, sin número.
  const sorteoMarcable = sorteoElegible && !sorteo.completo
  // Evento que existe SÓLO para el sorteo: registrarse ES anotarse. El opt-in
  // deja de ser una casilla —la persona nunca quiso "el evento sin el sorteo"—
  // y `participaSorteo` queda sin uso en esta rama. La elegibilidad se sigue
  // exigiendo igual: a un socio con deuda no lo anota nadie.
  //
  // Lo decide el server (ver `esSoloSorteo`) y viaja en el payload: acá se lee,
  // no se recalcula, para que la página y el formulario no puedan discrepar.
  const soloSorteo = evento.solo_sorteo
  const participaSorteoEfectivo = sorteoMarcable && (soloSorteo || participaSorteo)

  // Opciones de categoría según el tipo de evento:
  //   - con costo: las categorías con precio del evento (tarifa socio/no_socio).
  //   - sin costo: el catálogo de categorías de socio, como clasificación.
  const opcionesCategoria: { id: string; nombre: string; precio: number | null }[] =
    conCosto
      ? categoriasMoneda.map((c) => ({ id: c.categoria_id, nombre: c.nombre, precio: precioDe(c) }))
      : evento.categorias_socio.map((c) => ({ id: c.id, nombre: c.nombre, precio: null }))

  // Tarifa de referencia para "Otros" (con costo): la más alta disponible para
  // el tipo de participante EN LA MONEDA ELEGIDA. null si el evento no tiene
  // ninguna tarifa cargada. El máximo se busca dentro de la moneda: comparar
  // importes de monedas distintas no significa nada.
  const preciosDisponibles = categoriasMoneda
    .map((c) => precioDe(c))
    .filter((p): p is number => p != null)
  const precioMaxOtros = preciosDisponibles.length ? Math.max(...preciosDisponibles) : null

  const esOtros = categoriaId === OTROS
  const categoriaSel = categoriasMoneda.find((c) => c.categoria_id === categoriaId)

  /**
   * Categoría que la persona tiene en su ficha, cuando el evento la ofrece: es
   * la que quedó preseleccionada al verificar la cédula (ver el lookup).
   *
   * Se resuelve con la MISMA condición que la preselección. Si el evento no la
   * ofrece —o, con costo, no tiene tarifa para su tipo y la opción está
   * deshabilitada—, elegir otra no es una decisión de la persona sino la única
   * salida, y avisarle de un "cambio" sería mentirle.
   */
  const categoriaFicha = (() => {
    if (!resuelto?.categoria_id) return null
    const c = opcionesCategoria.find((x) => x.id === resuelto.categoria_id)
    if (!c) return null
    if (conCosto && c.precio == null) return null
    return c
  })()

  /**
   * Eligió una categoría distinta a la de su ficha.
   *
   * La categoría del evento y la de la ficha comparten catálogo, así que este
   * cambio le llega al operador como una propuesta de actualización de ficha —y
   * en un socio activo la categoría define la cuota social—. Acá NO se aplica
   * nada: sólo se avisa en el momento de elegir, para que no sea un clic al
   * pasar y para que la persona pueda corregirse antes de enviar.
   */
  const categoriaElegidaNombre = esOtros
    ? categoriaOtros.trim() || 'Otros'
    : (opcionesCategoria.find((c) => c.id === categoriaId)?.nombre ?? '')
  const categoriaCambiada =
    !!categoriaFicha && !!categoriaId && categoriaId !== categoriaFicha.id
  const categoriaImporte = !conCosto
    ? 0
    : esOtros
      ? precioMaxOtros ?? 0
      : categoriaSel
        ? precioDe(categoriaSel) ?? 0
        : 0
  // ── Tienda y cuotas (fase 3 de conceptos) ────────────────────────
  // Los precios salen de lo que publicó el desktop; el server los vuelve a
  // calcular en /inscribir. En cuotas vale el precio financiado (P1).
  const conceptos = evento.conceptos ?? []
  const agregadosOfrecidos = conceptos.filter((c) => !c.clave)
  const categoriaPrecioId = esOtros ? null : (categoriaId || null)
  const precioAgregado = (c: ConceptoPublico, enCuotas = false) =>
    precioConcepto(c, categoriaPrecioId, tipo, moneda, enCuotas)
  const puedeCuotas = (c: ConceptoPublico | undefined): c is ConceptoPublico =>
    !!c && !aDefinir && c.permite_financiado && !!c.plan
  // Cuotas sobre el total: una sola elección (T3), guardada bajo CUOTAS_TOTAL y
  // limitada por la cuota mínima (T6, maxCuotasTotal, más abajo).
  const modoTotal = esModoTotal(conceptos)
  const nTotalPedido = cuotasSel[CUOTAS_TOTAL] ?? 0
  // 1 cuota no se ofrece donde hay contado (07/12): si el tope de la cuota
  // mínima la deja en 1, es contado.
  const sinUnaCuota = (n: number) => (n < 2 ? 0 : n)
  const cuotasDeSinVencidas = (c: ConceptoPublico | undefined): number =>
    !puedeCuotas(c) ? 0
      // Con el tope de la cuota mínima: si cambia lo elegido y baja el máximo, no queda pedido de más.
      : modoTotal ? (c.plan_total ? sinUnaCuota(Math.min(nTotalPedido, maxCuotasTotal)) : 0)
      : (cuotasSel[c.id] ?? (c.permite_contado ? 0 : c.plan!.cuotas_max))
  // 08/12: si las fechas que ya pasaron dejan un solo pago y hay contado, es contado.
  const cuotasDe = (c: ConceptoPublico | undefined): number => {
    const n = cuotasDeSinVencidas(c)
    return n > 0 && c?.plan && c.permite_contado && pagosDelPlan(c.plan, n, hoyUruguay()) < 2 ? 0 : n
  }
  const conClave = (k: string) => conceptos.find((c) => c.clave === k)
  const cgConcepto = conClave('costo_general')
  const trConcepto = conClave('transporte')
  const alConcepto = conClave('alimentacion')
  const lineasCuotas: LineaFinanciable[] = []
  if (puedeCuotas(cgConcepto) && categoriaImporte > 0) {
    lineasCuotas.push({ concepto: cgConcepto, contado: categoriaImporte, enCuotas: enCuotasDe(cgConcepto, categoriaPrecioId, tipo, moneda, categoriaImporte) })
  }
  if (puedeCuotas(trConcepto) && transporteImporte > 0) {
    lineasCuotas.push({ concepto: trConcepto, contado: transporteImporte, enCuotas: enCuotasDe(trConcepto, null, tipo, moneda, transporteImporte) })
  }
  if (puedeCuotas(alConcepto) && alimentacionImporte > 0) {
    lineasCuotas.push({ concepto: alConcepto, contado: alimentacionImporte, enCuotas: enCuotasDe(alConcepto, null, tipo, moneda, alimentacionImporte) })
  }
  const itemsElegidos = Object.entries(agregados).flatMap(([id, sel]) => {
    const c = agregadosOfrecidos.find((x) => x.id === id)
    const unit = c ? precioAgregado(c) : null
    // Completo (por cupo o a mano en el escritorio): no entra ni al total ni a
    // la forma de pago, aunque haya quedado elegido de antes.
    if (!c || unit == null || c.completo) return []
    const contado = Math.round(unit * sel.cantidad * 100) / 100
    const enCuotas = Math.round((precioAgregado(c, true) ?? unit) * sel.cantidad * 100) / 100
    if (puedeCuotas(c) && contado > 0) lineasCuotas.push({ concepto: c, contado, enCuotas })
    return [{ concepto: c, sel, contado, enCuotas }]
  })
  const efectivo = (c: ConceptoPublico | undefined, contado: number, enCuotas: number) => (cuotasDe(c) > 0 ? enCuotas : contado)
  const maxCuotasTotal = (() => {
    const ref = lineasCuotas.find((l) => l.concepto.plan_total)?.concepto
    if (!modoTotal || !ref?.plan) return 0
    return cuotasPosibles(ref.plan, lineasCuotas.reduce((s, l) => s + l.enCuotas, 0), ref.cuota_minima)
  })()
  const lineaDe = (c: ConceptoPublico | undefined) => lineasCuotas.find((l) => l.concepto.id === c?.id)
  const categoriaEfectiva = lineaDe(cgConcepto) ? efectivo(cgConcepto, categoriaImporte, lineaDe(cgConcepto)!.enCuotas) : categoriaImporte
  const transporteEfectivo = lineaDe(trConcepto) ? efectivo(trConcepto, transporteImporte, lineaDe(trConcepto)!.enCuotas) : transporteImporte
  const alimentacionEfectiva = lineaDe(alConcepto) ? efectivo(alConcepto, alimentacionImporte, lineaDe(alConcepto)!.enCuotas) : alimentacionImporte
  const otrosImporte = itemsElegidos.reduce((s, it) => s + efectivo(it.concepto, it.contado, it.enCuotas), 0)
  const enCuotasTotal = lineasCuotas.filter((l) => cuotasDe(l.concepto) > 0).reduce((s, l) => s + l.enCuotas, 0)
  // Para el resumen del total (08/12): cuánto suma el recargo y cuánto es cada cuota.
  const recargoCuotas = lineasCuotas.filter((l) => cuotasDe(l.concepto) > 0).reduce((s, l) => s + l.enCuotas - l.contado, 0)
  const vencimientosCuotas = sumarPorVencimiento(lineasCuotas.flatMap((l) => {
    const n = cuotasDe(l.concepto)
    return n > 0 && l.concepto.plan ? generarCronograma(l.concepto.plan, n, l.enCuotas, hoyUruguay()) : []
  }))
  const total = categoriaEfectiva + transporteEfectivo + alimentacionEfectiva + otrosImporte
  // Lo elegido con importe que no se puede financiar: la forma de pago lo nombra.
  const soloContado = [
    ...(categoriaImporte > 0 && !lineaDe(cgConcepto) ? ['La inscripción'] : []),
    ...(transporteImporte > 0 && !lineaDe(trConcepto) ? [trConcepto?.nombre || 'Transporte'] : []),
    ...(alimentacionImporte > 0 && !lineaDe(alConcepto) ? [alConcepto?.nombre || 'Alimentación'] : []),
    ...itemsElegidos.filter((it) => it.contado > 0 && !lineaDe(it.concepto)).map((it) => it.concepto.nombre),
  ]
  const planesElegidos = Object.fromEntries(
    lineasCuotas.map((l) => [l.concepto.id, cuotasDe(l.concepto)] as const).filter(([, n]) => n > 0),
  )

  // U4: el evento cerrado NO le cierra la puerta a quien viene sólo a
  // registrar el pago de una preinscripción que ya tiene (típicamente desde el
  // link `?pago=1` del mail) — el server ya lo permite (ver el comentario de
  // U4/U3 en pago/route.ts). Por eso esta decisión se evalúa DESPUÉS de mirar
  // `modalidadElegida`, no antes.
  if ((!evento.abierto || cupoAgotado) && modalidadElegida !== 'registrar_pago') {
    return (
      <div className="card p-8 text-center rise">
        {/* El título lo arma el server junto con el motivo (ver
            `loadEventoPublico`): "Inscripciones cerradas" era un título fijo, y
            bajo él un evento que ya se realizó se leía igual que uno al que se
            le llenó el cupo. El fallback cubre un payload viejo en caché.
            `cupoAgotado` (U3) reusa el mismo texto de cupo lleno que ya arma el
            server para el caso "normal" (evento.motivo_cerrado, cuando llega a
            leer el payload DESPUÉS de que otro se lo llevó); acá es la misma
            noticia enterada un segundo tarde, durante el envío. */}
        <p className="font-display text-2xl font-medium mb-2">
          {cupoAgotado && evento.abierto
            ? 'Inscripciones cerradas'
            : (evento.titulo_cerrado ?? 'Inscripciones cerradas')}
        </p>
        <p className="text-ink-2">
          {cupoAgotado && evento.abierto
            ? 'Se completó el cupo del evento justo antes de terminar de procesar tu inscripción.'
            : evento.motivo_cerrado}
        </p>
      </div>
    )
  }

  if (resultado) {
    return (
      <div className="card p-8 rise">
        <div className="flex items-center gap-3 mb-4">
          <CheckCircle2 className="text-status-ok" size={28} />
          <h2 className="font-display text-3xl font-medium">¡Listo!</h2>
        </div>
        <p className="text-ink-2 mb-6">
          {resultado.modalidad === 'pago_transferencia' ? (
            <>Recibimos tu inscripción a <strong>{evento.nombre}</strong> y tu declaración de pago. Vamos a verificar la transferencia y te enviaremos el recibo con la confirmación definitiva.</>
          ) : soloSorteo ? (
            /* No hay a qué asistir: lo que la persona hizo fue entrar al sorteo,
               y eso —no un "te esperamos"— es lo que tiene que leer. */
            <>Registro confirmado para el sorteo de <strong>{evento.nombre}</strong>. Guardá tu número: es el que participa.</>
          ) : registroSinCosto && evento.postulacion ? (
            /* Postulación (88_): la comisión decide; nada de "te esperamos". */
            <>Recibimos tu postulación a <strong>{evento.nombre}</strong>. {evento.postulacion.texto}</>
          ) : registroSinCosto ? (
            <>Te inscribiste a <strong>{evento.nombre}</strong>. Tu registro quedó confirmado; te esperamos.</>
          ) : resultado.datos_deposito && !aDefinir ? (
            <>
              Te inscribiste a <strong>{evento.nombre}</strong>. Para confirmar tu lugar, depositá o
              transferí a la cuenta de abajo y escribí tu referencia
              {resultado.numero ? <> <strong>{resultado.numero}</strong></> : null} en el concepto del depósito.
            </>
          ) : (
            <>Reservaste tu cupo para <strong>{evento.nombre}</strong>. Coordiná el pago {conLaOrganizacion} para confirmar la inscripción.</>
          )}
        </p>

        {/* E9: antes esta pantalla nunca decía A DÓNDE salía la confirmación —
            ni siquiera cuando no salía a ningún lado. `mail_mask` viene del
            server (ver POST /inscribir): null cuando la empresa no tiene
            casilla configurada o no hay mail para esta inscripción, y ahí no
            se promete un envío que no va a ocurrir. */}
        {resultado.mail_mask ? (
          <p className="flex items-start gap-2 text-sm text-status-ok rounded-lg border border-status-ok bg-status-ok-bg px-4 py-3 mb-6">
            <Mail size={16} className="mt-0.5 shrink-0" />
            <span>
              Te enviamos la confirmación a <strong className="break-all">{resultado.mail_mask}</strong>.
              Puede tardar unos minutos; revisá también el correo no deseado.
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2 text-sm text-ink-2 rounded-lg border border-line bg-paper-2 px-4 py-3 mb-6">
            <Info size={15} className="mt-0.5 shrink-0" />
            <span>
              No pudimos enviarte la confirmación por mail
              {resultado.numero ? (
                <> — guardá el número <strong>{resultado.numero}</strong> como comprobante</>
              ) : (
                ': guardá esta pantalla como comprobante'
              )}
              .
            </span>
          </p>
        )}
        {resultado.documentacion?.pide_documentos === false && (
          <div className="mb-6 rounded-xl border border-line px-5 py-4">
            <p className="flex items-center gap-2 font-medium">
              <FolderOpen size={16} className="shrink-0" /> Tu inscripción
            </p>
            <p className="text-sm text-ink-2 mt-1">
              En este link ves lo que nos contaste, lo podés corregir mientras la inscripción esté abierta y vas a
              encontrar las novedades que te dejemos (también te llega por mail):
            </p>
            <a href={resultado.documentacion.url} className="btn-ghost text-sm mt-2 inline-flex" target="_blank" rel="noopener">
              <FolderOpen size={14} /> Ver mi inscripción
            </a>
          </div>
        )}
        {resultado.documentacion && resultado.documentacion.pide_documentos !== false && (
          <div className={`mb-6 rounded-xl border px-5 py-4 ${resultado.documentacion.pendientes.length ? 'border-status-warn' : 'border-line'}`}>
            <p className="flex items-center gap-2 font-medium">
              <FolderOpen size={16} className="shrink-0" /> Documentación
            </p>
            {resultado.documentacion.pendientes.length > 0 ? (
              <p className="text-sm text-ink-2 mt-1">
                Te falta enviar: <strong>{enumerar(resultado.documentacion.pendientes)}</strong>. Podés subirlo cuando
                lo tengas desde este link (también te llega por mail):
              </p>
            ) : (
              <p className="text-sm text-ink-2 mt-1">
                Recibimos lo que adjuntaste; la organización lo va a revisar. En este link ves cómo quedó cada documento:
              </p>
            )}
            <a href={resultado.documentacion.url} className="btn-ghost text-sm mt-2 inline-flex" target="_blank" rel="noopener">
              <FolderOpen size={14} /> Mi documentación
            </a>
          </div>
        )}
        {/* El número de sorteo se destaca: es lo que la persona tiene que
            conservar. `!= null` y no truthiness — el 0 es un número válido. */}
        {resultado.numero_sorteo != null && (
          <div className="mb-6 rounded-xl border-2 border-amber-deep px-5 py-4 text-center">
            <span className="label-mono block text-ink-3">Tu número para el sorteo</span>
            <span className="block font-mono text-4xl font-semibold text-amber-deep mt-1 leading-tight">
              {resultado.numero_sorteo_texto ?? resultado.numero_sorteo}
            </span>
            <span className="block text-sm text-ink-2 mt-1">
              Te lo enviamos por correo. Guardalo: es el que participa del sorteo.
            </span>
          </div>
        )}
        {resultado.sorteo_completo && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-line px-4 py-3">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-status-warn" />
            <p className="text-sm text-ink-2">
              Los números del sorteo se agotaron justo antes de tu inscripción, así que
              esta vez quedaste fuera del sorteo.
              {soloSorteo
                ? ' Escribinos si querés que lo revisemos.'
                : ' Tu inscripción al evento sí quedó registrada.'}
            </p>
          </div>
        )}
        <dl className="font-mono text-sm space-y-2 border-t border-line pt-4">
          {resultado.numero && (
            <div className="flex justify-between">
              <dt className="text-ink-3">N° de inscripción</dt>
              <dd className="font-semibold">{resultado.numero}</dd>
            </div>
          )}
          {resultado.categoria_nombre && (
            <div className="flex justify-between">
              <dt className="text-ink-3">Categoría</dt>
              <dd>{resultado.categoria_nombre} · {resultado.tipo_participante === 'socio' ? 'Socio' : 'No socio'}</dd>
            </div>
          )}
          {!registroSinCosto && !aDefinir && (
            <div className="flex justify-between">
              <dt className="text-ink-3">Inscripción</dt>
              <dd>{fmt(resultado.importe, resultado.moneda_codigo)}</dd>
            </div>
          )}
          {resultado.lleva_transporte && (
            <div className="flex justify-between">
              <dt className="text-ink-3">Transporte</dt>
              <dd>
                {aDefinir
                  ? 'Sí'
                  : resultado.transporte_importe > 0
                    ? fmt(resultado.transporte_importe, resultado.moneda_codigo)
                    : 'Sin costo'}
              </dd>
            </div>
          )}
          {resultado.lleva_alimentacion && (
            <div className="flex justify-between">
              <dt className="text-ink-3">Alimentación</dt>
              <dd>
                {resultado.alimentacion_tipo ? `${resultado.alimentacion_tipo}${aDefinir ? '' : ' · '}` : ''}
                {aDefinir
                  ? (resultado.alimentacion_tipo ? '' : 'Sí')
                  : resultado.alimentacion_importe > 0
                    ? fmt(resultado.alimentacion_importe, resultado.moneda_codigo)
                    : 'Sin costo'}
              </dd>
            </div>
          )}
          {!registroSinCosto && !aDefinir && (
            <div className="flex justify-between border-t border-line pt-2 mt-1">
              <dt className="text-ink-3 font-semibold">Total</dt>
              <dd className="font-semibold">{fmt(resultado.total, resultado.moneda_codigo)}</dd>
            </div>
          )}
          {aDefinir && (
            <div className="flex justify-between border-t border-line pt-2 mt-1">
              <dt className="text-ink-3 font-semibold">Costo</dt>
              <dd className="font-semibold">Lo informa la organización</dd>
            </div>
          )}
        </dl>

        {/* Quien declaró el pago ya transfirió: no se le muestran los datos de
            depósito (ver el form de "Ya realicé el pago", mismo criterio).
            Para la preinscripción SÍ hay algo pendiente de pagar, y el server
            ya manda `datos_deposito` en la moneda de la inscripción (ver POST
            /inscribir): antes esta pantalla se quedaba con la reserva
            confirmada y sin decir a qué cuenta transferir. */}
        {resultado.modalidad !== 'pago_transferencia' && !registroSinCosto && resultado.datos_deposito && (resultado.total > 0 || aDefinir) && (
          <div className="mt-6 rounded-xl border border-ink bg-paper-2 p-5">
            <p className="flex items-center gap-2 label-mono mb-3">
              <Landmark size={15} /> Cómo pagar
            </p>
            <p className="font-mono text-sm text-ink-1 whitespace-pre-line">
              {resultado.datos_deposito}
            </p>
            {/* Con cuotas lo primero no es el total: lo de contado ahora y la
                primera cuota en su vencimiento (el mail trae el cronograma). */}
            {!aDefinir && resultado.a_pagar_ahora != null && resultado.a_pagar_ahora < resultado.total - 0.005 && (
              <p className="font-mono text-sm text-ink-2 mt-3">
                {resultado.a_pagar_ahora > 0
                  ? <>A pagar ahora: <strong>{fmt(resultado.a_pagar_ahora, resultado.moneda_codigo)}</strong>. El resto va en cuotas: te mandamos el cronograma por mail.</>
                  : 'Todo va en cuotas: la primera se paga en su vencimiento. Te mandamos el cronograma por mail.'}
              </p>
            )}
            {resultado.numero && (
              <div className="mt-4 rounded-lg border-2 border-amber-deep px-4 py-3 text-center">
                <span className="label-mono block text-ink-3">Tu referencia</span>
                <span className="block font-mono text-3xl font-semibold text-amber-deep mt-1 tracking-wider">
                  {resultado.numero}
                </span>
                <span className="block text-sm text-ink-2 mt-1">
                  Escribila en el concepto o la referencia del depósito: así identificamos tu pago.
                </span>
              </div>
            )}
          </div>
        )}

        {evento.texto_despues && (
          <p className="text-ink-3 text-sm mt-6 whitespace-pre-line">{evento.texto_despues}</p>
        )}
        <button type="button" className="btn-primary w-full mt-6" onClick={cerrarFormulario}>
          <X size={16} />
          Cerrar Formulario
        </button>
      </div>
    )
  }

  // Aviso de "ya estás inscripto": reemplaza al formulario (no hay nada que
  // completar) y le dice CÓMO quedó registrado y si le falta abonar.
  if (yaInscripto) {
    const info = describirInscripcionPrevia(yaInscripto, registroSinCosto, evento.postulacion)
    // Con precio a definir el total es provisorio (puede ser 0): igual queda algo por pagar.
    const debeAbonar = info.pendientePago && (yaInscripto.total > 0 || aDefinir)
    // La última declaración de pago (docs/eventos-puente-propuesta.md §5): si hay
    // una a verificar, no se le dice "Falta abonar" como si no hubiera hecho nada.
    const pagoDeclarado = yaInscripto.ultimo_pago
    const pagoAVerificar = !!pagoDeclarado && pagoDeclarado.estado !== 'rechazado'
    const pagoRechazado = pagoDeclarado?.estado === 'rechazado' ? pagoDeclarado : null
    // La cuenta es la de la moneda de SU inscripción —no la del selector—: es en
    // esa moneda en la que quedó registrada y en la que tiene que pagar.
    const depositoPrevia = datosDepositoDe(evento, yaInscripto.moneda_codigo)
    return (
      <div className="card p-8 rise">
        <div className="flex items-center gap-3 mb-4">
          <AlertCircle className={info.rechazada ? 'text-status-no' : 'text-status-warn'} size={28} />
          <h2 className="font-display text-3xl font-medium">{info.titulo}</h2>
        </div>
        <p className="text-ink-2 mb-6">
          Esta cédula ya figura inscripta a <strong>{evento.nombre}</strong>. {info.detalle}
        </p>

        {/* Rechazada: el motivo y la salida (65_ liberó la cédula). */}
        {info.rechazada && (
          <div className="mb-6 space-y-4">
            {yaInscripto.motivo_rechazo && (
              <p className="rounded-lg border border-status-no bg-status-no-bg px-4 py-3 text-sm text-status-no">
                <strong>Motivo:</strong> {yaInscripto.motivo_rechazo}
              </p>
            )}
            {evento.abierto && (
              <button
                type="button"
                className="btn-primary w-full"
                onClick={() => { setYaInscripto(null); void verificar({ reinscribir: true }) }}
              >
                Anotarme de nuevo
              </button>
            )}
          </div>
        )}

        {/* Declaración de pago a verificar, o rechazada con su motivo. */}
        {!info.rechazada && pagoAVerificar && (
          <p className="mb-6 flex items-start gap-2 rounded-lg border border-status-warn bg-status-warn-bg px-4 py-3 text-sm text-status-warn">
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <span>
              Declaraste una transferencia{pagoDeclarado!.declarado_at ? ` el ${new Date(pagoDeclarado!.declarado_at).toLocaleDateString('es-UY')}` : ''}
              {pagoDeclarado!.referencia_mask ? ` (ref. ${pagoDeclarado!.referencia_mask})` : ''}: la organización la está verificando.
            </span>
          </p>
        )}
        {!info.rechazada && pagoRechazado && (
          <p className="mb-6 rounded-lg border border-status-no bg-status-no-bg px-4 py-3 text-sm text-status-no">
            La organización no pudo verificar tu última declaración de pago
            {pagoRechazado.referencia_mask ? ` (ref. ${pagoRechazado.referencia_mask})` : ''}.
            {pagoRechazado.motivo_rechazo ? <> <strong>Motivo:</strong> {pagoRechazado.motivo_rechazo}.</> : ''}{' '}
            Podés declararla de nuevo abajo.
          </p>
        )}

        <dl className="font-mono text-sm space-y-2 border-t border-line pt-4">
          {yaInscripto.numero && (
            <div className="flex justify-between">
              <dt className="text-ink-3">N° de inscripción</dt>
              <dd className="font-semibold">{yaInscripto.numero}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-ink-3">Forma de registro</dt>
            <dd className="text-right">
              {yaInscripto.modalidad === 'pago_transferencia'
                ? 'Pago declarado por transferencia'
                : registroSinCosto
                  ? 'Registro sin costo'
                  : 'Preinscripción (pago después)'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-3">{registroSinCosto ? 'Estado' : 'Estado del pago'}</dt>
            <dd className={`text-right font-semibold ${info.rechazada ? 'text-status-no' : info.pendientePago ? 'text-status-warn' : 'text-status-ok'}`}>
              {registroSinCosto
                ? yaInscripto.estado === 'confirmado'
                  ? 'Confirmada'
                  : yaInscripto.estado === 'importado'
                    ? 'Recibida'
                    : yaInscripto.estado === 'rechazado'
                      ? 'Rechazada'
                      : 'Registrada'
                : yaInscripto.estado === 'confirmado'
                  ? 'Confirmado'
                  : yaInscripto.estado === 'importado'
                    ? 'Recibido'
                    : yaInscripto.estado === 'rechazado'
                      ? 'Rechazado'
                      : yaInscripto.estado === 'pagado'
                        ? 'A verificar'
                        : 'Pendiente de pago'}
            </dd>
          </div>
          {yaInscripto.categoria_nombre && (
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">Categoría</dt>
              <dd className="text-right">{yaInscripto.categoria_nombre}</dd>
            </div>
          )}
          {yaInscripto.referencia_transferencia && (
            <div className="flex justify-between gap-4">
              <dt className="text-ink-3">Referencia declarada</dt>
              <dd className="text-right">{yaInscripto.referencia_transferencia}</dd>
            </div>
          )}
          {!(registroSinCosto && yaInscripto.total === 0) && !aDefinir && !info.rechazada && (
            <div className="flex justify-between border-t border-line pt-2 mt-1">
              <dt className="text-ink-3 font-semibold">{debeAbonar && !pagoAVerificar ? 'Falta abonar' : 'Total'}</dt>
              <dd className="font-semibold">
                {fmt(yaInscripto.total, yaInscripto.moneda_codigo)}
              </dd>
            </div>
          )}
        </dl>

        {debeAbonar && (
          depositoPrevia ? (
            <div className="mt-6 rounded-xl border border-ink bg-paper-2 p-5">
              <p className="flex items-center gap-2 label-mono mb-3">
                <Landmark size={15} /> Datos para la transferencia
              </p>
              <p className="font-mono text-sm text-ink-1 whitespace-pre-line">
                {depositoPrevia}
              </p>
              {yaInscripto.numero && (
                <p className="text-[12px] text-ink-3 mt-3">
                  Indicá la referencia <strong>{yaInscripto.numero}</strong> en la transferencia para
                  que podamos identificar tu pago.
                </p>
              )}
            </div>
          ) : (
            <p className="mt-6 text-sm text-ink-2">
              Coordiná el pago {conLaOrganizacion} para confirmar tu inscripción.
            </p>
          )
        )}

        {/* Declarar la transferencia: SÓLO para la preinscripción impaga. Quien ya
            declaró el pago al inscribirse no tiene nada que registrar acá. */}
        {debeAbonar && cfg.permitir_pago_transferencia && (
          <RegistrarPago slug={evento.slug} documento={documento.trim()} monedas={monedas} ocultarImportes={aDefinir} />
        )}

        {/* Copia del comprobante: se envía al mail que ya está guardado en la
            inscripción (mostrado enmascarado). No se puede elegir otro destino. */}
        <div className="mt-6 border-t border-line pt-5">
          {!yaInscripto.mail_mask ? (
            <p className="text-sm text-ink-3">
              No tenemos un correo registrado en tu inscripción, así que no podemos enviarte una
              copia. Consultá {conLaOrganizacion}.
            </p>
          ) : copiaEnviada ? (
            <p className="flex items-start gap-2 rounded-lg border border-status-ok bg-status-ok-bg px-4 py-3 text-sm text-status-ok">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
              <span>
                Te enviamos una copia del registro a{' '}
                <strong className="break-all">{yaInscripto.mail_mask}</strong>. Puede tardar unos
                minutos; revisá también el correo no deseado.
              </span>
            </p>
          ) : confirmandoCopia ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                Vamos a enviar una copia del registro a <strong>{yaInscripto.mail_mask}</strong>, el
                correo de tu inscripción. ¿Confirmás?
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  className="btn-primary flex-1"
                  onClick={enviarCopia}
                  disabled={enviandoCopia}
                >
                  {enviandoCopia ? <Loader2 className="animate-spin" size={16} /> : <Mail size={16} />}
                  {enviandoCopia ? 'Enviando…' : 'Sí, enviar copia'}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setConfirmandoCopia(false)}
                  disabled={enviandoCopia}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setConfirmandoCopia(true)}
            >
              <Mail size={15} />
              Enviarme una copia del registro por mail
            </button>
          )}
        </div>

        <button type="button" className="btn-primary w-full mt-6" onClick={cerrarFormulario}>
          <X size={16} />
          Cerrar Formulario
        </button>
      </div>
    )
  }

  async function enviarCopia() {
    setEnviandoCopia(true)
    try {
      const res = await fetch(`/api/eventos/${evento.slug}/reenviar-acuse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documento: documento.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'No se pudo enviar la copia')
        return
      }
      setCopiaEnviada(true)
      setConfirmandoCopia(false)
    } catch {
      toast.error('Error de conexión')
    } finally {
      setEnviandoCopia(false)
    }
  }

  /**
   * `reinscribir`: viene del botón "Anotarme de nuevo" de una inscripción
   * rechazada. La rechazada no bloquea (65_), así que se sigue al formulario.
   */
  async function verificar(opts?: { reinscribir?: boolean }) {
    const doc = documento.trim()
    if (doc.replace(/[\s.\-]/g, '').length < 6) {
      toast.error('Ingresá una cédula válida')
      return
    }
    if (evento.acceso_con_codigo && codigoAcceso.trim().length < 4) {
      toast.error('Ingresá el código de acceso que te llegó por mail')
      document.getElementById('codigo-acceso')?.focus()
      return
    }
    setRechazo(null)
    setVerificando(true)
    try {
      const res = await fetch(`/api/eventos/${evento.slug}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documento: doc, codigo_acceso: codigoAcceso.trim() }),
      })
      const data = (await res.json()) as ResolucionPublica & { error?: string }
      if (!res.ok) {
        toast.error(data.error ?? 'No se pudo verificar')
        return
      }
      // Ya inscripto: no hay formulario que completar, se le muestra el aviso
      // con su modalidad y estado de pago.
      if (data.inscripcion_previa && !(opts?.reinscribir && data.inscripcion_previa.estado === 'rechazado')) {
        setYaInscripto(data.inscripcion_previa)
        return
      }
      // No está en el padrón y la cédula no verifica: es un error de tipeo. Se
      // le avisa acá y no se le abre el formulario (el server lo rechazaría).
      if (data.cedula_invalida) {
        toast.error('La cédula no es válida. Revisá el número.')
        return
      }
      // Política de admisión del evento. El veredicto lo calcula el server; acá
      // sólo se explica, para no hacerle completar todo y chocar al enviar.
      if (!data.puede_inscribirse) {
        setRechazo(motivoNoPuedeInscribirse(evento.registro_permitido, evento.email_contacto))
        return
      }
      // Cada verificación arranca de cero: lo que haya en los campos es de la
      // cédula anterior, no de esta persona (ver limpiarDatosPersona).
      limpiarDatosPersona()
      setResuelto(data)
      // Pre-seleccionar la categoría que el socio tiene definida en la BD, si
      // está disponible en el evento (y con costo, con tarifa para su tipo).
      let preseleccion = ''
      if (data.categoria_id) {
        if (conCosto) {
          // La tarifa se busca en la moneda elegida: es la única en la que esta
          // inscripción puede quedar.
          const c = evento.categorias.find(
            (x) => x.categoria_id === data.categoria_id && x.moneda_codigo === moneda,
          )
          const precio = c
            ? data.tipo_participante === 'socio'
              ? c.precio_socio
              : c.precio_no_socio
            : null
          if (c && precio != null) preseleccion = data.categoria_id
        } else if (evento.categorias_socio.some((x) => x.id === data.categoria_id)) {
          preseleccion = data.categoria_id
        }
      }
      setCategoriaId(preseleccion)
      // No se pre-rellenan nombre/apellido/mail en claro: el lookup sólo entrega
      // versiones enmascaradas (`*_mask`), que se muestran como placeholder para
      // que el socio se reconozca. Si deja un campo vacío, el server lo completa
      // desde su ficha al inscribir.
      // En un registro sin costo no hay tarifa que anunciar: sólo se confirma la
      // verificación (la distinción socio/no socio sigue importando por el sorteo).
      // Con precio a definir no hay tarifa que anunciar todavía.
      if (data.tipo_participante === 'socio') {
        toast.success(registroSinCosto || aDefinir ? 'Socio al día verificado' : 'Se aplica la tarifa Socio')
      } else {
        toast(
          registroSinCosto || aDefinir ? 'Verificado — completá tus datos' : 'Se aplica la tarifa No socio',
          { icon: 'ℹ️' },
        )
      }
    } catch {
      toast.error('Error de conexión')
    } finally {
      setVerificando(false)
    }
  }

  /** Re-consulta el lookup para traer el detalle de la inscripción ya existente. */
  async function consultarInscripcionPrevia(): Promise<InscripcionPrevia | null> {
    try {
      const res = await fetch(`/api/eventos/${evento.slug}/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documento: documento.trim(), codigo_acceso: codigoAcceso.trim() }),
      })
      if (!res.ok) return null
      const data = (await res.json()) as ResolucionPublica
      return data.inscripcion_previa
    } catch {
      return null
    }
  }

  /**
   * Todo lo obligatorio que sigue sin completar, en el orden en que aparece en el
   * formulario. Se evalúan TODAS las reglas en una pasada, sin cortar en la
   * primera: la persona ve de una vez todo lo que le falta en vez de irlo
   * descubriendo de a un intento.
   *
   * Una sola definición de las reglas para los dos usos: el aviso que aparece
   * recién verificada la cédula (ver `pendientes`) y la validación al enviar. Si
   * se separaran, el aviso podría pedir algo distinto de lo que exige el envío.
   *
   * Para quien está en el padrón, un campo vacío lo completa el server desde su
   * ficha: sólo se exige lo que NO está en la ficha.
   */
  function camposFaltantes(
    modalidad: ModalidadInscripcion,
  ): { campo: CampoObligatorio; label: string }[] {
    const faltan: { campo: CampoObligatorio; label: string }[] = []
    if (!nombre.trim() && !nombreEnFicha) {
      faltan.push({ campo: 'nombre', label: 'Nombre' })
    }
    if (cfg.mostrar_apellido && cfg.apellido_obligatorio && !apellido.trim() && !apellidoEnFicha) {
      faltan.push({ campo: 'apellido', label: 'Apellido' })
    }
    if (cfg.mostrar_email && cfg.email_obligatorio && !mail.trim() && !mailEnFicha) {
      faltan.push({ campo: 'mail', label: 'Email' })
    }
    // Teléfono: obligatorio sólo si el evento lo configuró así (E11a — antes se
    // exigía siempre, sin mirar `telefono_obligatorio`; salvo que ya esté en la
    // ficha del socio).
    if (cfg.mostrar_telefono && cfg.telefono_obligatorio && !telefono.trim() && !telefonoEnFicha) {
      faltan.push({ campo: 'telefono', label: 'Celular' })
    }
    if (categoriaVisible && !categoriaId) {
      faltan.push({ campo: 'categoria', label: 'Categoría' })
    }
    if (esOtros && !categoriaOtros.trim()) {
      faltan.push({ campo: 'categoria_otros', label: 'Tu categoría' })
    }
    if (
      alimentacionVisible &&
      llevaAlimentacion &&
      alimentacionTipo === ALIM_OTROS &&
      !alimentacionOtros.trim()
    ) {
      faltan.push({ campo: 'alimentacion_otros', label: 'Tipo de alimentación' })
    }
    // "Pago realizado": la referencia de la transferencia es obligatoria.
    if (modalidad === 'pago_transferencia' && !referenciaTransferencia.trim()) {
      faltan.push({ campo: 'referencia', label: 'Referencia de la transferencia' })
    }
    return faltan
  }

  /** La inscripción lleva algo que conviene mirar antes de mandar: documentos o anotaciones. */
  const pideRevision =
    evento.documentos_requeridos.length > 0 || evento.anotaciones_campos.some((c) => c.visibilidad === 'persona')

  /** Lo que muestra "Revisá tu presentación", con los mismos valores que ve el formulario. */
  function fotoRevision(alimTipoFinal: string) {
    const nombreCompleto = [nombre.trim() || nombreFicha || '', apellido.trim() || apellidoFicha || ''].filter(Boolean).join(' ')
    const datos: { etiqueta: string; valor: string }[] = [
      { etiqueta: 'Cédula', valor: documento.trim() },
      { etiqueta: 'Nombre', valor: nombreCompleto },
    ]
    const mailVer = mail.trim() || mailFicha || ''
    const telVer = telefono.trim() || telefonoFicha || ''
    if (cfg.mostrar_email || mailVer) datos.push({ etiqueta: 'Mail', valor: mailVer })
    if (cfg.mostrar_telefono || telVer) datos.push({ etiqueta: 'Celular', valor: telVer })
    if (categoriaVisible && categoriaElegidaNombre) datos.push({ etiqueta: 'Categoría', valor: categoriaElegidaNombre })
    if (llevaTransporteEfectivo) datos.push({ etiqueta: 'Transporte', valor: 'Sí' })
    if (llevaAlimentacion) datos.push({ etiqueta: 'Alimentación', valor: alimTipoFinal || 'Sí' })
    if (participaSorteoEfectivo) datos.push({ etiqueta: 'Sorteo', valor: 'Participa' })
    return {
      nombre: nombreCompleto,
      datos,
      anotaciones: evento.anotaciones_campos
        .filter((c) => c.visibilidad === 'persona')
        .map((c) => ({ nombre: c.nombre, valor: (anotVal[c.id] ?? '').trim() })),
      documentos: evento.documentos_requeridos.map((r) => ({
        id: r.id, nombre: r.nombre, obligatorio: r.obligatorio, archivos: docsSel[r.id] ?? [],
      })),
    }
  }

  /**
   * `confirmado`: viene de "Revisá tu presentación". Sin eso, una inscripción
   * con documentos o anotaciones primero abre la revisión y no manda nada.
   */
  async function enviar(modalidad: ModalidadInscripcion, confirmado = false) {
    // Tipo de alimentación: nunca vacío si el evento ofrece opciones (el select
    // arranca en "Sin restricción"). Sólo hay que exigir el texto de "Otros".
    const alimTipoFinal = llevaAlimentacion
      ? alimentacionTipo === ALIM_OTROS
        ? alimentacionOtros.trim()
        : alimentacionTipo
      : ''

    const faltan = camposFaltantes(modalidad)
    if (faltan.length > 0) {
      setFaltantes(new Set(faltan.map((f) => f.campo)))
      toast.error(
        faltan.length === 1
          ? `Falta completar: ${faltan[0].label}`
          : `Faltan completar: ${enumerar(faltan.map((f) => f.label))}`,
      )
      // Al primero que falta, para que el resaltado se vea aunque haya quedado
      // fuera de pantalla. El foco va sin scroll propio: ya lo hizo el anterior.
      const ancla = document.getElementById(ANCLA[faltan[0].campo])
      ancla?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (ancla instanceof HTMLInputElement) ancla.focus({ preventScroll: true })
      return
    }
    setFaltantes(new Set())

    // Anotaciones (87_): los obligatorios, completos.
    const anotFaltan = anotacionesSinCompletar(evento.anotaciones_campos, anotVal)
    if (anotFaltan.length > 0) {
      setAnotResaltar(true)
      toast.error(`Completá: ${enumerar(anotFaltan.map((c) => c.nombre))}`)
      document.getElementById('anotaciones-bloque')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }

    // Documentación (87_): un obligatorio sin archivo sólo pasa si dijo que lo manda después.
    const docsFaltan = obligatoriosSinElegir(evento.documentos_requeridos, docsSel)
    // Presentación única (88_): no hay "después".
    if (docsFaltan.length > 0 && (!docsDespues || evento.presentacion_unica)) {
      setDocsResaltar(true)
      toast.error(`Falta adjuntar: ${enumerar(docsFaltan.map((d) => d.nombre))}`)
      document.getElementById('documentos-bloque')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }

    if (pideRevision && !confirmado) {
      setRevision({ modalidad, ...fotoRevision(alimTipoFinal) })
      return
    }

    setEnviando(true)
    try {
      // Los archivos se suben antes: la inscripción viaja con sus rutas. Si uno
      // falla no se inscribe —que no quede anotada creyendo que mandó todo—.
      const documentosSubidos: ArchivoDocumentoCliente[] = []
      const aSubir = evento.documentos_requeridos.flatMap((r) => (docsSel[r.id] ?? []).map((f) => ({ r, f })))
      for (const [i, { r, f }] of aSubir.entries()) {
        setSubiendoDocs(`Subiendo documentación (${i + 1} de ${aSubir.length})…`)
        const up = await subirArchivoDocumento(`/api/eventos/${evento.slug}/documentos/subida`, r.id, f, {
          documento: documento.trim(), codigo_acceso: codigoAcceso.trim(),
        })
        if ('error' in up) {
          toast.error(up.error)
          return
        }
        documentosSubidos.push(up)
      }
      setSubiendoDocs(null)
      const res = await fetch(`/api/eventos/${evento.slug}/inscribir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documento: documento.trim(),
          nombre: nombre.trim(),
          apellido: apellido.trim(),
          mail: mail.trim(),
          telefono: telefono.trim(),
          categoria_id: esOtros ? '' : categoriaId,
          categoria_otros: esOtros ? categoriaOtros.trim() : '',
          lleva_transporte: llevaTransporteEfectivo,
          lleva_alimentacion: llevaAlimentacion,
          alimentacion_tipo: alimTipoFinal,
          participa_sorteo: participaSorteoEfectivo,
          referencia_transferencia: referenciaTransferencia.trim(),
          modalidad,
          // Moneda de toda la inscripción. El server la re-valida contra las
          // monedas del evento y recalcula los importes: acá sólo se declara.
          moneda_codigo: moneda,
          // Fase 3: la tienda y las cuotas. El server re-decide precio, cupo y plan.
          items: itemsElegidos.map((it) => ({ concepto_id: it.concepto.id, cantidad: it.sel.cantidad, opcion: it.sel.opcion || null })),
          planes: planesElegidos,
          codigo_acceso: codigoAcceso.trim(),
          documentos: documentosSubidos,
          anotaciones: anotVal,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        // 409 por cédula ya inscripta (se inscribió en otra pestaña / antes de
        // que verificara): mismo aviso que en el paso de verificación, no un
        // toast que se va.
        if (res.status === 409) {
          const previa = await consultarInscripcionPrevia()
          if (previa) {
            setRevision(null)
            setYaInscripto(previa)
            return
          }
          // U3: el cupo del EVENTO se completó justo antes de terminar de
          // procesar el envío (perdió la carrera contra otra inscripción). Un
          // toast que se va deja el formulario entero esperando un reintento
          // que sólo va a volver a fallar: se reemplaza por la tarjeta de
          // "cerrado". El cupo de TRANSPORTE es distinto — ahí sí alcanza el
          // toast, porque la persona puede reintentar sin marcarlo.
          if (data.error === 'Se completó el cupo del evento') {
            setRevision(null)
            setCupoAgotado(true)
            return
          }
        }
        toast.error(data.error ?? 'No se pudo registrar')
        return
      }
      // `mail_mask` viaja aparte de `inscripcion` (E9): es del sobre de la
      // respuesta, no del registro guardado.
      setRevision(null)
      setResultado({
        ...(data.inscripcion as Resultado),
        mail_mask: (data.mail_mask as string | null) ?? null,
        documentacion: (data.documentacion as Resultado['documentacion']) ?? null,
      })
    } catch {
      toast.error('Error de conexión')
    } finally {
      setEnviando(false)
      setSubiendoDocs(null)
    }
  }

  // Ninguna modalidad habilitada: no se puede inscribir por la web.
  if (modalidadesDisponibles.length === 0) {
    return (
      <div className="card p-8 text-center rise">
        <p className="font-display text-2xl font-medium mb-2">Inscripción no disponible</p>
        <p className="text-ink-2">La inscripción online de este evento no está habilitada. Consultá {conLaOrganizacion}.</p>
      </div>
    )
  }

  // Pantalla de elección (sólo si hay más de una opción y no se eligió aún).
  if (!modalidadElegida) {
    const opcion = (
      onClick: () => void,
      icono: React.ReactNode,
      titulo: string,
      detalle: string,
    ) => (
      <button
        type="button"
        className="w-full text-left rounded-xl border border-line hover:border-ink transition p-5 flex items-start gap-4"
        onClick={onClick}
      >
        {icono}
        <span>
          <span className="block font-medium text-lg">{titulo}</span>
          <span className="block text-sm text-ink-2 mt-0.5">{detalle}</span>
        </span>
      </button>
    )
    return (
      <div className="rise space-y-5">
        {/* La moneda va primero: define los precios de todo lo que sigue. */}
        {selectorMoneda}
        <p className="label-mono">¿Qué querés hacer?</p>
        {pagoRealizadoDisponible &&
          opcion(
            () => setModalidadElegida('pago_realizado'),
            <Landmark size={22} className="mt-0.5 shrink-0" />,
            'Ya realicé el pago',
            'Transferiste y querés registrar el pago. Te vamos a pedir la referencia del comprobante.',
          )}
        {preinscripcionDisponible &&
          opcion(
            () => setModalidadElegida('preinscripcion'),
            <CalendarClock size={22} className="mt-0.5 shrink-0" />,
            pagoPorDeposito ? 'Inscribirme y pagar por depósito' : 'Preinscripción (pago después)',
            pagoPorDeposito
              ? 'Te inscribís ahora y te mandamos por mail la cuenta de la organización y tu referencia de inscripción, para escribirla en el depósito.'
              : `Reservás tu cupo ahora y coordinás el pago ${conLaOrganizacionTexto} más adelante.`,
          )}
        {/* No inscribe: declara la transferencia de una preinscripción ya hecha. */}
        {registrarPagoDisponible &&
          opcion(
            () => setModalidadElegida('registrar_pago'),
            <Receipt size={22} className="mt-0.5 shrink-0" />,
            'Ya me inscribí — sólo registrar mi pago',
            'Te preinscribiste antes y ahora transferiste. Registrá la referencia para que la organización confirme tu lugar.',
          )}
      </div>
    )
  }

  // Registro de pago de una preinscripción previa: no pasa por el formulario de
  // inscripción, sólo pide cédula + referencia.
  if (modalidadElegida === 'registrar_pago') {
    return (
      <RegistrarPago
        slug={evento.slug}
        monedas={monedas}
        onVolver={() => setModalidadElegida(modalidadUnica)}
        ocultarImportes={aDefinir}
      />
    )
  }

  const esPagoRealizado = modalidadElegida === 'pago_realizado'

  // Lo que le queda por completar, recalculado en cada render: aparece como aviso
  // en cuanto se verifica la cédula (antes sólo se enteraba al intentar enviar) y
  // se va achicando a medida que completa, hasta desaparecer. Es una guía, no un
  // error: el resaltado rojo de los campos sigue saliendo sólo si intenta enviar.
  const pendientes = resuelto
    ? camposFaltantes(esPagoRealizado ? 'pago_transferencia' : 'reserva')
    : []

  // Verbo de la acción según el evento: en un registro sin costo nadie "se
  // inscribe", sólo se registra.
  const accion = registroSinCosto ? 'registrarte' : 'inscribirte'

  // Título del bloque "no socio". Pedir datos sólo si de verdad falta alguno:
  // quien está en el padrón (típicamente el socio con cuotas pendientes) los
  // tiene todos en la ficha y no tiene nada que completar —ahí "Completá tus
  // datos" contradice lo que está viendo—. La tarifa sigue aplicando en los dos
  // casos; el aviso de cuotas no (ver `socioConDeuda`).
  const tituloNoSocio =
    pendientes.length === 0
      ? `Ya podés ${accion}`
      : hayDatosEnFicha
        ? `Completá lo que falta para ${accion}`
        : `Completá tus datos para ${accion}`

  return (
    <div className="rise space-y-8">
      {/* Modalidad elegida (con opción de cambiar si hay más de una) */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper-2 px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-mono">
          {esPagoRealizado ? <Landmark size={15} /> : <CalendarClock size={15} />}
          {esPagoRealizado
            ? 'Ya realicé el pago'
            : registroSinCosto
              ? 'Registro'
              : pagoPorDeposito
                ? 'Inscribirme y pagar por depósito'
                : 'Preinscripción (pago después)'}
        </span>
        {/* Hay pantalla de elección a la que volver (no se auto-eligió una única opción). */}
        {modalidadUnica == null && (
          <button
            type="button"
            className="btn-ghost text-sm"
            onClick={() => { setModalidadElegida(null); setResuelto(null) }}
            disabled={enviando}
          >
            Cambiar
          </button>
        )}
      </div>

      {/* La moneda sigue eligible acá: cuando hay una sola modalidad no existe
          la pantalla de elección, y aun habiéndola los precios recién aparecen
          después de verificar la cédula. */}
      {selectorMoneda}

      {/* Paso 1 — Cédula */}
      <div>
        <label htmlFor="documento" className="label-mono block mb-1">Cédula</label>
        <div className="flex items-end gap-3">
          <input
            id="documento"
            inputMode="numeric"
            className="field"
            placeholder="1.234.567-2"
            value={documento}
            onChange={(e) => {
              setDocumento(e.target.value)
              // Otra cédula = otra persona: se cierra el paso 2 y se descarta lo
              // que hubiera escrito la anterior (incluido un rechazo previo).
              setResuelto(null)
              setRechazo(null)
              limpiarDatosPersona()
            }}
            // U2: Enter en el input dispara la misma acción que el botón — sin
            // esto había que ir a buscar el mouse para algo tan básico como
            // confirmar la cédula tipeada.
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                verificar()
              }
            }}
            disabled={verificando}
          />
          {!evento.acceso_con_codigo && (
            <button type="button" className="btn-primary shrink-0" onClick={() => void verificar()} disabled={verificando}>
              {verificando ? <Loader2 className="animate-spin" size={16} /> : <Search size={16} />}
              {verificando ? 'Buscando…' : 'Verificar'}
            </button>
          )}
        </div>
        {/* Ingreso con código (87_): cédula + el código personal del mail. */}
        {evento.acceso_con_codigo && (
          <div className="mt-3">
            <label htmlFor="codigo-acceso" className="label-mono block mb-1">Código de acceso</label>
            <div className="flex items-end gap-3">
              <input
                id="codigo-acceso"
                className="field font-mono uppercase tracking-widest"
                placeholder="El que te llegó por mail"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={20}
                value={codigoAcceso}
                onChange={(e) => {
                  setCodigoAcceso(e.target.value.toUpperCase())
                  setResuelto(null)
                  setRechazo(null)
                  limpiarDatosPersona()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    verificar()
                  }
                }}
                disabled={verificando}
              />
              <button type="button" className="btn-primary shrink-0" onClick={() => void verificar()} disabled={verificando}>
                {verificando ? <Loader2 className="animate-spin" size={16} /> : <Search size={16} />}
                {verificando ? 'Buscando…' : 'Verificar'}
              </button>
            </div>
            <p className="text-[12px] text-ink-3 mt-1">
              Es personal y va en el mail de información del evento.
              {evento.email_contacto ? <> Si no lo tenés, escribí a <span className="break-all">{evento.email_contacto}</span>.</> : null}
            </p>
          </div>
        )}
      </div>

      {/* Rechazado por la política de admisión del evento. Reemplaza al paso 2:
          no hay formulario que completar. La cédula queda editable arriba por si
          se equivocó de número. */}
      {rechazo && (
        <div className="rounded-lg border border-status-warn bg-paper-2 px-4 py-3">
          <p className="flex items-start gap-2 text-sm">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-status-warn" />
            <span className="text-ink-2">{rechazo}</span>
          </p>
        </div>
      )}

      {/* Paso 2 — Datos + categoría (tras verificar) */}
      {resuelto && (
        <form
          className="space-y-7"
          onSubmit={(e) => {
            e.preventDefault()
            enviar(esPagoRealizado ? 'pago_transferencia' : 'reserva')
          }}
        >
          {resuelto.tipo_participante === 'socio' ? (
            <Leyenda html={leyendas.socio}>
              <p className="text-sm text-status-ok font-mono">
                {registroSinCosto
                  ? '✓ Socio al día — Registro sin costo'
                  : '✓ Socio al día — Evento con costo bonificado'}
              </p>
            </Leyenda>
          ) : (
            /* No socio. Cubre tres casos distintos: quien no está en el padrón,
               quien está con un estado que no es de socio (nunca lo fue, o está de
               baja) y el socio con cuotas pendientes. El aviso de cuotas es SÓLO
               para el último: a los otros dos no les aplica y los confunde —"tenés
               cuotas pendientes" a quien nunca fue socio no significa nada—. Ver
               `socio_con_deuda`.
               En un registro sin costo no se menciona tarifa —no la hay—, así que
               al no socio sin deuda le queda sólo el título. */
            <Leyenda html={leyendas.no_socio}>
              <div className="rounded-lg border border-line bg-paper-2 px-4 py-3">
                <p className="font-medium">{tituloNoSocio}</p>
                {(!registroSinCosto || socioConDeuda) && (
                  <p className="flex items-start gap-2 text-sm text-ink-2 mt-1">
                    <Info size={15} className="mt-0.5 shrink-0" />
                    <span>
                      {!registroSinCosto && (
                        <>
                          Se aplica la tarifa <strong>No socio</strong>.{' '}
                        </>
                      )}
                      {socioConDeuda &&
                        `Si sos socio y tenés cuotas pendientes, consultá ${conLaOrganizacionTexto}.`}
                    </span>
                  </p>
                )}
              </div>
            </Leyenda>
          )}

          {hayDatosEnFicha && (
            <Leyenda html={leyendas.datos_ficha}>
              <p className="flex items-start gap-2 text-[13px] text-ink-2 border border-line rounded-lg bg-paper-2 px-4 py-3">
                <Info size={15} className="mt-0.5 shrink-0" />
                {fichaEnClaro ? (
                  <span>
                    Estos son los datos de tu ficha. No se pueden editar acá: si alguno cambió,
                    escribinos por correo y lo actualizamos. Sólo tenés que completar lo que falte.
                  </span>
                ) : (
                  <span>
                    Tus datos ya están registrados (los mostramos parcialmente para que los
                    reconozcas) y no se pueden editar acá: usamos los de tu ficha, y el mail de
                    confirmación llega con tus datos reales. Sólo tenés que completar lo que falte.
                    Si alguno cambió, escribinos por correo y lo actualizamos.
                  </span>
                )}
              </p>
            </Leyenda>
          )}

          {/* Lo que le falta, desde la verificación misma: así sabe de entrada qué
              tiene que tener a mano y no se lo descubre recién al enviar. Se
              recalcula solo (ver `pendientes`) y desaparece cuando está completo. */}
          {pendientes.length > 0 && (
            <div className="flex items-start gap-3 rounded-lg border border-status-warn border-l-4 bg-status-warn-bg px-4 py-3.5">
              <AlertCircle size={19} className="mt-px shrink-0 text-status-warn" />
              <div>
                {/* El mono en mayúsculas se escribe con utilidades y no con
                    .label-mono: esa clase va sin capa y le ganaría al color. */}
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-status-warn">
                  {pendientes.length === 1
                    ? 'Falta un dato'
                    : `Faltan ${pendientes.length} datos`}
                </p>
                <p className="mt-1 text-sm font-medium text-status-warn">
                  Completá{' '}
                  <strong className="font-semibold underline decoration-status-warn/40 underline-offset-2">
                    {enumerar(pendientes.map((p) => p.label))}
                  </strong>{' '}
                  para poder {accion}.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <label htmlFor="nombre" className="label-mono block mb-1">Nombre</label>
              {nombreEnFicha ? (
                <DatoDeFicha id="nombre" valor={nombreFicha!} />
              ) : (
                <input
                  id="nombre"
                  className={claseField('nombre')}
                  aria-invalid={falta('nombre')}
                  aria-describedby={falta('nombre') ? 'nombre-error' : undefined}
                  autoComplete="given-name"
                  value={nombre}
                  onChange={(e) => { setNombre(e.target.value); limpiarFalta('nombre') }}
                  required
                />
              )}
              {falta('nombre') && <p id="nombre-error" className="msg-error">Completá tu nombre</p>}
            </div>
            {cfg.mostrar_apellido && (
              <div>
                <label htmlFor="apellido" className="label-mono block mb-1">
                  Apellido{cfg.apellido_obligatorio && !apellidoEnFicha ? ' *' : ''}
                </label>
                {apellidoEnFicha ? (
                  <DatoDeFicha id="apellido" valor={apellidoFicha!} />
                ) : (
                  <input
                    id="apellido"
                    className={claseField('apellido')}
                    aria-invalid={falta('apellido')}
                    aria-describedby={falta('apellido') ? 'apellido-error' : undefined}
                    autoComplete="family-name"
                    value={apellido}
                    onChange={(e) => { setApellido(e.target.value); limpiarFalta('apellido') }}
                    required={cfg.apellido_obligatorio}
                  />
                )}
                {falta('apellido') && <p id="apellido-error" className="msg-error">Completá tu apellido</p>}
              </div>
            )}
            {cfg.mostrar_email && (
              <div>
                <label htmlFor="mail" className="label-mono block mb-1">
                  Email{cfg.email_obligatorio && !mailEnFicha ? ' *' : ''}
                </label>
                {mailEnFicha ? (
                  <DatoDeFicha id="mail" valor={mailFicha!} />
                ) : (
                  <input
                    id="mail"
                    type="email"
                    className={claseField('mail')}
                    aria-invalid={falta('mail')}
                    aria-describedby={falta('mail') ? 'mail-error' : undefined}
                    autoComplete="email"
                    value={mail}
                    onChange={(e) => { setMail(e.target.value); limpiarFalta('mail') }}
                    placeholder="tu@correo.com"
                    required={cfg.email_obligatorio}
                  />
                )}
                {falta('mail') && <p id="mail-error" className="msg-error">Completá tu email</p>}
              </div>
            )}
            {cfg.mostrar_telefono && (
              <div>
                <label htmlFor="telefono" className="label-mono block mb-1">
                  {/* E11a: el asterisco sigue la obligatoriedad que setea el
                      evento (`telefono_obligatorio`), no un hardcode — antes se
                      mostraba (y se exigía) siempre que no viniera de la ficha. */}
                  Celular{cfg.telefono_obligatorio && !telefonoEnFicha ? ' *' : ''}
                </label>
                {telefonoEnFicha ? (
                  <DatoDeFicha id="telefono" valor={telefonoFicha!} />
                ) : (
                  <input
                    id="telefono"
                    type="tel"
                    inputMode="tel"
                    className={claseField('telefono')}
                    aria-invalid={falta('telefono')}
                    aria-describedby={falta('telefono') ? 'telefono-error' : undefined}
                    autoComplete="tel"
                    value={telefono}
                    onChange={(e) => { setTelefono(e.target.value); limpiarFalta('telefono') }}
                    placeholder="099 123 456"
                    required={cfg.telefono_obligatorio}
                  />
                )}
                {falta('telefono') && <p id="telefono-error" className="msg-error">Completá tu celular</p>}
              </div>
            )}
          </div>

          {categoriaVisible && (
          <fieldset>
            <legend className="label-mono mb-3">
              Categoría{conCosto && !aDefinir ? ` · tarifa ${tipo === 'socio' ? 'Socio' : 'No socio'}` : ''}
            </legend>
            <div
              id="categoria-bloque"
              className={['space-y-3', falta('categoria') ? 'bloque-error' : ''].filter(Boolean).join(' ')}
            >
              {opcionesCategoria.map((c) => {
                // Sólo se deshabilita por falta de precio en eventos con costo.
                const disabled = conCosto && c.precio == null
                const selected = categoriaId === c.id
                return (
                  <label
                    key={c.id}
                    className={[
                      'flex items-center justify-between gap-4 p-4 rounded-xl border cursor-pointer transition',
                      disabled
                        ? 'border-line opacity-50 cursor-not-allowed'
                        : selected
                          ? 'border-ink bg-paper-2 shadow-[2px_2px_0_var(--color-ink)]'
                          : 'border-line hover:border-ink',
                    ].join(' ')}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="categoria"
                        className="accent-amber-deep"
                        value={c.id}
                        checked={selected}
                        disabled={disabled}
                        onChange={() => { setCategoriaId(c.id); limpiarFalta('categoria') }}
                      />
                      <span className="font-medium">{c.nombre}</span>
                    </div>
                    {conCosto && !aDefinir && (
                      <span className="font-mono font-semibold">
                        {c.precio != null ? fmt(c.precio) : '—'}
                      </span>
                    )}
                  </label>
                )
              })}

              {/* Otros — categoría libre escrita por el participante */}
              {permitirOtros && (
                <label
                  className={[
                    'flex items-center justify-between gap-4 p-4 rounded-xl border cursor-pointer transition',
                    esOtros
                      ? 'border-ink bg-paper-2 shadow-[2px_2px_0_var(--color-ink)]'
                      : 'border-line hover:border-ink',
                  ].join(' ')}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="categoria"
                      className="accent-amber-deep"
                      value={OTROS}
                      checked={esOtros}
                      onChange={() => { setCategoriaId(OTROS); limpiarFalta('categoria') }}
                    />
                    <span className="font-medium">Otros</span>
                  </div>
                  {conCosto && !aDefinir && precioMaxOtros != null && (
                    <span className="font-mono font-semibold">
                      {fmt(precioMaxOtros)}
                    </span>
                  )}
                </label>
              )}

              {permitirOtros && esOtros && (
                <div className="pl-4">
                  <input
                    id="categoria-otros"
                    className={claseField('categoria_otros')}
                    aria-invalid={falta('categoria_otros')}
                    aria-describedby={falta('categoria_otros') ? 'categoria-otros-error' : undefined}
                    placeholder="Escribí tu categoría"
                    value={categoriaOtros}
                    onChange={(e) => { setCategoriaOtros(e.target.value); limpiarFalta('categoria_otros') }}
                    maxLength={60}
                    autoFocus
                  />
                  {falta('categoria_otros') && <p id="categoria-otros-error" className="msg-error">Escribí tu categoría</p>}
                  {conCosto && !aDefinir && precioMaxOtros != null && (
                    <p className="mt-2 text-[11px] font-mono text-ink-3">
                      Se aplica la tarifa {tipo === 'socio' ? 'Socio' : 'No socio'} más alta del evento
                      ({fmt(precioMaxOtros)}).
                    </p>
                  )}
                </div>
              )}

              {/* Cambio de categoría respecto de la ficha (ver `categoriaCambiada`). */}
              {categoriaCambiada && (
                <p className="flex items-start gap-2 rounded-lg border border-status-warn bg-status-warn-bg px-4 py-3 text-sm text-status-warn">
                  <AlertCircle size={17} className="mt-0.5 shrink-0" />
                  <span>
                    En tu ficha figurás como <strong>{categoriaFicha!.nombre}</strong> y elegiste{' '}
                    <strong>{categoriaElegidaNombre || 'otra categoría'}</strong>. Tu ficha no se
                    cambia sola: la organización revisa el cambio antes de aplicarlo. Si fue un
                    error, volvé a marcar {categoriaFicha!.nombre}.
                  </span>
                </p>
              )}
            </div>
          </fieldset>
          )}

          {transporteVisible && (
            <div className="border-t border-line pt-5">
              {/* Barra de cupo de transporte (sólo si el transporte tiene tope). */}
              {transp.completo ? (
                <div className="mb-4 max-w-[16rem]">
                  <span className="block mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-status-no">
                    Transporte completo
                  </span>
                  <div className="h-2 rounded-full bg-paper-3 overflow-hidden">
                    <div className="h-full rounded-full bg-status-no" style={{ width: '100%' }} />
                  </div>
                </div>
              ) : (
                transp.ocupacion_nivel && (
                  <div className="mb-4 max-w-[16rem]">
                    <span
                      className={`block mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium ${BARRA_TRANSPORTE[transp.ocupacion_nivel].texto_cls}`}
                    >
                      {BARRA_TRANSPORTE[transp.ocupacion_nivel].texto}
                    </span>
                    <div className="h-2 rounded-full bg-paper-3 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${BARRA_TRANSPORTE[transp.ocupacion_nivel].barra_cls}`}
                        style={{ width: BARRA_TRANSPORTE[transp.ocupacion_nivel].fill }}
                      />
                    </div>
                  </div>
                )
              )}
              <label
                className={`flex items-start gap-3 ${transp.completo ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  className="accent-amber-deep w-4 h-4 mt-1"
                  checked={llevaTransporte && !transp.completo}
                  disabled={transp.completo}
                  onChange={(e) => setLlevaTransporte(e.target.checked)}
                />
                <span>
                  <span className="font-medium">Necesito transporte</span>
                  {transp.completo && (
                    <span className="block text-sm text-status-no mt-0.5">
                      Se agotaron los lugares de transporte. Podés inscribirte al evento sin transporte.
                    </span>
                  )}
                  {transp.descripcion && (
                    <span className="block text-sm text-ink-2 mt-0.5">{transp.descripcion}</span>
                  )}
                  <span className="block text-sm font-mono text-ink-2 mt-0.5">
                    {transp.con_costo ? (aDefinir ? 'Costo a informar' : fmt(precioTransporte)) : 'Sin costo'}
                  </span>
                </span>
              </label>
            </div>
          )}

          {alimentacionVisible && (
            <div className="border-t border-line pt-5 space-y-3">
              <label className={`flex items-start gap-3 ${alim.completo ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  className="accent-amber-deep w-4 h-4 mt-1"
                  checked={llevaAlimentacion && !alim.completo}
                  disabled={alim.completo}
                  onChange={(e) => setLlevaAlimentacion(e.target.checked)}
                />
                <span>
                  <span className="font-medium">Reservar alimentación</span>
                  {alim.completo && (
                    <span className="block text-sm text-status-no mt-0.5">
                      Se completaron los lugares de alimentación. Podés inscribirte al evento sin alimentación.
                    </span>
                  )}
                  {alim.descripcion && (
                    <span className="block text-sm text-ink-2 mt-0.5">{alim.descripcion}</span>
                  )}
                  <span className="block text-sm font-mono text-ink-2 mt-0.5">
                    {alim.con_costo ? (aDefinir ? 'Costo a informar' : fmt(precioAlimentacion)) : 'Sin costo'}
                  </span>
                </span>
              </label>

              {/* El desplegable arranca en "Sin restricción" (siempre la 1ª opción,
                  la garantiza el server): elegir otro tipo es opcional. */}
              {llevaAlimentacion && alim.opciones.length > 0 && (
                <div className="pl-7">
                  <label htmlFor="alim-tipo" className="label-mono block mb-1">Tipo de alimentación</label>
                  <select
                    id="alim-tipo"
                    className="field"
                    value={alimentacionTipo}
                    onChange={(e) => setAlimentacionTipo(e.target.value)}
                  >
                    {alim.opciones.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                    <option value={ALIM_OTROS}>Otros</option>
                  </select>
                  {alimentacionTipo === ALIM_OTROS && (
                    <>
                      <input
                        id="alimentacion-otros"
                        className={claseField('alimentacion_otros', 'mt-2')}
                        aria-invalid={falta('alimentacion_otros')}
                        aria-describedby={falta('alimentacion_otros') ? 'alimentacion-otros-error' : undefined}
                        placeholder="Especificá tu preferencia"
                        value={alimentacionOtros}
                        onChange={(e) => { setAlimentacionOtros(e.target.value); limpiarFalta('alimentacion_otros') }}
                        maxLength={60}
                        autoFocus
                      />
                      {falta('alimentacion_otros') && (
                        <p id="alimentacion-otros-error" className="msg-error">Especificá tu preferencia</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Fase 3 de conceptos: la tienda (agregados) y la forma de pago. */}
          <TiendaConceptos
            conceptos={agregadosOfrecidos}
            seleccion={agregados}
            onChange={setAgregados}
            precio={(c) => precioAgregado(c)}
            fmt={(n) => fmt(n)}
            aDefinir={aDefinir}
          />
          {modoTotal && (
            <FormaDePagoTotal
              lineas={lineasCuotas}
              n={cuotasDe(lineasCuotas.find((l) => l.concepto.plan_total)?.concepto)}
              maxN={maxCuotasTotal}
              onChange={(n) => setCuotasSel({ [CUOTAS_TOTAL]: n })}
              fmt={(n) => fmt(n)}
              fechaBase={hoyUruguay()}
              soloContado={soloContado}
            />
          )}
          {!modoTotal && <FormaDePago
            lineas={lineasCuotas}
            cuotas={cuotasSel}
            onChange={setCuotasSel}
            fmt={(n) => fmt(n)}
            fechaBase={hoyUruguay()}
            soloContado={soloContado}
          />}

          {/* Sorteo: opt-in, no cambia el total. Se ofrece SÓLO a quien puede
              participar; al resto se le informa o se le oculta según el caso (ver
              el bloque siguiente). Si el sorteo es para todos, todos son
              elegibles y lo ven igual. */}
          {sorteoElegible && (
            <div className="border-t border-line pt-5 space-y-3">
              {sorteo.completo ? (
                <div className="mb-4 max-w-[16rem]">
                  <span className="block mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-status-no">
                    Sorteo completo
                  </span>
                  <div className="h-2 rounded-full bg-paper-3 overflow-hidden">
                    <div className="h-full rounded-full bg-status-no" style={{ width: '100%' }} />
                  </div>
                </div>
              ) : (
                sorteo.ocupacion_nivel && (
                  <div className="mb-4 max-w-[16rem]">
                    <span
                      className={`block mb-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium ${BARRA_SORTEO[sorteo.ocupacion_nivel].texto_cls}`}
                    >
                      {BARRA_SORTEO[sorteo.ocupacion_nivel].texto}
                    </span>
                    <div className="h-2 rounded-full bg-paper-3 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${BARRA_SORTEO[sorteo.ocupacion_nivel].barra_cls}`}
                        style={{ width: BARRA_SORTEO[sorteo.ocupacion_nivel].fill }}
                      />
                    </div>
                  </div>
                )
              )}

              {soloSorteo ? (
                /* Modo solo sorteo: no hay casilla que tildar. Lo único que el
                   evento hace es el sorteo, así que en lugar de ofrecer un
                   opt-in se afirma lo que va a pasar al enviar el formulario.
                   La leyenda propia del evento se respeta igual. */
                <div className="flex items-start gap-3">
                  <Gift className="w-4 h-4 mt-1 shrink-0 text-amber-deep" />
                  <span>
                    <span className="font-medium">Al registrarte entrás al sorteo</span>
                    {leyendas.sorteo ? (
                      <span
                        className="block text-sm text-ink-2 mt-0.5 evento-html"
                        dangerouslySetInnerHTML={{ __html: leyendas.sorteo }}
                      />
                    ) : (
                      <span className="block text-sm text-ink-2 mt-0.5">
                        Te asignamos un número y te lo enviamos por correo. No hay
                        nada más que hacer.
                      </span>
                    )}
                    {sorteo.descripcion && (
                      <span className="block text-sm text-ink-2 mt-0.5">{sorteo.descripcion}</span>
                    )}
                    <span className="block text-sm text-ink-2 mt-0.5">{textoCuposSorteo(sorteo)}</span>
                  </span>
                </div>
              ) : (
              <label
                className={`flex items-start gap-3 ${sorteo.completo ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  className="accent-amber-deep w-4 h-4 mt-1"
                  checked={participaSorteoEfectivo}
                  disabled={sorteo.completo}
                  onChange={(e) => setParticipaSorteo(e.target.checked)}
                />
                <span>
                  <span className="font-medium">Quiero participar del sorteo</span>
                  {sorteo.completo ? (
                    /* Mensaje de estado, no se puede personalizar: informa que el
                       rango se agotó. */
                    <span className="block text-sm text-status-no mt-0.5">
                      Se agotaron los números del sorteo. Podés inscribirte al evento igual.
                    </span>
                  ) : leyendas.sorteo ? (
                    <span
                      className="block text-sm text-ink-2 mt-0.5 evento-html"
                      dangerouslySetInnerHTML={{ __html: leyendas.sorteo }}
                    />
                  ) : (
                    <span className="block text-sm text-ink-2 mt-0.5">
                      Te asignamos un número y te lo enviamos por correo. Sin costo.
                    </span>
                  )}
                  {sorteo.descripcion && (
                    <span className="block text-sm text-ink-2 mt-0.5">{sorteo.descripcion}</span>
                  )}
                  <span className="block text-sm text-ink-2 mt-0.5">{textoCuposSorteo(sorteo)}</span>
                </span>
              </label>
              )}
            </div>
          )}

          {/* No elegible por tener cuotas pendientes. Se le anuncia el sorteo sin
              ofrecerle el opt-in: es el único caso en que informar sirve para algo
              —estando al día participaría— y funciona como recordatorio de ponerse
              al día. A quien no es socio (no está en el padrón, o su estado de
              registro no es de socio) no se le muestra nada: no hay nada que pueda
              hacer con esa información y el aviso de cuotas no le aplica.

              Sin barra de ocupación ni aviso de "sorteo completo": a quien no
              puede pedir número no le importa cuántos quedan, y la barra sería un
              oráculo gratis. */}
          {sorteoVisible && !sorteoElegible && socioConDeuda && (
            <div className="border-t border-line pt-5">
              <div className="flex items-start gap-3 text-ink-2">
                <Gift className="w-4 h-4 mt-1 shrink-0" />
                <span>
                  <span className="font-medium">Este evento incluye un sorteo</span>
                  <span className="block text-sm mt-0.5">
                    La participación está reservada a los socios al día. Si tenés cuotas
                    pendientes, consultá {conLaOrganizacion}.
                  </span>
                  {sorteo.descripcion && (
                    <span className="block text-sm mt-0.5">{sorteo.descripcion}</span>
                  )}
                </span>
              </div>
            </div>
          )}

          {cfg.mostrar_total && !aDefinir && (conCosto || transporteImporte > 0 || alimentacionImporte > 0 || otrosImporte > 0) && (
            <div className="border-t border-line pt-4 space-y-1">
              <div className="flex justify-between items-baseline">
                <span className="label-mono">Total</span>
                <span className="font-mono text-xl font-semibold">
                  {fmt(total)}
                </span>
              </div>
              {enCuotasTotal > 0 && (
                <div className="text-sm text-ink-2 text-right font-mono space-y-0.5">
                  {recargoCuotas > 0.005 && (
                    <p>Al contado serían {fmt(total - recargoCuotas)} · el recargo de las cuotas, {fmt(recargoCuotas)}</p>
                  )}
                  <p>
                    {total - enCuotasTotal > 0.005
                      ? `Ahora pagás ${fmt(total - enCuotasTotal)} al contado`
                      : 'No pagás nada al inscribirte'}
                  </p>
                  {vencimientosCuotas.length > 0 && (
                    <p className="text-ink font-semibold">
                      {etiquetaCuotas(vencimientosCuotas.map((q) => q.importe), (n) => fmt(n))}
                      {vencimientosCuotas[0].vencimiento ? `, la primera el ${vencimientosCuotas[0].vencimiento.split('-').reverse().join('/')}` : ''}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {aDefinir && (
            <p className="border-t border-line pt-4 text-sm text-ink-2">
              El costo lo informa la organización. Ahora te preinscribís y reservás tu lugar; el
              importe te lo comunican después.
            </p>
          )}

          <AnotacionesEvento
            campos={evento.anotaciones_campos}
            valores={anotVal}
            onChange={setAnotVal}
            resaltar={anotResaltar}
            deshabilitado={enviando}
          />

          <DocumentosEvento
            requeridos={evento.documentos_requeridos}
            seleccion={docsSel}
            onChange={setDocsSel}
            despues={docsDespues}
            onDespues={setDocsDespues}
            resaltar={docsResaltar}
            deshabilitado={enviando}
            presentacionUnica={evento.presentacion_unica}
          />
          {revision && (
            <RevisionPresentacion
              evento={evento.nombre}
              nombre={revision.nombre}
              datos={revision.datos}
              anotaciones={revision.anotaciones}
              documentos={revision.documentos}
              presentacionUnica={evento.presentacion_unica}
              enviando={enviando}
              progreso={subiendoDocs}
              textoConfirmar={revision.modalidad === 'pago_transferencia'
                ? 'Confirmar inscripción y pago'
                : registroSinCosto && evento.postulacion ? 'Confirmar y enviar postulación' : 'Confirmar y enviar'}
              onVolver={() => setRevision(null)}
              onConfirmar={() => { void enviar(revision.modalidad, true) }}
            />
          )}
          {subiendoDocs && (
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <Loader2 className="animate-spin" size={14} /> {subiendoDocs}
            </p>
          )}

          {/* "Ya realicé el pago": la persona ya transfirió, así que NO se le
              muestran los datos de depósito (no tiene nada que hacer con ellos).
              Sólo se le pide la referencia del comprobante. */}
          {esPagoRealizado ? (
            <div className="space-y-3 border-t border-line pt-5">
              <div>
                <label htmlFor="referencia" className="label-mono block mb-1">
                  Referencia de la transferencia *
                </label>
                <input
                  id="referencia"
                  className={claseField('referencia')}
                  aria-invalid={falta('referencia')}
                  aria-describedby={falta('referencia') ? 'referencia-error' : undefined}
                  placeholder="N° de comprobante de la transferencia que hiciste"
                  value={referenciaTransferencia}
                  onChange={(e) => { setReferenciaTransferencia(e.target.value); limpiarFalta('referencia') }}
                  maxLength={80}
                  disabled={enviando}
                />
                {falta('referencia') && (
                  <p id="referencia-error" className="msg-error">Ingresá la referencia de la transferencia</p>
                )}
              </div>

              <button
                type="button"
                className="btn-primary w-full"
                onClick={() => enviar('pago_transferencia')}
                disabled={enviando}
              >
                {enviando ? <Loader2 className="animate-spin" size={16} /> : <Landmark size={16} />}
                {enviando ? 'Registrando…' : pideRevision ? 'Revisar antes de enviar' : 'Confirmar inscripción y pago'}
              </button>
              <p className="text-[12px] text-ink-3 text-center">
                La organización va a verificar la transferencia para confirmar tu inscripción.
              </p>
            </div>
          ) : (
            <button
              type="button"
              className="btn-primary w-full"
              onClick={() => enviar('reserva')}
              disabled={enviando}
            >
              {enviando ? <Loader2 className="animate-spin" size={16} /> : <Ticket size={16} />}
              {enviando
                ? 'Registrando…'
                : pideRevision
                  ? 'Revisar antes de enviar'
                  : registroSinCosto || pagoPorDeposito
                  ? 'Confirmar inscripción'
                  : 'Confirmar preinscripción'}
            </button>
          )}
          {!esPagoRealizado && pagoPorDeposito && (
            <p className="text-[12px] text-ink-3 text-center -mt-1">
              Al confirmar te mostramos la cuenta y tu referencia, y te las mandamos por mail.
            </p>
          )}

          <div className="text-center">
            <button
              type="button"
              className="btn-ghost"
              onClick={cerrarFormulario}
              disabled={enviando}
            >
              <X size={15} />
              Cerrar Formulario
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

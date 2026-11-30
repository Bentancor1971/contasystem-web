/**
 * Lista de costos de la portada del evento: cuánto sale cada concepto antes de
 * empezar el formulario, agrupado en Inscripción (una fila por categoría),
 * Servicios (locomoción y alimentación) y Opcionales (los agregados), con
 * columnas Socio y No socio. Cada concepto lleva su visual, su descripción, su
 * barra de cupo y, si se puede, en cuántas cuotas. Con más de una moneda, la
 * tabla muestra una por vez (ver CostosTabla).
 *
 * Sólo lee lo que la página ya trae (categorías, extras y conceptos); no
 * calcula nada que el formulario no calcule igual: el precio exacto de cada
 * persona sigue saliendo del formulario, con su categoría y su condición.
 */
import { precioExtra, type EventoPublico } from '@/lib/eventos-types'
import { esModoTotal, generarCronograma, precioConcepto, type ConceptoPublico } from '@/lib/eventos-conceptos'
import type { NivelOcupacion } from './BarraCupo'
import { CostosTabla } from './CostosTabla'

type Tipo = 'socio' | 'no_socio'

/** Un importe por moneda (código → importe); null = sin precio cargado. */
export type Celda = { texto: string } | { importes: Record<string, number> } | null

export interface FilaCosto {
  id: string
  nombre: string
  descripcion: string | null
  visual: Pick<ConceptoPublico, 'visual_tipo' | 'icono' | 'imagen_url' | 'nombre'> | null
  socio: Celda
  no_socio: Celda
  /** "hasta 2 cuotas" — sólo en la fila; la inscripción lo lleva en su grupo. */
  cuotas: string | null
  nivel: NivelOcupacion | null
  completo: boolean
}

export interface GrupoCostos {
  titulo: string
  /** "hasta 3 cuotas (+5 %)": vale para todas las filas del grupo. */
  nota: string | null
  filas: FilaCosto[]
}

export interface CostosEventoDatos {
  grupos: GrupoCostos[]
  /** Hay columna "No socio" (un evento sólo para socios al día no la muestra). */
  conNoSocio: boolean
  /** Aclaración de quién paga la tarifa de socio. */
  notaSocio: string | null
  /** Cuotas sobre el total: "Todo lo que elijas se puede pagar hasta en 3 cuotas…". */
  notaCuotas: string | null
}

function celda(monedas: string[], precio: (moneda: string) => number | null): Celda {
  const importes: Record<string, number> = {}
  for (const m of monedas) {
    const p = precio(m)
    if (p != null) importes[m] = p
  }
  const valores = Object.values(importes)
  if (!valores.length) return null
  if (valores.every((x) => x === 0)) return { texto: 'Sin costo' }
  return { importes }
}

/**
 * Recargo en cuotas, si es el mismo en todas las filas de precio del concepto
 * en la moneda base (en las otras el redondeo lo corre un punto: 72 → 76 da 6 %).
 */
function recargo(c: ConceptoPublico, monedaBase: string): string {
  const pcts = new Set(
    c.precios
      .filter((p) => p.moneda_codigo === monedaBase && p.financiado != null && p.contado > 0)
      .map((p) => Math.round(((p.financiado! / p.contado) - 1) * 100)),
  )
  if (pcts.size !== 1) return ''
  const [pct] = [...pcts]
  return pct > 0 ? ` (+${pct} %)` : ''
}

function textoCuotas(c: ConceptoPublico | undefined, monedaBase: string): string | null {
  // Sobre el total, las cuotas se anuncian una vez arriba; en la fila sólo se
  // marca lo que no entra.
  if (c?.solo_contado) return 'siempre al contado'
  if (c?.plan_total) return null
  if (!c?.permite_financiado || !c.plan || c.plan.cuotas_max < 2) return null
  return `hasta ${c.plan.cuotas_max} cuotas${recargo(c, monedaBase)}`
}

/**
 * Lo que va en la lista. null = no hay nada que mostrar (sin costo, precio a
 * definir, sólo sorteo, o la organización ocultó el total).
 */
export function armarCostos(evento: EventoPublico): CostosEventoDatos | null {
  if (evento.tipo !== 'con_costo' || evento.precio_a_definir || evento.solo_sorteo) return null
  if (!evento.config.mostrar_total) return null
  const monedas = evento.monedas.map((m) => m.codigo)
  const conNoSocio = evento.registro_permitido !== 'socios_al_dia'
  const tipos: Tipo[] = conNoSocio ? ['socio', 'no_socio'] : ['socio']
  const porClave = (clave: string) => evento.conceptos.find((c) => c.clave === clave)
  const nueva = (
    base: Omit<FilaCosto, 'socio' | 'no_socio'>,
    precio: (tipo: Tipo, moneda: string) => number | null,
  ): FilaCosto | null => {
    const f: FilaCosto = { ...base, socio: null, no_socio: null }
    for (const t of tipos) f[t] = celda(monedas, (m) => precio(t, m))
    return f.socio || f.no_socio ? f : null
  }
  const sinCupo = { nivel: null, completo: false }

  // Inscripción: una fila por categoría. Su cupo es el del evento, que ya
  // tiene su barra arriba.
  const cg = porClave('costo_general')
  const inscripcion: FilaCosto[] = []
  // De la más barata a la más cara (precio de socio en la moneda base).
  const precioBase = (id: string) => {
    const c = evento.categorias.find((x) => x.categoria_id === id && x.moneda_codigo === evento.moneda_codigo)
    return c?.precio_socio ?? c?.precio_no_socio ?? Number.MAX_VALUE
  }
  const categorias = [...new Map(evento.categorias.map((c) => [c.categoria_id, c.nombre])).entries()]
    .sort(([a, na], [b, nb]) => precioBase(a) - precioBase(b) || na.localeCompare(nb))
  for (const [id, nombre] of categorias) {
    const f = nueva(
      { id: `cat-${id}`, nombre: categorias.length > 1 ? nombre : 'Inscripción', descripcion: null, visual: null, cuotas: null, ...sinCupo },
      (t, m) => {
        const c = evento.categorias.find((x) => x.categoria_id === id && x.moneda_codigo === m)
        return c ? (t === 'socio' ? c.precio_socio : c.precio_no_socio) : null
      },
    )
    if (f) inscripcion.push(f)
  }

  // Locomoción y alimentación: los precios salen de sus tablas de siempre.
  const servicios: FilaCosto[] = []
  for (const clave of ['transporte', 'alimentacion'] as const) {
    const servicio = clave === 'transporte' ? evento.transporte : evento.alimentacion
    const visible = clave === 'transporte' ? evento.config.mostrar_transporte : evento.config.mostrar_alimentacion
    if (!servicio.disponible || !visible) continue
    const c = porClave(clave)
    const f = nueva(
      {
        id: clave,
        nombre: c?.nombre || (clave === 'transporte' ? 'Transporte' : 'Alimentación'),
        descripcion: servicio.descripcion,
        visual: c ?? null,
        cuotas: textoCuotas(c, evento.moneda_codigo),
        ...(clave === 'transporte'
          ? { nivel: evento.transporte.completo ? null : evento.transporte.ocupacion_nivel, completo: evento.transporte.completo }
          : { nivel: null, completo: evento.alimentacion.completo }),
      },
      (t, m) => (servicio.con_costo ? precioExtra(evento.extras_precio, clave, t, m) : 0),
    )
    if (f) servicios.push(f)
  }

  // Opcionales: el precio general del concepto (el de una categoría, si sólo
  // hay de ésas, lo resuelve el formulario).
  const opcionales: FilaCosto[] = []
  for (const c of evento.conceptos.filter((x) => !x.clave)) {
    const base = {
      id: c.id, nombre: c.nombre, descripcion: c.descripcion, visual: c,
      cuotas: textoCuotas(c, evento.moneda_codigo), nivel: c.ocupacion_nivel, completo: c.completo,
    }
    const soloPorCategoria = c.con_costo && c.precios.length > 0 && !c.precios.some((p) => !p.categoria_id)
    if (soloPorCategoria) {
      opcionales.push({ ...base, socio: { texto: 'Según categoría' }, no_socio: conNoSocio ? { texto: 'Según categoría' } : null })
    } else {
      const f = nueva(base, (t, m) => precioConcepto(c, null, t, m))
      if (f) opcionales.push(f)
    }
  }

  const grupos: GrupoCostos[] = [
    { titulo: 'Inscripción', nota: textoCuotas(cg, evento.moneda_codigo), filas: inscripcion },
    { titulo: 'Servicios', nota: null, filas: servicios },
    { titulo: 'Opcionales', nota: 'se suman en el formulario', filas: opcionales },
  ].filter((g) => g.filas.length > 0)
  if (!grupos.length) return null

  // Cuotas sobre el total: una línea para todo, con las fechas del plan.
  const ref = evento.conceptos.find((c) => c.plan_total && c.plan)
  let notaCuotas: string | null = null
  if (esModoTotal(evento.conceptos) && ref?.plan) {
    const fechas = generarCronograma(ref.plan, ref.plan.cuotas_max, 100, '0000-00-00').map((q) => q.vencimiento).filter((f): f is string => !!f)
    const corta = (f: string) => { const [, m, d] = f.split('-'); return `${Number(d)}/${m}` }
    const lista = fechas.length <= 1 ? fechas.map(corta).join('') : `${fechas.slice(0, -1).map(corta).join(', ')} y ${corta(fechas[fechas.length - 1])}`
    const n = ref.plan.cuotas_max
    notaCuotas = n < 2 ? null
      : `Todo lo que elijas se puede pagar hasta en ${n} cuotas${recargo(ref, evento.moneda_codigo)}${lista ? `: ${lista}` : ''}.`
  }

  const notaSocio = !conNoSocio ? null
    : evento.modo_tolerancia === 'sin_restriccion' ? 'Tarifa de socio: para quienes son socios de la institución.'
    : 'Tarifa de socio: para socios con la cuota al día. El formulario te dice cuál te corresponde al ingresar tu cédula.'
  return { grupos, conNoSocio, notaSocio, notaCuotas }
}

export function CostosEvento({ evento }: { evento: EventoPublico }) {
  const datos = armarCostos(evento)
  if (!datos) return null
  return <CostosTabla datos={datos} monedas={evento.monedas} />
}

/**
 * Lista de costos de la portada del evento: cuánto sale cada concepto antes de
 * empezar el formulario. Una fila por concepto (la inscripción, una por
 * categoría), columnas Socio y No socio, y las monedas del evento una debajo de
 * la otra en la misma celda. Debajo, qué se puede pagar en cuotas.
 *
 * Sólo lee lo que la página ya trae (categorías, extras y conceptos); no
 * calcula nada que el formulario no calcule igual: el precio exacto de cada
 * persona sigue saliendo del formulario, con su categoría y su condición.
 */
import {
  precioExtra,
  simboloDe,
  type EventoPublico,
  type MonedaEvento,
} from '@/lib/eventos-types'
import { precioConcepto, type ConceptoPublico } from '@/lib/eventos-conceptos'
import { BarraCupo, type NivelOcupacion } from './BarraCupo'

type Tipo = 'socio' | 'no_socio'

/** Un importe por moneda; null = sin precio cargado en esa moneda. */
type Celda = { texto: string } | { importes: { codigo: string; importe: number }[] } | null

export interface FilaCosto {
  concepto: string
  socio: Celda
  no_socio: Celda
  /** Barra de cupo del concepto (null = sin cupo o sin barra). */
  nivel: NivelOcupacion | null
  completo: boolean
}

export interface CostosEventoDatos {
  filas: FilaCosto[]
  /** Hay columna "No socio" (un evento sólo para socios al día no la muestra). */
  conNoSocio: boolean
  /** "Inscripción: hasta 3 cuotas (+5 %)". */
  cuotas: string[]
}

const NF = new Intl.NumberFormat('es-UY', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const fmt = (n: number, codigo: string, monedas: MonedaEvento[]) => `${simboloDe(monedas, codigo)} ${NF.format(n)}`

function celda(monedas: MonedaEvento[], precio: (moneda: string) => number | null): Celda {
  const importes = monedas.flatMap((m) => {
    const p = precio(m.codigo)
    return p == null ? [] : [{ codigo: m.codigo, importe: p }]
  })
  if (!importes.length) return null
  if (importes.every((x) => x.importe === 0)) return { texto: 'sin costo' }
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

/**
 * Lo que va en la tabla. null = no hay nada que mostrar (sin costo, precio a
 * definir, sólo sorteo, o la organización ocultó el total).
 */
export function armarCostos(evento: EventoPublico): CostosEventoDatos | null {
  if (evento.tipo !== 'con_costo' || evento.precio_a_definir || evento.solo_sorteo) return null
  if (!evento.config.mostrar_total) return null
  const monedas = evento.monedas
  const conNoSocio = evento.registro_permitido !== 'socios_al_dia'
  const tipos: Tipo[] = conNoSocio ? ['socio', 'no_socio'] : ['socio']
  const porClave = (clave: string) => evento.conceptos.find((c) => c.clave === clave)
  const filas: FilaCosto[] = []
  const fila = (concepto: string, precio: (tipo: Tipo, moneda: string) => number | null,
    cupo: { nivel: NivelOcupacion | null; completo: boolean } = { nivel: null, completo: false }) => {
    const f: FilaCosto = { concepto, socio: null, no_socio: null, ...cupo }
    for (const t of tipos) f[t] = celda(monedas, (m) => precio(t, m))
    if (f.socio || f.no_socio) filas.push(f)
  }

  // La inscripción, una fila por categoría (una sola si hay una). Su cupo es el
  // del evento, que ya tiene su barra arriba.
  const cg = porClave('costo_general')
  const nombreCg = cg?.etiqueta || 'Inscripción'
  const categorias = [...new Map(evento.categorias.map((c) => [c.categoria_id, c.nombre])).entries()]
  for (const [id, nombre] of categorias) {
    fila(categorias.length > 1 ? `${nombreCg} · ${nombre}` : nombreCg, (t, m) => {
      const c = evento.categorias.find((x) => x.categoria_id === id && x.moneda_codigo === m)
      return c ? (t === 'socio' ? c.precio_socio : c.precio_no_socio) : null
    })
  }

  // Locomoción y alimentación: los precios salen de sus tablas de siempre.
  for (const clave of ['transporte', 'alimentacion'] as const) {
    const servicio = clave === 'transporte' ? evento.transporte : evento.alimentacion
    const visible = clave === 'transporte' ? evento.config.mostrar_transporte : evento.config.mostrar_alimentacion
    if (!servicio.disponible || !visible) continue
    const nombre = porClave(clave)?.nombre || (clave === 'transporte' ? 'Transporte' : 'Alimentación')
    fila(nombre, (t, m) => (servicio.con_costo ? precioExtra(evento.extras_precio, clave, t, m) : 0),
      clave === 'transporte' ? { nivel: evento.transporte.ocupacion_nivel, completo: evento.transporte.completo } : undefined)
  }

  // Los agregados: el precio general del concepto (el de una categoría, si
  // sólo hay de ésas, lo resuelve el formulario).
  for (const c of evento.conceptos.filter((x) => !x.clave)) {
    const general = (t: Tipo, m: string) => precioConcepto(c, null, t, m)
    const soloPorCategoria = c.con_costo && !c.precios.some((p) => !p.categoria_id) && c.precios.length > 0
    const cupo = { nivel: c.ocupacion_nivel, completo: c.completo }
    if (soloPorCategoria) filas.push({ concepto: c.nombre, socio: { texto: 'según categoría' }, no_socio: conNoSocio ? { texto: 'según categoría' } : null, ...cupo })
    else fila(c.nombre, general, cupo)
  }

  const cuotas = evento.conceptos
    .filter((c) => c.permite_financiado && c.plan && c.plan.cuotas_max > 1)
    .map((c) => `${c.clave === 'costo_general' ? nombreCg : c.nombre}: hasta ${c.plan!.cuotas_max} cuotas${recargo(c, evento.moneda_codigo)}`)

  return filas.length ? { filas, conNoSocio, cuotas } : null
}

function Valor({ c, monedas }: { c: Celda; monedas: MonedaEvento[] }) {
  if (!c) return <span className="text-ink-3">—</span>
  if ('texto' in c) return <span className="text-ink-3">{c.texto}</span>
  return (
    <>
      {c.importes.map((x) => (
        <div key={x.codigo} className="whitespace-nowrap">{fmt(x.importe, x.codigo, monedas)}</div>
      ))}
    </>
  )
}

export function CostosEvento({ evento }: { evento: EventoPublico }) {
  const datos = armarCostos(evento)
  if (!datos) return null
  return (
    <section className="mt-6" aria-label="Costos">
      <p className="label-mono mb-2">Costos</p>
      <div className="rounded-lg border border-line overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper-2 text-ink-2">
            <tr>
              <th className="text-left font-medium px-3 py-2">Concepto</th>
              <th className="text-right font-medium px-3 py-2">Socio</th>
              {datos.conNoSocio && <th className="text-right font-medium px-3 py-2">No socio</th>}
            </tr>
          </thead>
          <tbody>
            {datos.filas.map((f) => (
              <tr key={f.concepto} className="border-t border-line align-top">
                <td className="px-3 py-2 text-ink-2">
                  {f.concepto}
                  <BarraCupo nivel={f.nivel} completo={f.completo} className="mt-1.5" />
                </td>
                <td className="px-3 py-2 text-right font-mono"><Valor c={f.socio} monedas={evento.monedas} /></td>
                {datos.conNoSocio && (
                  <td className="px-3 py-2 text-right font-mono"><Valor c={f.no_socio} monedas={evento.monedas} /></td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {datos.cuotas.length > 0 && (
        <p className="mt-2 text-xs text-ink-3 leading-relaxed">
          En cuotas: {datos.cuotas.join(' · ')}. El importe exacto lo ves en el formulario al elegir la forma de pago.
        </p>
      )}
    </section>
  )
}

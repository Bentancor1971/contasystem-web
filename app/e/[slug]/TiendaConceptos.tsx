'use client'

/**
 * La tienda del evento y la forma de pago (docs/eventos-conceptos-cuotas-
 * propuesta.md, fase 3, en el repo del desktop).
 *
 * - `TiendaConceptos`: los conceptos agregados (cena, kit…) como tarjetas con su
 *   ícono, sticker o imagen, precio para esta persona, cantidad y opción.
 * - `FormaDePago`: para cada concepto que se puede pagar en cuotas, contado o
 *   "en N cuotas", con el cronograma a la vista (misma regla que el desktop).
 *
 * Los precios, cupos y planes se vuelven a decidir en /inscribir: acá sólo se
 * muestra y se declara la elección.
 */
import type { ComponentType } from 'react'
import {
  Bus, Car, Plane, Hotel, BedDouble, Utensils, Coffee, Shirt, BookOpen, FileText, GraduationCap,
  Laptop, Ticket, Gift, Package, Camera, Music, Mic, Award, Trophy, Star, Heart, Sparkles, Users,
} from 'lucide-react'
import { cuotasVencidas, etiquetaCuotas, generarCronograma, opcionesDeCuotas, sumarPorVencimiento, type ConceptoPublico } from '@/lib/eventos-conceptos'
import { BarraCupo } from './BarraCupo'

/** El mismo catálogo de 24 íconos que el desktop (src/lib/conceptos-catalogo.ts). */
const ICONOS: Record<string, ComponentType<{ className?: string }>> = {
  Bus, Car, Plane, Hotel, BedDouble, Utensils, Coffee, Shirt, BookOpen, FileText, GraduationCap,
  Laptop, Ticket, Gift, Package, Camera, Music, Mic, Award, Trophy, Star, Heart, Sparkles, Users,
}

export function VisualConcepto({ c, grande = false }: { c: Pick<ConceptoPublico, 'visual_tipo' | 'icono' | 'imagen_url' | 'nombre'>; grande?: boolean }) {
  const caja = grande ? 'w-14 h-14' : 'w-10 h-10'
  if (c.visual_tipo === 'imagen' && c.imagen_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={c.imagen_url} alt="" className={`${caja} rounded-lg object-cover shrink-0 border border-line`} />
  }
  if (c.visual_tipo === 'sticker' && c.icono) {
    return <span className={`${caja} shrink-0 flex items-center justify-center text-2xl`} aria-hidden>{c.icono}</span>
  }
  const Icono = c.visual_tipo === 'icono' && c.icono ? ICONOS[c.icono] : null
  if (Icono) {
    return (
      <span className={`${caja} shrink-0 flex items-center justify-center rounded-lg bg-paper-2 text-amber-deep`} aria-hidden>
        <Icono className={grande ? 'w-7 h-7' : 'w-5 h-5'} />
      </span>
    )
  }
  return null
}

export interface SeleccionConcepto { cantidad: number; opcion: string }

export function TiendaConceptos({ conceptos, seleccion, onChange, precio, fmt, aDefinir }: {
  conceptos: ConceptoPublico[]
  seleccion: Record<string, SeleccionConcepto>
  onChange: (s: Record<string, SeleccionConcepto>) => void
  /** Precio unitario de contado para esta persona; null = sin precio en esta moneda. */
  precio: (c: ConceptoPublico) => number | null
  fmt: (n: number) => string
  aDefinir: boolean
}) {
  if (conceptos.length === 0) return null
  const set = (id: string, v: SeleccionConcepto | null) => {
    const next = { ...seleccion }
    if (v) next[id] = v
    else delete next[id]
    onChange(next)
  }
  return (
    <div className="border-t border-line pt-5 space-y-3">
      <p className="label-mono">Además podés sumar</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {conceptos.map((c) => {
          const sel = seleccion[c.id]
          const p = precio(c)
          const sinPrecio = p == null
          const bloqueado = c.completo || sinPrecio
          return (
            <div
              key={c.id}
              className={[
                'rounded-xl border p-3 transition',
                sel ? 'border-ink bg-paper-2 shadow-[2px_2px_0_var(--color-ink)]' : 'border-line',
                bloqueado && !sel ? 'opacity-60' : '',
              ].join(' ')}
            >
              <label className={`flex items-start gap-3 ${bloqueado && !sel ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  className="accent-amber-deep w-4 h-4 mt-1"
                  checked={!!sel}
                  disabled={bloqueado && !sel}
                  onChange={(e) => set(c.id, e.target.checked ? { cantidad: 1, opcion: c.opciones[0] ?? '' } : null)}
                />
                <VisualConcepto c={c} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.nombre}</span>
                    {c.etiqueta && (
                      <span className="rounded-full bg-amber-deep/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-amber-deep">
                        {c.etiqueta}
                      </span>
                    )}
                  </span>
                  {c.descripcion && <span className="block text-sm text-ink-2 mt-0.5">{c.descripcion}</span>}
                  <span className="block text-sm font-mono text-ink-2 mt-0.5">
                    {c.completo ? <span className="text-status-no">Completo · no se puede sumar</span>
                      : sinPrecio ? 'No disponible en esta moneda'
                      : !c.con_costo || p === 0 ? 'Sin costo'
                      : aDefinir ? 'Costo a informar'
                      : `${fmt(p)}${c.admite_cantidad ? ' c/u' : ''}`}
                  </span>
                  {!c.completo && <BarraCupo nivel={c.ocupacion_nivel} className="mt-2" />}
                </span>
              </label>
              {sel && (c.admite_cantidad || c.opciones.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-3 pl-7">
                  {c.admite_cantidad && (
                    <div className="w-24">
                      <label className="label-mono block mb-1" htmlFor={`cant-${c.id}`}>Cantidad</label>
                      <input
                        id={`cant-${c.id}`}
                        type="number"
                        min={1}
                        max={c.cantidad_max ?? undefined}
                        className="field"
                        value={sel.cantidad}
                        onChange={(e) => {
                          const n = Math.max(1, Math.floor(Number(e.target.value) || 1))
                          set(c.id, { ...sel, cantidad: c.cantidad_max != null ? Math.min(n, c.cantidad_max) : n })
                        }}
                      />
                    </div>
                  )}
                  {c.opciones.length > 0 && (
                    <div className="flex-1 min-w-[8rem]">
                      <label className="label-mono block mb-1" htmlFor={`op-${c.id}`}>Opción</label>
                      <select id={`op-${c.id}`} className="field" value={sel.opcion} onChange={(e) => set(c.id, { ...sel, opcion: e.target.value })}>
                        {c.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Un concepto financiable con lo que costaría al contado y en cuotas. */
export interface LineaFinanciable { concepto: ConceptoPublico; contado: number; enCuotas: number }

/**
 * Cuotas sobre el total (docs/eventos-cuotas-total-propuesta.md, en el
 * desktop): una sola elección —contado o N cuotas— para todo lo que entra al
 * plan del evento, con el cronograma sumado por vencimiento.
 */
export function FormaDePagoTotal({ lineas, n, maxN, onChange, fmt, fechaBase, soloContado = [] }: {
  lineas: LineaFinanciable[]
  /** 0 = contado. */
  n: number
  /** Hasta cuántas cuotas se ofrecen (la cuota mínima puede bajarlo). */
  maxN: number
  onChange: (n: number) => void
  fmt: (n: number) => string
  fechaBase: string
  soloContado?: string[]
}) {
  if (lineas.length === 0) return null
  const plan = lineas[0].concepto.plan
  const contado = lineas.reduce((s, l) => s + l.contado, 0)
  const enCuotas = lineas.reduce((s, l) => s + l.enCuotas, 0)
  const crono = n > 0 ? sumarPorVencimiento(lineas.flatMap(l => (l.concepto.plan ? generarCronograma(l.concepto.plan, n, l.enCuotas, fechaBase) : []))) : []
  const recargo = contado > 0 ? Math.round((enCuotas / contado - 1) * 100) : 0
  const max = Math.max(1, Math.min(maxN, plan?.cuotas_max ?? 1))
  return (
    <div className="border-t border-line pt-5 space-y-4">
      <p className="label-mono">Forma de pago</p>
      <p className="text-sm text-ink-2 -mt-2">
        Lo que elegiste se puede pagar al contado o en cuotas{recargo > 0 ? ` (en cuotas, +${recargo} %)` : ''}.
      </p>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-medium">Total</span>
          <select className="field w-auto" value={n} onChange={(e) => onChange(Number(e.target.value))} aria-label="Forma de pago del total">
            <option value={0}>Contado · {fmt(contado)}</option>
            {opcionesDeCuotas(max, true, null, plan ? { plan, fechaBase } : undefined).map((k) => (
              <option key={k} value={k}>
                {etiquetaCuotas(sumarPorVencimiento(lineas.flatMap(l => (l.concepto.plan ? generarCronograma(l.concepto.plan, k, l.enCuotas, fechaBase) : []))).map(q => q.importe), fmt)}
              </option>
            ))}
          </select>
        </div>
        {crono.length > 0 && (
          <ul className="space-y-0.5 pl-1 text-sm font-mono text-ink-2">
            {crono.map((q) => (
              <li key={q.numero} className="flex justify-between max-w-sm">
                <span>Cuota {q.numero} · {fechaCorta(q.vencimiento)}</span>
                <span>{fmt(q.importe)}</span>
              </li>
            ))}
          </ul>
        )}
        {plan && cuotasVencidas(plan, fechaBase) && (
          <p className="text-[12px] text-ink-3">Las fechas de las cuotas ya pasaron: se paga al contado.</p>
        )}
        {plan && max < plan.cuotas_max && (
          <p className="text-[12px] text-ink-3">
            {max < 2
              ? 'Por la cuota mínima del evento, lo que elegiste se paga al contado.'
              : `Por la cuota mínima del evento, con lo que elegiste se puede hasta ${max} cuotas.`}
          </p>
        )}
      </div>
      {soloContado.length > 0 && (
        <p className="text-sm text-ink-2">
          {enumerarNombres(soloContado)} {soloContado.length === 1 ? 'se paga' : 'se pagan'} siempre al contado.
        </p>
      )}
      <p className="text-[12px] text-ink-3">
        La primera cuota se paga en su vencimiento, no al inscribirte. Te mandamos el detalle por correo.
      </p>
    </div>
  )
}

/** "A", "A y B", "A, B y C". */
function enumerarNombres(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`
}

const fechaCorta = (f: string | null) => (f ? f.split('-').reverse().join('/') : 'sin vencimiento')

export function FormaDePago({ lineas, cuotas, onChange, fmt, fechaBase, soloContado = [] }: {
  lineas: LineaFinanciable[]
  /** Lo elegido que no admite cuotas: se nombra para que no parezca un olvido. */
  soloContado?: string[]
  cuotas: Record<string, number>
  onChange: (c: Record<string, number>) => void
  fmt: (n: number) => string
  fechaBase: string
}) {
  if (lineas.length === 0) return null
  return (
    <div className="border-t border-line pt-5 space-y-4">
      <p className="label-mono">Forma de pago</p>
      <p className="text-sm text-ink-2 -mt-2">
        Las cuotas son por concepto: {lineas.length === 1 ? 'éste es el que admite' : 'éstos son los que admiten'} pagarse en cuotas. Elegí para cada uno contado o en cuántas.
      </p>
      {lineas.map(({ concepto: c, contado, enCuotas }) => {
        const max = c.plan?.cuotas_max ?? 1
        const n = cuotas[c.id] ?? (c.permite_contado ? 0 : max)
        const crono = n > 0 && c.plan ? generarCronograma(c.plan, n, enCuotas, fechaBase) : []
        // El Costo General es "la inscripción" para quien se anota: así lo
        // llaman la lista de costos, el acuse y el cronograma del mail.
        const nombre = c.clave === 'costo_general' ? 'Inscripción' : c.nombre
        return (
          <div key={c.id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium">{nombre}</span>
              <select
                className="field w-auto"
                value={n}
                onChange={(e) => onChange({ ...cuotas, [c.id]: Number(e.target.value) })}
                aria-label={`Forma de pago de ${nombre}`}
              >
                {c.permite_contado && <option value={0}>Contado · {fmt(contado)}</option>}
                {opcionesDeCuotas(max, c.permite_contado, null, c.plan ? { plan: c.plan, fechaBase } : undefined).map((k) => (
                  <option key={k} value={k}>
                    {c.plan ? etiquetaCuotas(generarCronograma(c.plan, k, enCuotas, fechaBase).map(q => q.importe), fmt) : `${k} cuotas`}
                  </option>
                ))}
              </select>
            </div>
            {c.permite_contado && c.plan && cuotasVencidas(c.plan, fechaBase) && (
              <p className="text-[12px] text-ink-3">Las fechas de las cuotas ya pasaron: se paga al contado.</p>
            )}
            {crono.length > 0 && (
              <ul className="space-y-0.5 pl-1 text-sm font-mono text-ink-2">
                {crono.map((q) => (
                  <li key={q.numero} className="flex justify-between max-w-sm">
                    <span>Cuota {q.numero} · {fechaCorta(q.vencimiento)}</span>
                    <span>{fmt(q.importe)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      {soloContado.length > 0 && (
        <p className="text-sm text-ink-2">
          {enumerarNombres(soloContado)} {soloContado.length === 1 ? 'se paga' : 'se pagan'} al contado.
        </p>
      )}
      <p className="text-[12px] text-ink-3">
        La primera cuota se paga en su vencimiento, no al inscribirte. Te mandamos el detalle por correo.
      </p>
    </div>
  )
}

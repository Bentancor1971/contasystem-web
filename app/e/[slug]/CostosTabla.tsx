'use client'

/**
 * La lista de costos de la portada, ya armada en el server (ver CostosEvento).
 * Acá sólo vive la moneda elegida: con más de una, la tabla muestra una por
 * vez —arranca en la base— en lugar de apilarlas en cada celda.
 */
import { useState } from 'react'
import { simboloDe, type MonedaEvento } from '@/lib/eventos-types'
import type { Celda, CostosEventoDatos } from './CostosEvento'
import { BarraCupo } from './BarraCupo'
import { VisualConcepto } from './TiendaConceptos'

const NF = new Intl.NumberFormat('es-UY', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

function Valor({ c, moneda, monedas }: { c: Celda; moneda: string; monedas: MonedaEvento[] }) {
  if (!c) return <span className="text-ink-3">—</span>
  if ('texto' in c) return <span className="text-ink-3 text-xs">{c.texto}</span>
  const n = c.importes[moneda]
  if (n == null) return <span className="text-ink-3">—</span>
  if (n === 0) return <span className="text-ink-3 text-xs">Sin costo</span>
  return <span className="whitespace-nowrap">{simboloDe(monedas, moneda)} {NF.format(n)}</span>
}

const ROTULO = 'font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium'

function Precio({ rotulo, c, moneda, monedas }: { rotulo: string; c: Celda; moneda: string; monedas: MonedaEvento[] }) {
  return (
    <div className="sm:w-[6.5rem] sm:text-right">
      <span className={`${ROTULO} text-ink-3 mr-1.5 sm:hidden`}>{rotulo}</span>
      <Valor c={c} moneda={moneda} monedas={monedas} />
    </div>
  )
}

export function CostosTabla({ datos, monedas }: { datos: CostosEventoDatos; monedas: MonedaEvento[] }) {
  const [moneda, setMoneda] = useState(monedas[0]?.codigo ?? '')
  return (
    <section className="mt-8" aria-label="Costos">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <h2 className="font-display text-2xl font-medium leading-none">Costos</h2>
        {monedas.length > 1 && (
          <div className="inline-flex rounded-full border border-line p-0.5 bg-paper-2" role="group" aria-label="Moneda">
            {monedas.map((m) => (
              <button
                key={m.codigo}
                type="button"
                aria-pressed={moneda === m.codigo}
                onClick={() => setMoneda(m.codigo)}
                title={m.nombre || m.codigo}
                className={[
                  'rounded-full px-3 py-1 font-mono text-xs transition',
                  moneda === m.codigo ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink',
                ].join(' ')}
              >
                {m.simbolo} {m.codigo}
              </button>
            ))}
          </div>
        )}
      </div>

      {datos.notaCuotas && (
        <p className="mb-3 rounded-lg bg-amber-deep/10 px-3 py-2 text-sm text-amber-deep">{datos.notaCuotas}</p>
      )}
      {/* Ancho: los precios en dos columnas a la derecha, con su encabezado.
          Celular: debajo del nombre, cada uno con su rótulo, para que el
          nombre y la descripción no queden apretados en una tira angosta. */}
      <div className="rounded-xl border border-line overflow-hidden bg-paper text-sm">
        <div className="hidden sm:flex justify-end gap-0 px-4 pt-3 pb-2 text-ink-3" aria-hidden>
          <span className={ROTULO + ' w-[6.5rem] text-right'}>Socio</span>
          {datos.conNoSocio && <span className={ROTULO + ' w-[6.5rem] text-right'}>No socio</span>}
        </div>
        {datos.grupos.map((g, gi) => (
          <section key={g.titulo} aria-label={g.titulo}>
            <div className={`bg-paper-2 px-4 py-2 border-line ${gi === 0 ? 'border-b sm:border-t' : 'border-y'}`}>
              <span className="label-mono">{g.titulo}</span>
              {g.nota && <span className="ml-2 text-xs text-amber-deep">{g.nota}</span>}
            </div>
            <ul>
              {g.filas.map((f, fi) => (
                <li key={f.id} className={`px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-start ${fi > 0 ? 'border-t border-line' : ''}`}>
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    {f.visual && <VisualConcepto c={f.visual} />}
                    <div className="min-w-0">
                      <div className="font-medium text-ink leading-snug">{f.nombre}</div>
                      {f.descripcion && (
                        <div className="text-xs text-ink-3 mt-0.5 leading-snug">{f.descripcion}</div>
                      )}
                      {f.cuotas && <div className="text-xs text-amber-deep mt-1">{f.cuotas}</div>}
                      <BarraCupo nivel={f.nivel} completo={f.completo} className="mt-2" />
                    </div>
                  </div>
                  <div className={`flex gap-5 sm:gap-0 font-mono tabular-nums ${f.visual ? 'pl-[3.25rem] sm:pl-0' : ''} ${f.completo ? 'opacity-40 line-through' : ''}`}>
                    <Precio rotulo="Socio" c={f.socio} moneda={moneda} monedas={monedas} />
                    {datos.conNoSocio && <Precio rotulo="No socio" c={f.no_socio} moneda={moneda} monedas={monedas} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {datos.notaSocio && <p className="mt-2 text-xs text-ink-3 leading-relaxed">{datos.notaSocio}</p>}
    </section>
  )
}

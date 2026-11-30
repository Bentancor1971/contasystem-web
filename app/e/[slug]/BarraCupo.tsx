/**
 * Barra de cupo de un concepto (cena, taller, locomoción…). Es la misma que la
 * del evento y la del transporte: banda cualitativa y relleno por banda, nunca
 * el conteo ni el % real (mismo criterio de privacidad, ver `nivelOcupacion`).
 * Sin estado: la usan la portada (server) y la tienda (client).
 */
export type NivelOcupacion = 'baja' | 'media' | 'alta'

const BARRA = {
  baja:  { texto: 'Lugares disponibles', fill: '34%', texto_cls: 'text-status-ok',   barra_cls: 'bg-status-ok' },
  media: { texto: 'Últimos lugares',     fill: '70%', texto_cls: 'text-status-warn', barra_cls: 'bg-status-warn' },
  alta:  { texto: 'Casi completo',       fill: '92%', texto_cls: 'text-status-no',   barra_cls: 'bg-status-no' },
} as const

export function BarraCupo({ nivel, completo = false, className = '' }: {
  nivel: NivelOcupacion | null
  completo?: boolean
  className?: string
}) {
  if (completo) {
    return (
      <span className={`block font-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-status-no ${className}`}>
        Sin lugares
      </span>
    )
  }
  if (!nivel) return null
  const b = BARRA[nivel]
  return (
    <span className={`block max-w-[12rem] ${className}`}>
      <span className={`block mb-1 font-mono text-[10px] uppercase tracking-[0.08em] font-medium ${b.texto_cls}`}>{b.texto}</span>
      <span
        className="block h-1.5 rounded-full bg-paper-3 overflow-hidden"
        role="progressbar"
        aria-label="Ocupación del cupo"
        aria-valuenow={Number.parseInt(b.fill, 10)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span className={`block h-full rounded-full ${b.barra_cls}`} style={{ width: b.fill }} />
      </span>
    </span>
  )
}

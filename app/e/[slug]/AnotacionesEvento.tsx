'use client'

/**
 * Campos de anotación que completa la persona al inscribirse (87_, 13/12/2026).
 * El desktop decide cuáles hay y si son obligatorios; acá sólo llegan los de
 * visibilidad 'persona'. Lo escrito se puede corregir después en el link /r/
 * mientras la inscripción esté abierta. Lo usan /e/ y /r/.
 */
import { LARGO_ANOTACION, camposDePersona, type CampoAnotacionPublico } from '@/lib/eventos-documentacion-types'

export type ValoresAnotacion = Record<string, string>

export function anotacionesSinCompletar(campos: CampoAnotacionPublico[], valores: ValoresAnotacion): CampoAnotacionPublico[] {
  return camposDePersona(campos).filter((c) => c.obligatorio && !(valores[c.id] ?? '').trim())
}

export function CamposAnotacion({
  campos, valores, onChange, resaltar, deshabilitado, idPrefijo = 'anot',
}: {
  campos: CampoAnotacionPublico[]
  valores: ValoresAnotacion
  onChange: (v: ValoresAnotacion) => void
  /** Marcar los obligatorios vacíos (después de un intento de envío). */
  resaltar: boolean
  deshabilitado?: boolean
  idPrefijo?: string
}) {
  const propios = camposDePersona(campos)
  if (!propios.length) return null
  return (
    <div className="space-y-4">
      {propios.map((c) => {
        const v = valores[c.id] ?? ''
        const marcado = resaltar && c.obligatorio && !v.trim()
        const id = `${idPrefijo}-${c.id}`
        const tope = LARGO_ANOTACION[c.tipo]
        const comunes = {
          id,
          className: `field ${marcado ? 'border-status-no' : ''}`,
          value: v,
          maxLength: tope,
          disabled: deshabilitado,
          'aria-invalid': marcado || undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...valores, [c.id]: e.target.value }),
        }
        return (
          <div key={c.id}>
            <label htmlFor={id} className="label-mono block mb-1">
              {c.nombre}{c.obligatorio ? ' *' : <span className="normal-case tracking-normal text-ink-3"> (opcional)</span>}
            </label>
            {c.ayuda && <p className="text-[13px] text-ink-2 mb-1 whitespace-pre-line">{c.ayuda}</p>}
            {c.tipo === 'largo' ? <textarea rows={4} {...comunes} /> : <input type="text" {...comunes} />}
            {c.tipo === 'largo' && v.length > tope * 0.8 && (
              <p className="text-[12px] text-ink-3 mt-0.5">{v.length} de {tope} caracteres</p>
            )}
            {marcado && <p className="msg-error mt-1">Completá este campo.</p>}
          </div>
        )
      })}
    </div>
  )
}

/** El bloque del alta en /e/: con su título. */
export function AnotacionesEvento(props: Omit<Parameters<typeof CamposAnotacion>[0], 'idPrefijo'>) {
  if (!camposDePersona(props.campos).length) return null
  return (
    <div id="anotaciones-bloque" className="space-y-4 border-t border-line pt-5">
      <p className="label-mono">Datos para la inscripción</p>
      <CamposAnotacion {...props} idPrefijo="anot" />
    </div>
  )
}

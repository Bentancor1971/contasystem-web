'use client'

/**
 * El cuerpo de /r/[token] (87_): por documento pedido, lo enviado con su estado
 * y el botón para subir. Lo recién subido figura "Enviado" hasta que el
 * desktop lo baja y la organización lo revisa.
 * Anotaciones (13/12/2026): arriba las novedades que deja la organización; los
 * campos que completa la persona se corrigen acá con la inscripción abierta.
 */
import { useState } from 'react'
import toast from 'react-hot-toast'
import { AlertCircle, CheckCircle2, Clock, FileText, Loader2, MessageSquareText, Paperclip, Save, Upload } from 'lucide-react'
import type { VistaDocumentacion } from '@/lib/eventos-documentacion'
import { acceptDe, camposDePersona, etiquetaFormatos, type DocumentoRequeridoPublico } from '@/lib/eventos-documentacion-types'
import { CamposAnotacion, anotacionesSinCompletar, type ValoresAnotacion } from '@/app/e/[slug]/AnotacionesEvento'
import { problemaArchivo, subirArchivoDocumento } from '@/lib/documentos-cliente'

type Archivo = VistaDocumentacion['documentos'][number]['archivos'][number]

const ESTADO: Record<Archivo['estado'], { texto: string; clase: string; Icono: typeof CheckCircle2 }> = {
  aprobado: { texto: 'Aprobado', clase: 'text-status-ok', Icono: CheckCircle2 },
  recibido: { texto: 'En revisión', clase: 'text-ink-2', Icono: Clock },
  en_camino: { texto: 'Enviado', clase: 'text-ink-2', Icono: Clock },
  observado: { texto: 'Observado', clase: 'text-status-no', Icono: AlertCircle },
}

function resumen(req: DocumentoRequeridoPublico, archivos: Archivo[]): { texto: string; clase: string } {
  const vivos = archivos.filter((a) => a.estado !== 'observado')
  if (vivos.length === 0) {
    if (archivos.length > 0) return { texto: 'Hay que volver a enviarlo', clase: 'text-status-no' }
    return req.obligatorio ? { texto: 'Falta enviarlo', clase: 'text-status-warn' } : { texto: 'Opcional', clase: 'text-ink-3' }
  }
  if (vivos.every((a) => a.estado === 'aprobado')) return { texto: 'Aprobado', clase: 'text-status-ok' }
  return { texto: 'En revisión', clase: 'text-ink-2' }
}

export function MiDocumentacion({ token, vistaInicial, abierto }: { token: string; vistaInicial: VistaDocumentacion; abierto: boolean }) {
  const [vista, setVista] = useState(vistaInicial)
  const [subiendo, setSubiendo] = useState<string | null>(null)
  // Anotaciones de la persona: lo vigente, editable mientras la inscripción esté abierta.
  const propios = camposDePersona(vista.campos)
  const [anot, setAnot] = useState<ValoresAnotacion>(() => Object.fromEntries(propios.map((c) => [c.id, vistaInicial.anotaciones[c.id] ?? ''])))
  const [anotResaltar, setAnotResaltar] = useState(false)
  const [guardandoAnot, setGuardandoAnot] = useState(false)
  const editable = vista.evento.inscripcion_abierta
  const cambioAnot = propios.some((c) => (anot[c.id] ?? '').trim() !== (vista.anotaciones[c.id] ?? '').trim())
  const novedades = vista.campos.filter((c) => c.visibilidad === 'para_persona' && (vista.anotaciones[c.id] ?? '').trim())

  async function guardarAnotaciones() {
    const faltan = anotacionesSinCompletar(vista.campos, anot)
    if (faltan.length) {
      setAnotResaltar(true)
      toast.error(`Completá: ${faltan.map((c) => c.nombre).join(', ')}`)
      return
    }
    setGuardandoAnot(true)
    try {
      const res = await fetch(`/api/documentacion/${token}/anotaciones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valores: anot }),
      })
      const data = (await res.json().catch(() => ({}))) as { vista?: VistaDocumentacion; error?: string }
      if (!res.ok) { toast.error(data.error ?? 'No se pudo guardar.'); return }
      if (data.vista) setVista(data.vista)
      setAnotResaltar(false)
      toast.success('Guardado')
    } catch {
      toast.error('Error de conexión')
    } finally {
      setGuardandoAnot(false)
    }
  }

  async function subir(req: DocumentoRequeridoPublico, files: FileList | null, libres: number) {
    if (!files?.length) return
    const lista = Array.from(files)
    for (const f of lista) {
      const p = problemaArchivo(req, f)
      if (p) { toast.error(p); return }
    }
    if (lista.length > libres) {
      toast.error(`${req.nombre}: podés enviar ${libres === 1 ? 'un archivo más' : `${libres} archivos más`}.`)
      return
    }
    setSubiendo(req.id)
    try {
      const subidos = []
      for (const f of lista) {
        const up = await subirArchivoDocumento(`/api/documentacion/${token}/subida`, req.id, f)
        if ('error' in up) { toast.error(up.error); break }
        subidos.push(up)
      }
      if (!subidos.length) return
      const res = await fetch(`/api/documentacion/${token}/registrar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archivos: subidos }),
      })
      const data = (await res.json().catch(() => ({}))) as { vista?: VistaDocumentacion; registrados?: number; error?: string }
      if (!res.ok) { toast.error(data.error ?? 'No se pudo registrar lo subido.'); return }
      if (data.vista) setVista(data.vista)
      toast.success(data.registrados === 1 ? 'Archivo enviado' : `${data.registrados} archivos enviados`)
    } catch {
      toast.error('Error de conexión')
    } finally {
      setSubiendo(null)
    }
  }

  return (
    <div className="space-y-4">
      {novedades.length > 0 && (
        <div className="card p-5 sm:p-6">
          <p className="flex items-center gap-2 font-medium"><MessageSquareText size={18} className="text-ink-3" /> Novedades de la organización</p>
          <dl className="mt-3 space-y-3">
            {novedades.map((c) => (
              <div key={c.id}>
                <dt className="label-mono">{c.nombre}</dt>
                <dd className="text-[15px] text-ink-1 mt-1 whitespace-pre-line">{vista.anotaciones[c.id]}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {propios.length > 0 && (
        <div className="card p-5 sm:p-6">
          <p className="font-medium mb-3">Lo que nos contaste</p>
          {editable ? (
            <>
              <CamposAnotacion campos={vista.campos} valores={anot} onChange={setAnot} resaltar={anotResaltar} deshabilitado={guardandoAnot} idPrefijo="r-anot" />
              <button type="button" className="btn-ghost text-sm mt-4 inline-flex" disabled={!cambioAnot || guardandoAnot} onClick={() => { void guardarAnotaciones() }}>
                {guardandoAnot ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {guardandoAnot ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </>
          ) : (
            <dl className="space-y-3">
              {propios.map((c) => (
                <div key={c.id}>
                  <dt className="label-mono">{c.nombre}</dt>
                  <dd className="text-[15px] text-ink-2 mt-1 whitespace-pre-line">{vista.anotaciones[c.id] || '—'}</dd>
                </div>
              ))}
              <p className="text-[12px] text-ink-3">{vista.evento.presentacion_unica
                ? 'Lo que enviaste al inscribirte ya quedó presentado: no se puede modificar.'
                : 'La inscripción ya está cerrada: no se pueden hacer cambios.'}</p>
            </dl>
          )}
        </div>
      )}

      {!abierto && vista.requeridos.length > 0 && (
        <div className="voto-aviso voto-aviso--alto" role="status">
          <p className="text-ink-2">{vista.evento.presentacion_unica
            ? 'La documentación se presenta una sola vez, al inscribirse: acá sólo podés ver lo que mandaste. Si hay que corregir algo, la organización se va a comunicar con vos.'
            : 'El evento ya no recibe documentación: acá sólo podés ver cómo quedó lo que mandaste.'}</p>
        </div>
      )}
      {vista.requeridos.map((req) => {
        const archivos = vista.documentos.find((d) => d.requisito_id === req.id)?.archivos ?? []
        const libres = Math.max(0, req.max_archivos - archivos.filter((a) => a.estado !== 'observado').length)
        const r = resumen(req, archivos)
        const ocupado = subiendo === req.id
        return (
          <div key={req.id} className="card p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <FileText size={18} className="mt-0.5 shrink-0 text-ink-3" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="font-medium">{req.nombre}{req.obligatorio ? ' *' : ''}</p>
                  <span className={`text-sm font-medium ${r.clase}`}>{r.texto}</span>
                </div>
                {req.descripcion && <p className="text-sm text-ink-2 mt-1 whitespace-pre-line">{req.descripcion}</p>}
                <p className="text-[12px] text-ink-3 mt-1">
                  {etiquetaFormatos(req)} · hasta 10 MB{req.max_archivos > 1 ? ` · hasta ${req.max_archivos} archivos` : ''}
                </p>
              </div>
            </div>

            {archivos.length > 0 && (
              <ul className="mt-3 space-y-2">
                {archivos.map((a) => {
                  const e = ESTADO[a.estado]
                  return (
                    <li key={a.id} className="rounded-lg border border-line px-3 py-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Paperclip size={13} className="shrink-0 text-ink-3" />
                        <span className="truncate">{a.nombre || 'Archivo'}</span>
                        <span className={`ml-auto flex shrink-0 items-center gap-1 ${e.clase}`}>
                          <e.Icono size={13} /> {e.texto}
                        </span>
                      </div>
                      {a.estado === 'observado' && a.motivo && (
                        <p className="text-[13px] text-status-no mt-1">Motivo: {a.motivo}</p>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {abierto && libres > 0 && (
              <label className={`btn-ghost text-sm mt-3 inline-flex cursor-pointer ${subiendo ? 'pointer-events-none opacity-60' : ''}`}>
                {ocupado ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                {ocupado ? 'Subiendo…' : archivos.length ? 'Enviar otro archivo' : 'Subir archivo'}
                <input
                  type="file"
                  className="sr-only"
                  accept={acceptDe(req)}
                  multiple={libres > 1}
                  disabled={!!subiendo}
                  onChange={(ev) => { void subir(req, ev.target.files, libres); ev.target.value = '' }}
                />
              </label>
            )}
          </div>
        )
      })}
      {vista.requeridos.length > 0 && (
        <p className="text-[12px] text-ink-3">
          Lo que enviás le llega a la organización, que lo revisa. Si observa algo, te avisamos por mail con el motivo.
        </p>
      )}
    </div>
  )
}

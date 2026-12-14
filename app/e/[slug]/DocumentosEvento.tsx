'use client'

/**
 * Documentación que pide el evento, en el alta (87_). Sólo elige archivos: la
 * subida la hace EventoForm al confirmar, y el server los anota con la
 * inscripción. Los obligatorios se pueden dejar para después (decisión 2): la
 * persona los manda desde el link /r/ que le llega en el acuse.
 * Con presentación única (88_) no: no hay link, los obligatorios van ahora.
 */
import { FileText, Paperclip, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { acceptDe, etiquetaFormatos, type DocumentoRequeridoPublico } from '@/lib/eventos-documentacion-types'
import { problemaArchivo, tamanioLegible } from '@/lib/documentos-cliente'

export type SeleccionDocumentos = Record<string, File[]>

export function obligatoriosSinElegir(requeridos: DocumentoRequeridoPublico[], sel: SeleccionDocumentos): DocumentoRequeridoPublico[] {
  return requeridos.filter((r) => r.obligatorio && !(sel[r.id]?.length))
}

export function DocumentosEvento({
  requeridos, seleccion, onChange, despues, onDespues, resaltar, deshabilitado, presentacionUnica = false,
}: {
  requeridos: DocumentoRequeridoPublico[]
  seleccion: SeleccionDocumentos
  onChange: (s: SeleccionDocumentos) => void
  despues: boolean
  onDespues: (v: boolean) => void
  /** Marcar los obligatorios que faltan (después de un intento de envío). */
  resaltar: boolean
  deshabilitado?: boolean
  /** Lo adjuntado es definitivo (88_): sin "lo envío después". */
  presentacionUnica?: boolean
}) {
  if (requeridos.length === 0) return null
  const faltan = obligatoriosSinElegir(requeridos, seleccion)

  function agregar(req: DocumentoRequeridoPublico, files: FileList | null) {
    if (!files?.length) return
    const actuales = seleccion[req.id] ?? []
    const nuevos: File[] = []
    for (const f of Array.from(files)) {
      const p = problemaArchivo(req, f)
      if (p) { toast.error(p); continue }
      if (actuales.length + nuevos.length >= req.max_archivos) {
        toast.error(`${req.nombre}: hasta ${req.max_archivos} archivo${req.max_archivos === 1 ? '' : 's'}.`)
        break
      }
      nuevos.push(f)
    }
    if (nuevos.length) onChange({ ...seleccion, [req.id]: [...actuales, ...nuevos] })
  }

  function quitar(req: DocumentoRequeridoPublico, i: number) {
    const arr = [...(seleccion[req.id] ?? [])]
    arr.splice(i, 1)
    onChange({ ...seleccion, [req.id]: arr })
  }

  return (
    <div id="documentos-bloque" className="space-y-4 border-t border-line pt-5">
      <div>
        <p className="label-mono">Documentación</p>
        <p className="text-sm text-ink-2 mt-1">
          Adjuntá lo que pide el evento. PDF o foto según el documento, hasta 10 MB cada archivo.
          {presentacionUnica && <> <strong>Lo que envíes queda presentado así: después no se puede cambiar ni agregar.</strong></>}
        </p>
      </div>
      {requeridos.map((req) => {
        const elegidos = seleccion[req.id] ?? []
        const marcado = resaltar && (presentacionUnica || !despues) && req.obligatorio && elegidos.length === 0
        const lleno = elegidos.length >= req.max_archivos
        return (
          <div key={req.id} className={`rounded-lg border px-4 py-3 ${marcado ? 'border-status-no' : 'border-line'}`}>
            <div className="flex items-start gap-2">
              <FileText size={16} className="mt-0.5 shrink-0 text-ink-3" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm">
                  {req.nombre}{req.obligatorio ? ' *' : <span className="text-ink-3 font-normal"> (opcional)</span>}
                </p>
                {req.descripcion && <p className="text-[13px] text-ink-2 mt-0.5 whitespace-pre-line">{req.descripcion}</p>}
                <p className="text-[12px] text-ink-3 mt-0.5">
                  {etiquetaFormatos(req)}{req.max_archivos > 1 ? ` · hasta ${req.max_archivos} archivos` : ''}
                </p>
              </div>
            </div>
            {elegidos.length > 0 && (
              <ul className="mt-2 space-y-1">
                {elegidos.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-[13px] text-ink-2">
                    <Paperclip size={13} className="shrink-0" />
                    <span className="truncate">{f.name}</span>
                    <span className="text-ink-3 shrink-0">{tamanioLegible(f.size)}</span>
                    <button type="button" className="ml-auto text-ink-3 hover:text-status-no" onClick={() => quitar(req, i)} disabled={deshabilitado} aria-label={`Quitar ${f.name}`}>
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!lleno && (
              <label className={`btn-ghost text-sm mt-2 inline-flex cursor-pointer ${deshabilitado ? 'pointer-events-none opacity-60' : ''}`}>
                <Paperclip size={14} />
                {elegidos.length ? 'Agregar otro archivo' : 'Elegir archivo'}
                <input
                  type="file"
                  className="sr-only"
                  accept={acceptDe(req)}
                  multiple={req.max_archivos - elegidos.length > 1}
                  disabled={deshabilitado}
                  onChange={(e) => { agregar(req, e.target.files); e.target.value = '' }}
                />
              </label>
            )}
            {marcado && <p className="msg-error mt-1">{presentacionUnica ? 'Adjuntalo: es obligatorio.' : 'Adjuntalo o marcá que lo enviás después.'}</p>}
          </div>
        )
      })}
      {!presentacionUnica && (faltan.length > 0 || despues) && (
        <label className="flex items-start gap-2 text-sm text-ink-2 cursor-pointer">
          <input type="checkbox" className="mt-1" checked={despues} onChange={(e) => onDespues(e.target.checked)} disabled={deshabilitado} />
          <span>
            Envío después lo que falta. Te mandamos por mail un link para subirlo
            {faltan.length > 0 ? <> ({faltan.map((f) => f.nombre).join(', ')})</> : null}.
          </span>
        </label>
      )}
    </div>
  )
}

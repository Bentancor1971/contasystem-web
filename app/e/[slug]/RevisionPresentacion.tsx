'use client'

/**
 * "Revisá tu presentación" (14/12/2026): antes de enviar una inscripción que
 * lleva documentación o anotaciones, la persona ve todo junto —sus datos, lo
 * que escribió y cada archivo— y recién ahí confirma. Las fotos se ven acá
 * mismo; los PDF se abren en otra pestaña. "Descargar todo en un PDF" arma en
 * el navegador una copia igual al legajo del desktop (lib/presentacion-pdf).
 * Nada se sube hasta "Confirmar y enviar".
 */
import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, ArrowLeft, Download, ExternalLink, FileText, Loader2, Send } from 'lucide-react'
import { tamanioLegible } from '@/lib/documentos-cliente'

export interface DocumentoEnRevision {
  id: string
  nombre: string
  obligatorio: boolean
  archivos: File[]
}

const esImagen = (f: File) => /^image\/(png|jpe?g|webp)$/i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name)

function nombreArchivoPdf(nombre: string): string {
  const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, ' ')
  return `Presentacion - ${limpio || 'inscripcion'}.pdf`
}

export function RevisionPresentacion({
  evento, nombre, datos, anotaciones, documentos, presentacionUnica, enviando, progreso, textoConfirmar, onVolver, onConfirmar,
}: {
  evento: string
  nombre: string
  datos: { etiqueta: string; valor: string }[]
  anotaciones: { nombre: string; valor: string }[]
  documentos: DocumentoEnRevision[]
  presentacionUnica: boolean
  enviando: boolean
  /** "Subiendo documentación (1 de 3)…" mientras se envía. */
  progreso: string | null
  textoConfirmar: string
  onVolver: () => void
  onConfirmar: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [armando, setArmando] = useState(false)

  // Un link local por archivo, para la miniatura y el "Ver". Se liberan al
  // cerrar. `documentos` llega memorizado: mientras se revisa no cambia.
  const [urls, setUrls] = useState<Map<File, string>>(() => new Map())
  useEffect(() => {
    const m = new Map<File, string>()
    for (const d of documentos) for (const f of d.archivos) m.set(f, URL.createObjectURL(f))
    setUrls(m)
    return () => { for (const u of m.values()) URL.revokeObjectURL(u) }
  }, [documentos])

  // Escape vuelve (salvo mientras envía); el foco arranca en el panel y la
  // página de atrás no scrollea.
  const volverRef = useRef(onVolver)
  const enviandoRef = useRef(enviando)
  useEffect(() => { volverRef.current = onVolver; enviandoRef.current = enviando })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !enviandoRef.current) volverRef.current() }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [])

  async function descargarPdf() {
    setArmando(true)
    try {
      const { armarPresentacionPdf } = await import('@/lib/presentacion-pdf')
      const r = await armarPresentacionPdf({
        evento, nombre, datos, anotaciones, presentacionUnica,
        documentos: documentos.map((d) => ({ nombre: d.nombre, obligatorio: d.obligatorio, archivos: d.archivos })),
      })
      const url = URL.createObjectURL(new Blob([r.bytes as BlobPart], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = nombreArchivoPdf(nombre)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      if (r.noIncluidos.length) {
        toast(`PDF listo (${r.paginas} hojas). No se pudo mostrar: ${r.noIncluidos.join(' · ')}. Igual se envía tal cual.`, { duration: 9000 })
      } else {
        toast.success(`PDF listo: ${r.paginas} hoja${r.paginas === 1 ? '' : 's'}.`)
      }
    } catch (err) {
      console.error('[presentacion-pdf]', err)
      toast.error('No se pudo armar el PDF. Podés revisar todo en esta pantalla y enviar igual.')
    } finally {
      setArmando(false)
    }
  }

  const faltan = documentos.filter((d) => d.obligatorio && d.archivos.length === 0)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/40 backdrop-blur-sm sm:px-4">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Revisá tu presentación"
        className="card w-full sm:max-w-2xl max-h-[100dvh] sm:max-h-[90vh] flex flex-col rise outline-none"
      >
        <div className="px-6 pt-6 pb-4 border-b border-line">
          <p className="label-mono">{evento}</p>
          <h2 className="font-display text-2xl sm:text-3xl font-medium leading-tight mt-1">Revisá tu presentación</h2>
          <p className="text-sm text-ink-2 mt-1">
            Esto es lo que vas a enviar. Si algo no está bien, volvé y corregilo antes de confirmar.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <section>
            <p className="label-mono mb-2">Tus datos</p>
            <dl className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-4 gap-y-1.5 text-[15px]">
              {datos.map((d) => (
                <div key={d.etiqueta} className="contents">
                  <dt className="text-ink-3">{d.etiqueta}</dt>
                  <dd className="text-ink-1 break-words">{d.valor || '—'}</dd>
                </div>
              ))}
            </dl>
          </section>

          {anotaciones.length > 0 && (
            <section>
              <p className="label-mono mb-2">Lo que nos contaste</p>
              <dl className="space-y-3">
                {anotaciones.map((a) => (
                  <div key={a.nombre}>
                    <dt className="text-[13px] text-ink-3">{a.nombre}</dt>
                    <dd className="text-[15px] text-ink-1 whitespace-pre-line break-words">{a.valor || '—'}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {documentos.length > 0 && (
            <section>
              <p className="label-mono mb-2">Documentos</p>
              <div className="space-y-3">
                {documentos.map((d) => (
                  <div key={d.id} className={`rounded-lg border px-4 py-3 ${d.obligatorio && !d.archivos.length ? 'border-status-no' : 'border-line'}`}>
                    <p className="font-medium text-sm">
                      {d.nombre}
                      {!d.obligatorio && <span className="text-ink-3 font-normal"> (opcional)</span>}
                    </p>
                    {d.archivos.length === 0 ? (
                      <p className="text-[13px] text-ink-3 mt-1">No adjuntado.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {d.archivos.map((f, i) => {
                          const url = urls.get(f) ?? ''
                          return (
                            <li key={`${f.name}-${i}`} className="text-[13px] text-ink-2">
                              {esImagen(f) ? (
                                <a href={url} target="_blank" rel="noopener" className="block">
                                  <img src={url} alt={f.name} className="max-h-64 w-auto max-w-full rounded border border-line bg-paper-2 object-contain" />
                                </a>
                              ) : null}
                              <div className="flex items-center gap-2 mt-1">
                                <FileText size={13} className="shrink-0 text-ink-3" />
                                <span className="truncate">{f.name}</span>
                                <span className="text-ink-3 shrink-0">{tamanioLegible(f.size)}</span>
                                <a href={url} target="_blank" rel="noopener" className="ml-auto inline-flex items-center gap-1 text-ink-2 hover:text-ink-1 shrink-0">
                                  <ExternalLink size={13} /> Ver
                                </a>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
              {faltan.length > 0 && !presentacionUnica && (
                <p className="text-[13px] text-ink-2 mt-2">
                  Lo que falta lo podés mandar después con el link que te llega por mail.
                </p>
              )}
            </section>
          )}

          {presentacionUnica && (
            <p className="flex items-start gap-2 rounded-lg border border-status-warn px-4 py-3 text-sm text-ink-1">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-status-warn" />
              <span>Al confirmar, esta presentación queda enviada así y <strong>no se puede modificar</strong>.</span>
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-line space-y-3">
          {progreso && (
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <Loader2 className="animate-spin" size={14} /> {progreso}
            </p>
          )}
          <button type="button" className="btn-primary w-full" onClick={onConfirmar} disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" size={16} /> : <Send size={16} />}
            {enviando ? 'Enviando…' : textoConfirmar}
          </button>
          <div className="flex flex-wrap gap-2 justify-between">
            <button type="button" className="btn-ghost text-sm" onClick={onVolver} disabled={enviando}>
              <ArrowLeft size={14} /> Volver a corregir
            </button>
            <button type="button" className="btn-ghost text-sm" onClick={() => { void descargarPdf() }} disabled={armando || enviando}>
              {armando ? <Loader2 className="animate-spin" size={14} /> : <Download size={14} />}
              {armando ? 'Armando el PDF…' : 'Descargar todo en un PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

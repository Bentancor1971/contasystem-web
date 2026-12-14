/**
 * Tipos y reglas de la documentación de eventos que comparten el navegador y el
 * servidor (87_, 13/12/2026). La lista la escribe el desktop en
 * `eventos_remoto.documentos_requeridos`.
 */

export interface DocumentoRequeridoPublico {
  id: string
  nombre: string
  descripcion: string | null
  obligatorio: boolean
  max_archivos: number
  /** 'pdf' = sólo PDF; 'pdf_imagen' = PDF o foto. */
  formatos: 'pdf' | 'pdf_imagen'
  orden: number
}

/**
 * Postulación (88_, 14/12/2026): en un registro sin costo, el acuse y la
 * pantalla final dicen "postulación" y, en vez de "te esperamos", que la
 * comisión la va a estudiar. `texto` es la frase que sigue a "Recibimos tu
 * postulación a …" (la propia del evento o la de ejemplo).
 */
export const TEXTO_POSTULACION_DEFAULT =
  'La comisión va a estudiar la información que enviaste y nos vamos a comunicar con vos para informarte el resultado de tu postulación.'

export interface PostulacionPublica {
  texto: string
}

export function postulacionDe(ev: { es_postulacion?: boolean | null; texto_acuse?: string | null }): PostulacionPublica | null {
  if (ev.es_postulacion !== true) return null
  return { texto: (ev.texto_acuse ?? '').trim() || TEXTO_POSTULACION_DEFAULT }
}

/** Presentación única (88_): lo adjuntado al inscribirse es definitivo; sin "lo mando después" ni link /r/ para subir. */
export const presentacionUnicaDe = (ev: { documentacion_presentacion_unica?: boolean | null }): boolean =>
  ev.documentacion_presentacion_unica === true

/** Tope por archivo: el mismo del bucket. */
export const MAX_DOCUMENTO_BYTES = 10 * 1024 * 1024

export const MIMES_DOCUMENTO = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const

export function acceptDe(req: Pick<DocumentoRequeridoPublico, 'formatos'>): string {
  return req.formatos === 'pdf' ? 'application/pdf,.pdf' : 'application/pdf,.pdf,image/png,image/jpeg,image/webp'
}

export function etiquetaFormatos(req: Pick<DocumentoRequeridoPublico, 'formatos'>): string {
  return req.formatos === 'pdf' ? 'PDF' : 'PDF o foto (JPG, PNG)'
}

export function normalizarDocumentosRequeridos(raw: unknown): DocumentoRequeridoPublico[] {
  if (!Array.isArray(raw)) return []
  const out: DocumentoRequeridoPublico[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id : ''
    const nombre = typeof o.nombre === 'string' ? o.nombre.trim() : ''
    if (!id || !nombre) continue
    const max = Math.min(5, Math.max(1, Math.trunc(Number(o.max_archivos) || 1)))
    out.push({
      id, nombre,
      descripcion: typeof o.descripcion === 'string' && o.descripcion.trim() ? o.descripcion.trim() : null,
      obligatorio: o.obligatorio === true || o.obligatorio === 1,
      max_archivos: max,
      formatos: o.formatos === 'pdf' ? 'pdf' : 'pdf_imagen',
      orden: Number(o.orden) || 0,
    })
  }
  return out.sort((a, b) => a.orden - b.orden)
}

/** Lo que el desktop sube a `documentacion_inscripcion_remoto.estado`. */
export interface EstadoDocumentacionWeb {
  documentos?: {
    requisito_id: string
    archivos?: { id: string; nombre?: string; estado: 'recibido' | 'aprobado' | 'observado'; motivo?: string | null; subido_at?: string | null }[]
  }[]
  /** Lo escrito en el desktop en los campos visibles, con su hora (gana el más nuevo). */
  anotaciones?: { campo_id: string; valor: string; at: string | null }[]
  actualizado_at?: string
}

/** Archivo ya subido al buzón, como lo manda el navegador. */
export interface ArchivoDocumentoCliente {
  requisito_id: string
  path: string
  nombre: string
  mime: string
  tamanio: number
}

// ─── Anotaciones (13/12/2026) ─────────────────────────────────────────
// Campos de texto que define el desktop por evento. A la web llegan sólo los
// que ve la persona: 'persona' (los completa ella) y 'para_persona' (los
// escribe la organización y ella los lee). Los internos nunca suben.

export type VisibilidadAnotacionWeb = 'persona' | 'para_persona'

export interface CampoAnotacionPublico {
  id: string
  nombre: string
  ayuda: string | null
  tipo: 'corto' | 'largo'
  visibilidad: VisibilidadAnotacionWeb
  obligatorio: boolean
  orden: number
}

/** Largo máximo de cada valor: el mismo del desktop. */
export const LARGO_ANOTACION: Record<CampoAnotacionPublico['tipo'], number> = { corto: 200, largo: 2000 }

export function normalizarCamposAnotacion(raw: unknown): CampoAnotacionPublico[] {
  if (!Array.isArray(raw)) return []
  const out: CampoAnotacionPublico[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id : ''
    const nombre = typeof o.nombre === 'string' ? o.nombre.trim() : ''
    const visibilidad = o.visibilidad === 'persona' ? 'persona' : o.visibilidad === 'para_persona' ? 'para_persona' : null
    if (!id || !nombre || !visibilidad) continue
    out.push({
      id, nombre, visibilidad,
      ayuda: typeof o.ayuda === 'string' && o.ayuda.trim() ? o.ayuda.trim() : null,
      tipo: o.tipo === 'largo' ? 'largo' : 'corto',
      obligatorio: visibilidad === 'persona' && (o.obligatorio === true || o.obligatorio === 1),
      orden: Number(o.orden) || 0,
    })
  }
  return out.sort((a, b) => a.orden - b.orden)
}

/** Los campos que completa la persona. */
export const camposDePersona = (c: CampoAnotacionPublico[]) => c.filter((x) => x.visibilidad === 'persona')

/** Limpia lo que manda el navegador: sólo campos de la persona, recortados a su largo. */
export function normalizarValoresAnotacion(raw: unknown, campos: CampoAnotacionPublico[]): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const c of camposDePersona(campos)) {
    const v = (raw as Record<string, unknown>)[c.id]
    if (typeof v !== 'string') continue
    out[c.id] = v.replace(/\r\n/g, '\n').trim().slice(0, LARGO_ANOTACION[c.tipo])
  }
  return out
}

/** Los obligatorios de la persona que quedaron vacíos. */
export function anotacionesObligatoriasVacias(campos: CampoAnotacionPublico[], valores: Record<string, string>): string[] {
  return camposDePersona(campos).filter((c) => c.obligatorio && !(valores[c.id] ?? '').trim()).map((c) => c.nombre)
}

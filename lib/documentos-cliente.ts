/**
 * Subida de documentación de eventos desde el navegador (87_): pide el signed
 * upload URL al server y sube el archivo DIRECTO a Storage (no pasa por Vercel).
 */
import {
  MAX_DOCUMENTO_BYTES, MIMES_DOCUMENTO,
  type ArchivoDocumentoCliente, type DocumentoRequeridoPublico,
} from '@/lib/eventos-documentacion-types'

/** Algunos navegadores (y algunos celulares) mandan `type` vacío: se deduce de la extensión. */
export function mimeDeArchivo(f: File): string {
  if ((MIMES_DOCUMENTO as readonly string[]).includes(f.type)) return f.type
  const ext = f.name.toLowerCase().split('.').pop() ?? ''
  if (ext === 'pdf') return 'application/pdf'
  if (ext === 'png') return 'image/png'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'webp') return 'image/webp'
  return f.type || ''
}

/** null si el archivo sirve para ese documento; si no, el motivo. */
export function problemaArchivo(req: DocumentoRequeridoPublico, f: File): string | null {
  const mime = mimeDeArchivo(f)
  if (req.formatos === 'pdf' && mime !== 'application/pdf') return `"${f.name}": este documento va en PDF.`
  if (!(MIMES_DOCUMENTO as readonly string[]).includes(mime)) return `"${f.name}": subí un PDF o una foto (JPG, PNG).`
  if (f.size > MAX_DOCUMENTO_BYTES) return `"${f.name}" pasa de 10 MB.`
  if (f.size === 0) return `"${f.name}" está vacío.`
  return null
}

export function tamanioLegible(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

/**
 * Sube un archivo. `urlPedido` es el endpoint que emite la subida; `extra` va
 * en su body (cédula + código en el alta).
 */
export async function subirArchivoDocumento(
  urlPedido: string, requisitoId: string, f: File, extra: Record<string, unknown> = {},
): Promise<ArchivoDocumentoCliente | { error: string }> {
  const mime = mimeDeArchivo(f)
  try {
    const res = await fetch(urlPedido, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...extra, requisito_id: requisitoId, mime, tamanio: f.size }),
    })
    const data = (await res.json().catch(() => ({}))) as { upload_url?: string; path?: string; error?: string }
    if (!res.ok || !data.upload_url || !data.path) return { error: data.error ?? 'No se pudo preparar la subida.' }
    const put = await fetch(data.upload_url, { method: 'PUT', headers: { 'Content-Type': mime }, body: f })
    if (!put.ok) return { error: `No se pudo subir "${f.name}". Reintentá.` }
    return { requisito_id: requisitoId, path: data.path, nombre: f.name.slice(0, 120), mime, tamanio: f.size }
  } catch {
    return { error: `No se pudo subir "${f.name}": revisá la conexión.` }
  }
}

/**
 * Pieza compartida por los handlers del link de documentación /r/[token] (87_).
 * No es una ruta: en el App Router sólo `route.ts` lo es.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { tokenDocValido, vistaDocumentacion, type VistaDocumentacion } from '@/lib/eventos-documentacion'
import type { DocumentoRequeridoPublico } from '@/lib/eventos-documentacion-types'

export const SIN_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate' } as const

/** El link abierto y en condiciones de recibir archivos, o el motivo por el que no. */
export async function abrirLink(admin: SupabaseClient, token: string): Promise<{ vista: VistaDocumentacion } | { error: string; status: number }> {
  if (!tokenDocValido(token)) return { error: 'Link inválido', status: 404 }
  const vista = await vistaDocumentacion(admin, token)
  if (!vista) return { error: 'Link inválido', status: 404 }
  if (!vista.habilitado || !vista.evento.abierto) return { error: 'Este link ya no recibe documentación.', status: 409 }
  return { vista }
}

/** Cuántos archivos más admite el documento: los observados no cuentan, hay que reemplazarlos. */
export function lugarLibre(vista: VistaDocumentacion, req: DocumentoRequeridoPublico): number {
  const vivos = (vista.documentos.find((d) => d.requisito_id === req.id)?.archivos ?? []).filter((a) => a.estado !== 'observado').length
  return Math.max(0, req.max_archivos - vivos)
}

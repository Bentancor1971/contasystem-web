/**
 * Documentación que pide un evento y acceso con cédula + código (server-only;
 * docs/supabase/87_eventos_documentacion.sql del repo desktop, 13/12/2026).
 *
 * - El desktop publica la lista en `eventos_remoto.documentos_requeridos`.
 * - La persona sube los archivos al buzón privado `documentos-evento` con un
 *   signed upload URL; cada archivo queda en `documentos_evento_remoto` atado al
 *   token de su link /r/. El desktop los baja y vacía el buzón.
 * - El link /r/{token} es uno por inscripción: lo crea esta web al inscribir
 *   (`documentacion_inscripcion_remoto` con inscripcion_remota_id) o el desktop.
 *   Muestra lo que pide el evento, lo que ya subió y cómo quedó cada archivo.
 * - El código de acceso: `evento_codigos_acceso_remoto` guarda
 *   sha256(evento_id:cédula normalizada:CÓDIGO). Se recalcula con lo tipeado.
 * - Anotaciones (13/12/2026): lo que escribe la persona va a
 *   `anotaciones_persona` ({campo_id: {valor, at}}); lo del desktop llega en
 *   `estado.anotaciones`. Se muestra el más nuevo de los dos.
 */
import { createHash, randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeDocumento } from '@/lib/documento'
import {
  MAX_DOCUMENTO_BYTES, MIMES_DOCUMENTO, normalizarCamposAnotacion, normalizarDocumentosRequeridos, presentacionUnicaDe,
  type CampoAnotacionPublico, type DocumentoRequeridoPublico, type EstadoDocumentacionWeb,
} from '@/lib/eventos-documentacion-types'

export const BUCKET_DOCUMENTOS = 'documentos-evento'

// ─── Código de acceso ───────────────────────────────────────────────

export function hashCodigoAcceso(eventoId: string, documento: string, codigo: string): string {
  return createHash('sha256').update(`${eventoId}:${normalizeDocumento(documento)}:${codigo.trim().toUpperCase()}`, 'utf8').digest('hex')
}

/** ¿Este código abre la inscripción de esta cédula? */
export async function codigoAccesoValido(admin: SupabaseClient, eventoId: string, documento: string, codigo: string): Promise<boolean> {
  const c = codigo.trim()
  if (c.length < 4 || c.length > 20) return false
  const { data, error } = await admin.from('evento_codigos_acceso_remoto')
    .select('codigo_hash').eq('evento_id', eventoId).eq('codigo_hash', hashCodigoAcceso(eventoId, documento, c)).maybeSingle()
  if (error) {
    console.error('[codigo acceso] consulta:', error.message)
    return false
  }
  return !!data
}

export const MENSAJE_CODIGO_INVALIDO =
  'La cédula y el código no coinciden. El código es personal y llegó en el mail de información del evento; revisá que lo hayas copiado bien.'

// ─── Subidas ─────────────────────────────────────────────────────────

const extDe = (mime: string) => (mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg')

export function mimeAdmitido(req: DocumentoRequeridoPublico, mime: string): boolean {
  if (!(MIMES_DOCUMENTO as readonly string[]).includes(mime)) return false
  return req.formatos === 'pdf' ? mime === 'application/pdf' : true
}

/** Signed upload URL para un archivo de un evento. */
export async function crearSubidaDocumento(
  admin: SupabaseClient, empresaId: string, eventoId: string, mime: string,
): Promise<{ upload_url: string; path: string } | { error: string }> {
  const path = `${empresaId}/${eventoId}/${crypto.randomUUID()}.${extDe(mime)}`
  const { data, error } = await admin.storage.from(BUCKET_DOCUMENTOS).createSignedUploadUrl(path)
  if (error || !data?.signedUrl) {
    console.error('[documentos] subida:', error?.message)
    return { error: 'No se pudo preparar la subida. Reintentá en unos segundos.' }
  }
  return { upload_url: data.signedUrl, path }
}

/** El archivo está bajo la carpeta del evento y existe en el buzón. */
async function archivoEnBuzon(admin: SupabaseClient, empresaId: string, eventoId: string, path: string): Promise<boolean> {
  const partes = path.split('/')
  if (partes.length !== 3 || partes[0] !== empresaId || partes[1] !== eventoId) return false
  const { data, error } = await admin.storage.from(BUCKET_DOCUMENTOS).list(`${empresaId}/${eventoId}`, { search: partes[2], limit: 1 })
  return !error && !!data?.some((o) => o.name === partes[2])
}

export interface ArchivoSubido {
  requisito_id: string
  path: string
  nombre: string
  mime: string
  tamanio: number
}

/** Limpia lo que manda el navegador: sólo archivos de documentos que el evento pide, con su tope. */
export function normalizarArchivos(raw: unknown, requeridos: DocumentoRequeridoPublico[]): ArchivoSubido[] {
  if (!Array.isArray(raw)) return []
  const out: ArchivoSubido[] = []
  const porReq = new Map<string, number>()
  for (const r of raw.slice(0, 50)) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const req = requeridos.find((x) => x.id === o.requisito_id)
    if (!req) continue
    const mime = typeof o.mime === 'string' ? o.mime : ''
    const path = typeof o.path === 'string' ? o.path.slice(0, 200) : ''
    const tam = Number(o.tamanio) || 0
    if (!path || !mimeAdmitido(req, mime) || tam > MAX_DOCUMENTO_BYTES) continue
    const n = (porReq.get(req.id) ?? 0) + 1
    if (n > req.max_archivos) continue
    porReq.set(req.id, n)
    out.push({
      requisito_id: req.id, path, mime, tamanio: tam,
      nombre: (typeof o.nombre === 'string' ? o.nombre : 'documento').replace(/[\\/]/g, '_').slice(0, 120) || 'documento',
    })
  }
  return out
}

/** Registra archivos ya subidos. Los que no están en el buzón se descartan. */
export async function registrarArchivos(
  admin: SupabaseClient, p: { token: string; empresaId: string; eventoId: string; origen: 'inscripcion' | 'link'; archivos: ArchivoSubido[] },
): Promise<number> {
  let n = 0
  for (const a of p.archivos) {
    if (!(await archivoEnBuzon(admin, p.empresaId, p.eventoId, a.path))) continue
    const { error } = await admin.from('documentos_evento_remoto').insert({
      token: p.token, empresa_id: p.empresaId, evento_id: p.eventoId, requisito_id: a.requisito_id,
      path: a.path, nombre: a.nombre, mime: a.mime, tamanio: a.tamanio, origen: p.origen,
    })
    if (error) console.error('[documentos] registrar:', error.message)
    else n++
  }
  return n
}

// ─── Link /r/ ────────────────────────────────────────────────────────

export function tokenNuevo(): string {
  return randomBytes(32).toString('hex')
}

export function tokenDocValido(t: string): boolean {
  return /^[a-f0-9]{64}$/.test(t)
}

type AnotacionesPersona = Record<string, { valor: string; at: string }>

const conHora = (valores: Record<string, string>, at: string): AnotacionesPersona =>
  Object.fromEntries(Object.entries(valores).filter(([, v]) => v.trim()).map(([k, v]) => [k, { valor: v, at }]))

/** Crea el link de una inscripción web recién hecha (con lo que escribió en las anotaciones). */
export async function crearLinkDocumentacion(
  admin: SupabaseClient,
  p: { empresaId: string; eventoId: string; inscripcionRemotaId: string; nombreVisible: string; anotaciones?: Record<string, string> },
): Promise<string | null> {
  const token = tokenNuevo()
  const anot = conHora(p.anotaciones ?? {}, new Date().toISOString())
  const { error } = await admin.from('documentacion_inscripcion_remoto').insert({
    token, empresa_id: p.empresaId, evento_id: p.eventoId, inscripcion_remota_id: p.inscripcionRemotaId,
    nombre_visible: p.nombreVisible, estado: {},
    // Sin la columna (87_ viejo) no se manda: la inscripción no puede caerse por esto.
    ...(Object.keys(anot).length ? { anotaciones_persona: anot } : {}),
  })
  if (error) {
    console.error('[documentos] crear link:', error.message)
    return null
  }
  return token
}

export interface VistaDocumentacion {
  token: string
  habilitado: boolean
  nombre_visible: string
  empresa_id: string
  /**
   * abierto = recibe documentación (abierto o cerrado); inscripcion_abierta = sólo 'abierto' (corregir anotaciones).
   * presentacion_unica (88_): lo presentado al inscribirse es definitivo; las dos anteriores quedan en false.
   */
  evento: { id: string; nombre: string; fecha: string | null; abierto: boolean; inscripcion_abierta: boolean; presentacion_unica: boolean }
  requeridos: DocumentoRequeridoPublico[]
  campos: CampoAnotacionPublico[]
  /** Lo vigente de cada campo: el más nuevo entre lo de la persona y lo del desktop. */
  anotaciones: Record<string, string>
  /** Por documento pedido: lo revisado (del desktop) + lo subido que todavía no bajó. */
  documentos: {
    requisito_id: string
    archivos: { id: string; nombre: string; estado: 'recibido' | 'aprobado' | 'observado' | 'en_camino'; motivo: string | null; subido_at: string | null }[]
  }[]
}

export async function vistaDocumentacion(admin: SupabaseClient, token: string): Promise<VistaDocumentacion | null> {
  const { data: cab } = await admin.from('documentacion_inscripcion_remoto')
    .select('*').eq('token', token).maybeSingle()
  if (!cab) return null
  const { data: ev } = await admin.from('eventos_remoto')
    .select('*').eq('id', cab.evento_id).maybeSingle()
  if (!ev) return null
  const { data: pend } = await admin.from('documentos_evento_remoto')
    .select('id, requisito_id, nombre, created_at').eq('token', token).order('created_at', { ascending: true })
  const estado = (cab.estado ?? {}) as EstadoDocumentacionWeb
  const requeridos = normalizarDocumentosRequeridos(ev.documentos_requeridos)
  const porReq = new Map<string, VistaDocumentacion['documentos'][number]['archivos']>()
  for (const d of estado.documentos ?? []) {
    porReq.set(d.requisito_id, (d.archivos ?? []).map((a) => ({
      id: String(a.id), nombre: String(a.nombre ?? ''), estado: a.estado, motivo: a.motivo ?? null, subido_at: a.subido_at ?? null,
    })))
  }
  for (const p of pend ?? []) {
    const arr = porReq.get(p.requisito_id) ?? []
    if (!arr.some((a) => a.id === p.id)) arr.push({ id: p.id, nombre: p.nombre, estado: 'en_camino', motivo: null, subido_at: p.created_at })
    porReq.set(p.requisito_id, arr)
  }
  const campos = normalizarCamposAnotacion(ev.anotaciones_campos)
  // Presentación única (88_): el link sólo muestra; las rutas de subida,
  // registro y anotaciones lo rechazan por estas mismas banderas.
  const unica = presentacionUnicaDe(ev)
  return {
    token, habilitado: !!cab.habilitado, nombre_visible: cab.nombre_visible || '', empresa_id: cab.empresa_id,
    evento: {
      id: ev.id, nombre: ev.nombre, fecha: ev.fecha_inicio ?? null,
      abierto: !unica && (ev.estado === 'abierto' || ev.estado === 'cerrado'), inscripcion_abierta: !unica && ev.estado === 'abierto',
      presentacion_unica: unica,
    },
    requeridos,
    campos,
    anotaciones: anotacionesVigentes(campos, (cab.anotaciones_persona ?? {}) as AnotacionesPersona, estado.anotaciones ?? []),
    documentos: [...porReq.entries()].map(([requisito_id, archivos]) => ({ requisito_id, archivos })),
  }
}

const ms = (s: string | null | undefined) => {
  const t = s ? Date.parse(s) : NaN
  return Number.isFinite(t) ? t : 0
}

/** Por campo: lo del desktop o lo de la persona, el más nuevo. Los 'para_persona' sólo del desktop. */
function anotacionesVigentes(
  campos: CampoAnotacionPublico[], persona: AnotacionesPersona, desk: { campo_id: string; valor: string; at: string | null }[],
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const c of campos) {
    const d = desk.find((x) => x.campo_id === c.id)
    const p = c.visibilidad === 'persona' ? persona[c.id] : undefined
    const v = p && (!d || ms(p.at) > ms(d.at)) ? p.valor : d?.valor ?? ''
    if (v.trim()) out[c.id] = v
  }
  return out
}

/**
 * Guarda lo que la persona corrigió en /r/: sólo los campos que cambiaron
 * llevan hora nueva (así no pisan lo que el desktop escribió después).
 */
export async function guardarAnotacionesPersona(
  admin: SupabaseClient, vista: VistaDocumentacion, valores: Record<string, string>,
): Promise<{ cambiados: number } | { error: string }> {
  const { data: cab, error: e1 } = await admin.from('documentacion_inscripcion_remoto')
    .select('anotaciones_persona').eq('token', vista.token).maybeSingle()
  if (e1 || !cab) return { error: 'No se pudo leer la inscripción.' }
  const previo = (cab.anotaciones_persona ?? {}) as AnotacionesPersona
  const at = new Date().toISOString()
  const nuevo: AnotacionesPersona = { ...previo }
  let cambiados = 0
  for (const [id, v] of Object.entries(valores)) {
    if ((vista.anotaciones[id] ?? '') === v) continue
    nuevo[id] = { valor: v, at }
    cambiados++
  }
  if (!cambiados) return { cambiados }
  const { error } = await admin.from('documentacion_inscripcion_remoto').update({ anotaciones_persona: nuevo }).eq('token', vista.token)
  if (error) {
    console.error('[anotaciones] guardar:', error.message)
    return { error: 'No se pudo guardar. Reintentá en unos segundos.' }
  }
  return { cambiados }
}

/** Los obligatorios que todavía no tienen ningún archivo vivo (para el acuse). */
export function obligatoriosSinArchivo(requeridos: DocumentoRequeridoPublico[], archivos: { requisito_id: string }[]): string[] {
  return requeridos.filter((r) => r.obligatorio && !archivos.some((a) => a.requisito_id === r.id)).map((r) => r.nombre)
}

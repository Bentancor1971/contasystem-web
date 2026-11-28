/**
 * Link personal de la inscripción, /i/{token} (fase 4 de conceptos y cuotas;
 * docs/supabase/84_eventos_link_personal.sql en el repo del desktop).
 *
 * La credencial y el estado de cuenta los publica el desktop en
 * `cuentas_inscripcion_remoto`. Acá sólo se llaman las RPCs (SECURITY DEFINER,
 * service_role) y se arma lo que se ofrece para agregar. Mismo circuito que la
 * ficha web (/f/): token + segundo factor, bloqueo por credencial en la base.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { conceptosPublicos, normalizarConceptos, precioConcepto, type UsoConceptos } from '@/lib/eventos-conceptos'
import { contarUsoConceptos } from '@/lib/eventos'

export * from './portal-inscripcion-types'
import { esErrorPortal, BUCKET_COMPROBANTES, type AgregadoPortal, type CuentaInscripcion, type CuentaValidada, type DeclaracionPortal, type ErrorPortal, type Ofrecible } from './portal-inscripcion-types'

export async function buscarCuentaInscripcion(admin: SupabaseClient, token: string): Promise<{
  ok: true; nombre_visible: string; evento_nombre: string | null; modo_factor: 'cedula' | 'codigo'; verificacion_digitos: number
  habilitado: boolean; bloqueado: boolean
} | ErrorPortal> {
  const { data, error } = await admin.rpc('buscar_cuenta_inscripcion', { p_token: token })
  if (error) { console.error('[portal] buscar:', error.message); return { error: 'credencial_inexistente' } }
  return data
}

/** El factor abre la cuenta (y cuenta los fallos en la base). */
export async function abrirCuenta(admin: SupabaseClient, token: string, factor: string): Promise<(CuentaValidada & { empresa_id: string; evento_id: string }) | ErrorPortal> {
  const { data, error } = await admin.rpc('validar_cuenta_inscripcion', { p_token: token, p_factor: factor })
  if (error) { console.error('[portal] validar:', error.message); return { error: 'error' } }
  if (esErrorPortal(data)) return data
  const r = data as { empresa_id: string; evento_id: string; cuenta: CuentaInscripcion; declaraciones: DeclaracionPortal[]; agregados: AgregadoPortal[] }
  const ofrecibles = r.cuenta.puede_agregar ? await ofreciblesDe(admin, r.evento_id, r.cuenta, r.agregados) : []
  return { ok: true, empresa_id: r.empresa_id, evento_id: r.evento_id, cuenta: r.cuenta, declaraciones: r.declaraciones ?? [], agregados: r.agregados ?? [], ofrecibles }
}

/** Los agregados del evento que todavía no tomó (ni pidió), con su precio para esta persona. */
async function ofreciblesDe(admin: SupabaseClient, eventoId: string, cuenta: CuentaInscripcion, agregados: AgregadoPortal[]): Promise<Ofrecible[]> {
  const { data } = await admin.from('eventos_remoto').select('conceptos, estado').eq('id', eventoId).maybeSingle()
  if (!data || data.estado !== 'abierto') return []
  const conceptos = normalizarConceptos(data.conceptos).filter(c => !c.clave && c.activo)
  if (!conceptos.length) return []
  const uso: UsoConceptos = conceptos.some(c => c.cupo != null) ? await contarUsoConceptos(admin, eventoId) : new Map()
  const tomados = new Set([...cuenta.items.map(i => i.concepto_id), ...agregados.filter(a => a.estado === 'pendiente').map(a => a.concepto_id)])
  return conceptosPublicos(conceptos, uso)
    .filter(c => !tomados.has(c.id))
    .map(c => ({
      concepto: c,
      contado: precioConcepto(c, cuenta.categoria_id, cuenta.tipo_participante, cuenta.moneda.codigo, false),
      en_cuotas: c.permite_financiado ? precioConcepto(c, cuenta.categoria_id, cuenta.tipo_participante, cuenta.moneda.codigo, true) : null,
    }))
    .filter(o => o.contado != null)
}

export async function crearSubidaComprobante(admin: SupabaseClient, empresaId: string, mime: string): Promise<{ upload_url: string; path: string } | ErrorPortal> {
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const path = `${empresaId}/${crypto.randomUUID()}.${ext}`
  const { data, error } = await admin.storage.from(BUCKET_COMPROBANTES).createSignedUploadUrl(path)
  if (error || !data?.signedUrl) { console.error('[portal] subida:', error?.message); return { error: 'subida_error' } }
  return { upload_url: data.signedUrl, path }
}

export async function registrarDeclaracion(admin: SupabaseClient, token: string, factor: string, row: Record<string, unknown>): Promise<{ ok: true; id: string } | ErrorPortal> {
  const { data, error } = await admin.rpc('registrar_declaracion_portal', { p_token: token, p_factor: factor, p_row: row })
  if (error) { console.error('[portal] declarar:', error.message); return { error: 'error' } }
  return data
}

export async function registrarAgregado(admin: SupabaseClient, token: string, factor: string, row: Record<string, unknown>): Promise<{ ok: true; id: string } | ErrorPortal> {
  const { data, error } = await admin.rpc('registrar_agregado_portal', { p_token: token, p_factor: factor, p_row: row })
  if (error) { console.error('[portal] agregar:', error.message); return { error: 'error' } }
  return data
}

/**
 * POST /api/inscripcion/[token]/declarar
 *   body: { factor, importe, fecha, medio, referencia?, cuotas?: string[], comprobante_path?, comprobante_mime?, observaciones? }
 *
 * Endpoint PÚBLICO. Registra la declaración de un pago hecha desde el link
 * personal (D3: cuotas marcadas o importe a cuenta; P12: medio, referencia y
 * comprobante). La RPC revalida el factor, que el link admita pagos y que el
 * comprobante exista en Storage. El desktop la baja a "Pagos web pendientes".
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { esErrorPortal, registrarDeclaracion } from '@/lib/portal-inscripcion'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { leerPedido, SIN_CACHE } from '../_comun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const p = await leerPedido(req, params)
    if ('respuesta' in p) return p.respuesta
    const b = p.body
    const importe = Math.round((Number(b.importe) || 0) * 100) / 100
    if (!(importe > 0)) return NextResponse.json({ error: 'importe_invalido' }, { headers: SIN_CACHE })
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(str(b.fecha, 10)) ? str(b.fecha, 10) : null
    const cuotas = Array.isArray(b.cuotas) ? (b.cuotas as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 60) : []
    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.portalEnviar))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const r = await registrarDeclaracion(admin, p.token, p.factor, {
      importe, fecha, medio: str(b.medio, 30), referencia: str(b.referencia, 80) || null,
      cuotas, comprobante_path: str(b.comprobante_path, 200) || null, comprobante_mime: str(b.comprobante_mime, 60) || null,
      observaciones: str(b.observaciones, 300) || null,
    })
    if (esErrorPortal(r)) return NextResponse.json(r, { headers: SIN_CACHE })
    return NextResponse.json(r, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/inscripcion/[token]/declarar] error:', err)
    return NextResponse.json({ error: 'error' }, { status: 500, headers: SIN_CACHE })
  }
}

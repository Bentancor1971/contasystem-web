/**
 * POST /api/inscripcion/[token]/forma-pago   body: { factor, concepto_id: string | null, cuotas }
 *
 * Endpoint PÚBLICO. Etapa T8-b (docs/eventos-cuotas-total-propuesta.md §8, en
 * el desktop): la persona pide cambiar la forma de pago de su inscripción ya
 * hecha. No se aplica solo: viaja como pedido (por agregados_portal_remoto, con
 * el concepto especial FORMA_PAGO) y el desktop lo confirma o lo rechaza con el
 * motivo. Lo que se puede pedir lo dice `cuenta.forma_pago`, que arma el desktop.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { abrirCuenta, esErrorPortal, registrarAgregado } from '@/lib/portal-inscripcion'
import { FORMA_PAGO } from '@/lib/portal-inscripcion-types'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { leerPedido, SIN_CACHE } from '../_comun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const p = await leerPedido(req, params)
    if ('respuesta' in p) return p.respuesta
    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.portalEnviar))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const r = await abrirCuenta(admin, p.token, p.factor)
    if (esErrorPortal(r)) return NextResponse.json(r, { headers: SIN_CACHE })
    const conceptoId = typeof p.body.concepto_id === 'string' && p.body.concepto_id ? p.body.concepto_id : null
    const fila = (r.cuenta.forma_pago ?? []).find(f => (f.concepto_id ?? null) === conceptoId)
    if (!fila) return NextResponse.json({ error: 'sin_forma_pago' }, { headers: SIN_CACHE })
    // 1 cuota no se ofrece (07/12: sería el contado con recargo): si llega, es contado.
    const pedidas = Math.max(0, Math.min(fila.cuotas_max, Math.floor(Number(p.body.cuotas) || 0)))
    const cuotas = pedidas === 1 ? 0 : pedidas
    if (cuotas === fila.actual) return NextResponse.json({ error: 'sin_cambio' }, { headers: SIN_CACHE })
    const a = await registrarAgregado(admin, p.token, p.factor, {
      concepto_id: conceptoId ? `${FORMA_PAGO}:${conceptoId}` : FORMA_PAGO,
      nombre: `${cuotas > 0 ? 'Cambio de forma de pago' : 'Cambio a contado'}${conceptoId ? ` (${fila.nombre})` : ''}`,
      cantidad: 1, opcion: null, cuotas: cuotas || null, importe: 0,
    })
    return NextResponse.json(a, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/inscripcion/[token]/forma-pago] error:', err)
    return NextResponse.json({ error: 'error' }, { status: 500, headers: SIN_CACHE })
  }
}

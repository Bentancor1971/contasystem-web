/**
 * POST /api/inscripcion/[token]/agregar   body: { factor, concepto_id, cantidad?, opcion?, cuotas? }
 *
 * Endpoint PÚBLICO. Pide sumar un concepto a la inscripción desde el link
 * personal (P8: sólo agregar). El precio, la opción, la cantidad, el cupo y el
 * plan se deciden acá con lo publicado; el desktop lo aplica al sincronizar y
 * vuelve a controlar el precio.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { abrirCuenta, esErrorPortal, registrarAgregado } from '@/lib/portal-inscripcion'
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
    if (!r.cuenta.puede_agregar) return NextResponse.json({ error: 'no_admite_agregados' }, { headers: SIN_CACHE })
    const id = typeof p.body.concepto_id === 'string' ? p.body.concepto_id : ''
    const o = r.ofrecibles.find(x => x.concepto.id === id)
    if (!o) return NextResponse.json({ error: 'sin_precio' }, { headers: SIN_CACHE })
    if (o.concepto.completo) return NextResponse.json({ error: 'sin_lugares' }, { headers: SIN_CACHE })
    const c = o.concepto
    const cantidad = c.admite_cantidad ? Math.max(1, Math.min(c.cantidad_max ?? 99, Math.floor(Number(p.body.cantidad) || 1))) : 1
    const pedidas = Math.floor(Number(p.body.cuotas) || 0)
    const cuotas = c.permite_financiado && c.plan
      // 1 cuota no se ofrece donde hay contado (07/12): si llega, es contado.
      ? (pedidas >= 2 || (pedidas === 1 && !c.permite_contado) ? Math.min(pedidas, c.plan.cuotas_max) : (c.permite_contado ? 0 : c.plan.cuotas_max))
      : 0
    const unitario = cuotas > 0 ? (o.en_cuotas ?? o.contado) : o.contado
    if (unitario == null) return NextResponse.json({ error: 'sin_precio' }, { headers: SIN_CACHE })
    let opcion = typeof p.body.opcion === 'string' ? p.body.opcion.trim().slice(0, 60) : ''
    if (c.opciones.length && !c.opciones.includes(opcion)) opcion = c.opciones[0]
    const a = await registrarAgregado(admin, p.token, p.factor, {
      concepto_id: c.id, nombre: c.nombre, cantidad, opcion: opcion || null, cuotas: cuotas || null,
      importe: Math.round(unitario * cantidad * 100) / 100,
    })
    return NextResponse.json(a, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/inscripcion/[token]/agregar] error:', err)
    return NextResponse.json({ error: 'error' }, { status: 500, headers: SIN_CACHE })
  }
}

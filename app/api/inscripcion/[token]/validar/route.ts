/**
 * POST /api/inscripcion/[token]/validar   body: { factor }
 *
 * Endpoint PÚBLICO. Segundo factor del link personal: los últimos 4 dígitos de
 * la cédula o el código del mail. Si acierta, devuelve el estado de cuenta
 * (lo publica el desktop), las declaraciones y agregados que la persona ya
 * mandó, y los conceptos que puede sumar. Se usa también para refrescar
 * después de enviar algo.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { abrirCuenta, esErrorPortal } from '@/lib/portal-inscripcion'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { leerPedido, SIN_CACHE } from '../_comun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const p = await leerPedido(req, params)
    if ('respuesta' in p) return p.respuesta
    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.portalValidar))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const r = await abrirCuenta(admin, p.token, p.factor)
    if (esErrorPortal(r)) return NextResponse.json(r, { headers: SIN_CACHE })
    // La empresa y el evento no le sirven al navegador.
    const { empresa_id: _e, evento_id: _v, ...salida } = r
    void _e; void _v
    return NextResponse.json(salida, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/inscripcion/[token]/validar] error:', err)
    return NextResponse.json({ error: 'error' }, { status: 500, headers: SIN_CACHE })
  }
}

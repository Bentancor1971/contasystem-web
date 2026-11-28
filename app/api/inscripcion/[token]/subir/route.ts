/**
 * POST /api/inscripcion/[token]/subir   body: { factor, mime }
 *
 * Endpoint PÚBLICO. Emite el signed upload URL para que el navegador suba el
 * comprobante DIRECTO a Storage (no pasa por Vercel), en un path que arma el
 * server bajo la carpeta de la empresa. Revalida el factor. El bucket limita
 * tamaño (5 MB) y tipo (imagen o PDF); el comprobante recién cuenta cuando
 * /declarar lo encuentra en Storage.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { abrirCuenta, crearSubidaComprobante, esErrorPortal, MIMES_COMPROBANTE } from '@/lib/portal-inscripcion'
import { LIMITES, permitido, RESPUESTA_429 } from '@/lib/rate-limit'
import { leerPedido, SIN_CACHE } from '../_comun'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const p = await leerPedido(req, params)
    if ('respuesta' in p) return p.respuesta
    const mime = typeof p.body.mime === 'string' ? p.body.mime : ''
    if (!(MIMES_COMPROBANTE as readonly string[]).includes(mime)) {
      return NextResponse.json({ error: 'tipo_no_admitido' }, { headers: SIN_CACHE })
    }
    const admin = createAdminClient()
    if (!(await permitido(admin, req, LIMITES.portalSubir))) {
      return NextResponse.json(RESPUESTA_429, { status: 429, headers: SIN_CACHE })
    }
    const r = await abrirCuenta(admin, p.token, p.factor)
    if (esErrorPortal(r)) return NextResponse.json(r, { headers: SIN_CACHE })
    if (!r.cuenta.puede_declarar) return NextResponse.json({ error: 'no_admite_pagos' }, { headers: SIN_CACHE })
    const s = await crearSubidaComprobante(admin, r.empresa_id, mime)
    if (esErrorPortal(s)) return NextResponse.json(s, { status: 500, headers: SIN_CACHE })
    return NextResponse.json({ ok: true, ...s }, { headers: SIN_CACHE })
  } catch (err) {
    console.error('[POST /api/inscripcion/[token]/subir] error:', err)
    return NextResponse.json({ error: 'error' }, { status: 500, headers: SIN_CACHE })
  }
}

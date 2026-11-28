/**
 * Pieza compartida por los handlers del link personal /i/[token] (84_).
 * No es una ruta: en el App Router sólo `route.ts` lo es.
 */
import { NextResponse } from 'next/server'
import { tokenValido } from '@/lib/elecciones-types'

/** Nada de esto se cachea: traen el estado de cuenta de una persona o escriben. */
export const SIN_CACHE = { 'Cache-Control': 'no-store, no-cache, must-revalidate' } as const

/** El factor tal como viaja: vacío o con basura sale por la misma puerta que uno equivocado. */
export function factorDelBody(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const f = v.trim()
  if (f === '' || f.length > 40) return null
  return f
}

/** Lee el body JSON y el token; null si algo no sirve (la respuesta ya armada). */
export async function leerPedido(req: Request, params: Promise<{ token: string }>): Promise<
  { token: string; factor: string; body: Record<string, unknown> } | { respuesta: NextResponse }
> {
  const { token } = await params
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return { respuesta: NextResponse.json({ error: 'JSON inválido' }, { status: 400, headers: SIN_CACHE }) }
  }
  const factor = factorDelBody(body.factor)
  if (!tokenValido(token) || factor === null) {
    return { respuesta: NextResponse.json({ error: 'factor_incorrecto' }, { headers: SIN_CACHE }) }
  }
  return { token, factor, body }
}

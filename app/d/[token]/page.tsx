/**
 * /d/[token] — Link único del mail de inscripción para avisar el pago por
 * depósito (docs/supabase/86_eventos_link_pago_inscripcion.sql).
 *
 * `/d/` de *depósito* (`/p/` ya es postularse a una convocatoria). El token
 * identifica la inscripción: no hay segundo factor (D1) y sólo se muestra
 * "María P.", el evento, el importe, la referencia y la cuenta. Cuando el
 * desktop creó el link personal /i/, redirige ahí (D2).
 */
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { tokenValido } from '@/lib/elecciones-types'
import { ipDeHeaders, LIMITES, permitidoPorIp } from '@/lib/rate-limit'
import { buscarInscripcionPorTokenPago, linkPersonalDe, vistaLinkPago } from '@/lib/evento-link-pago'
import { AvisarPago } from './AvisarPago'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Avisar mi pago',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper">
      <div className="mx-auto w-full max-w-2xl px-5 sm:px-6 py-10 sm:py-14">
        {children}
        <footer className="font-mono text-[11px] text-ink-3 mt-14">CONTASYSTEM · MI PAGO</footer>
      </div>
    </main>
  )
}

function Cortada({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Marco>
      <div className="rise">
        <span className="label-mono">Mi pago</span>
        <div className="voto-aviso voto-aviso--alto mt-6" role="status">
          <h2 className="font-display text-2xl font-medium leading-tight mb-2">{titulo}</h2>
          <p className="text-ink-2 text-[17px] leading-relaxed">{detalle}</p>
        </div>
      </div>
    </Marco>
  )
}

export default async function LinkPagoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const LINK_INVALIDO = { titulo: 'El link no es válido', detalle: 'Revisá que hayas abierto el link completo tal como llegó al mail.' }
  if (!tokenValido(token)) return <Cortada {...LINK_INVALIDO} />

  const admin = createAdminClient()
  const ip = ipDeHeaders(await headers())
  if (!(await permitidoPorIp(admin, ip, LIMITES.portalVer))) {
    return <Cortada titulo="Demasiados intentos" detalle="Esperá un momento y volvé a abrir el link de tu mail." />
  }
  const encontrada = await buscarInscripcionPorTokenPago(admin, token)
  if (!encontrada) return <Cortada {...LINK_INVALIDO} />

  // D2: el link personal tiene todo (estado de cuenta, cuotas, comprobante).
  const personal = await linkPersonalDe(admin, encontrada.insc.id as string)
  if (personal?.vigente) redirect(`/i/${personal.token}`)
  if (personal) {
    return <Cortada titulo="Este link ya no está vigente" detalle="Tu inscripción no tiene pagos pendientes por acá. Si creés que es un error, comunicate con la organización." />
  }

  const vista = await vistaLinkPago(admin, encontrada)
  return (
    <Marco>
      <header className="rise mb-8">
        <span className="label-mono">{vista.evento_nombre}{vista.evento_fecha ? ` · ${vista.evento_fecha}` : ''}</span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.05] mt-3 mb-4">Hola, {vista.nombre_visible}</h1>
        <p className="text-ink-2 text-[17px] leading-relaxed">
          Cuando hayas depositado o transferido, avisanos acá con la referencia de la operación. La organización lo
          verifica contra el banco y te confirma.
        </p>
        <div className="perforated mt-8" />
      </header>
      <AvisarPago token={token} vista={vista} />
    </Marco>
  )
}

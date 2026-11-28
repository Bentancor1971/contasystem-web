/**
 * /i/[token] — Link personal de una inscripción (fase 4 de conceptos y cuotas;
 * docs/supabase/84_eventos_link_personal.sql en el repo del desktop).
 *
 * `/i/` de *inscripción*, como `/f/` ficha y `/v/` votar. Mismo circuito que la
 * ficha: token personal + segundo factor (últimos 4 dígitos de la cédula, o el
 * código del mail si la cédula no es válida). Adentro la persona ve su estado
 * de cuenta, declara pagos con el comprobante y suma conceptos. Nada se aplica
 * en el momento: lo revisa la organización desde el desktop.
 *
 * Antes del factor sólo se ve `nombre_visible` ("María P.") y el evento.
 */
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { buscarCuentaInscripcion, esErrorPortal } from '@/lib/portal-inscripcion'
import { tokenValido } from '@/lib/elecciones-types'
import { ipDeHeaders, LIMITES, permitidoPorIp } from '@/lib/rate-limit'
import { PortalInscripcion } from './PortalInscripcion'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mi inscripción',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper">
      <div className="mx-auto w-full max-w-2xl px-5 sm:px-6 py-10 sm:py-14">
        {children}
        <footer className="font-mono text-[11px] text-ink-3 mt-14">CONTASYSTEM · MI INSCRIPCIÓN</footer>
      </div>
    </main>
  )
}

function Cortada({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Marco>
      <div className="rise">
        <span className="label-mono">Mi inscripción</span>
        <div className="voto-aviso voto-aviso--alto mt-6" role="status">
          <h2 className="font-display text-2xl font-medium leading-tight mb-2">{titulo}</h2>
          <p className="text-ink-2 text-[17px] leading-relaxed">{detalle}</p>
        </div>
      </div>
    </Marco>
  )
}

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const LINK_INVALIDO = { titulo: 'El link no es válido', detalle: 'Revisá que hayas abierto el link completo tal como llegó al mail.' }
  if (!tokenValido(token)) return <Cortada {...LINK_INVALIDO} />

  const admin = createAdminClient()
  const ip = ipDeHeaders(await headers())
  if (!(await permitidoPorIp(admin, ip, LIMITES.portalVer))) {
    return <Cortada titulo="Demasiados intentos" detalle="Esperá un momento y volvé a abrir el link de tu mail." />
  }
  const estado = await buscarCuentaInscripcion(admin, token)
  if (esErrorPortal(estado)) return <Cortada {...LINK_INVALIDO} />
  if (!estado.habilitado) {
    return <Cortada titulo="Este link ya no está vigente" detalle="La inscripción ya no admite consultas por acá. Si creés que es un error, comunicate con la organización." />
  }
  if (estado.bloqueado) {
    return <Cortada titulo="Demasiados intentos" detalle="Por seguridad, este acceso quedó bloqueado unos minutos. Esperá y volvé a abrir el link." />
  }

  return (
    <Marco>
      <header className="rise mb-8">
        <span className="label-mono">{estado.evento_nombre ?? 'Mi inscripción'}</span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.05] mt-3 mb-4">Hola, {estado.nombre_visible}</h1>
        <p className="text-ink-2 text-[17px] leading-relaxed">
          Acá ves lo que tomaste, tus cuotas y tus pagos. Podés registrar un pago con su comprobante y sumar
          conceptos. Lo revisa la organización: no se aplica en el momento.
        </p>
        <div className="perforated mt-8" />
      </header>
      <PortalInscripcion token={token} modoFactor={estado.modo_factor} verificacionDigitos={estado.verificacion_digitos} />
    </Marco>
  )
}

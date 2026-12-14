/**
 * /r/[token] — Link de la documentación de una inscripción (87_).
 *
 * `/r/` de *registro*: lo crea la web al inscribirse (o el desktop) y llega en
 * el acuse y en los avisos de "falta documentación". El token es la credencial
 * (64 hex, sin segundo factor, como el /d/ del pago). Muestra lo que pide el
 * evento, lo que ya se mandó y cómo quedó cada archivo, y deja subir.
 * Desde el 13/12/2026 también las anotaciones: las que completa la persona (y
 * corrige con la inscripción abierta) y las que le deja la organización.
 */
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { ipDeHeaders, LIMITES, permitidoPorIp } from '@/lib/rate-limit'
import { tokenDocValido, vistaDocumentacion } from '@/lib/eventos-documentacion'
import { MiDocumentacion } from './MiDocumentacion'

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
        <footer className="font-mono text-[11px] text-ink-3 mt-14">CONTASYSTEM · MI DOCUMENTACIÓN</footer>
      </div>
    </main>
  )
}

function Cortada({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Marco>
      <div className="rise">
        <span className="label-mono">Mi documentación</span>
        <div className="voto-aviso voto-aviso--alto mt-6" role="status">
          <h2 className="font-display text-2xl font-medium leading-tight mb-2">{titulo}</h2>
          <p className="text-ink-2 text-[17px] leading-relaxed">{detalle}</p>
        </div>
      </div>
    </Marco>
  )
}

function fechaCorta(iso: string | null): string | null {
  if (!iso) return null
  const [y, m, d] = iso.slice(0, 10).split('-')
  return y && m && d ? `${d}/${m}/${y}` : null
}

export default async function DocumentacionPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const LINK_INVALIDO = { titulo: 'El link no es válido', detalle: 'Revisá que hayas abierto el link completo tal como llegó al mail.' }
  if (!tokenDocValido(token)) return <Cortada {...LINK_INVALIDO} />

  const admin = createAdminClient()
  const ip = ipDeHeaders(await headers())
  if (!(await permitidoPorIp(admin, ip, LIMITES.portalVer))) {
    return <Cortada titulo="Demasiados intentos" detalle="Esperá un momento y volvé a abrir el link de tu mail." />
  }
  const vista = await vistaDocumentacion(admin, token)
  if (!vista) return <Cortada {...LINK_INVALIDO} />
  if (!vista.habilitado) {
    return <Cortada titulo="Este link ya no está vigente" detalle="La inscripción ya no recibe documentación. Si creés que es un error, comunicate con la organización." />
  }
  if (vista.requeridos.length === 0 && vista.campos.length === 0) {
    return <Cortada titulo="No hay nada pendiente" detalle="Este evento ya no pide documentación ni datos." />
  }

  const fecha = fechaCorta(vista.evento.fecha)
  const nombre = vista.nombre_visible.split(' ')[0] || ''
  return (
    <Marco>
      <header className="rise mb-8">
        <span className="label-mono">{vista.evento.nombre}{fecha ? ` · ${fecha}` : ''}</span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.05] mt-3 mb-4">
          {nombre ? `Hola, ${nombre}` : vista.requeridos.length ? 'Tu documentación' : 'Tu inscripción'}
        </h1>
        <p className="text-ink-2 text-[17px] leading-relaxed">
          {vista.requeridos.length && vista.evento.presentacion_unica
            ? 'Acá ves lo que nos mandaste al inscribirte y cómo quedó cada documento.'
            : vista.requeridos.length
            ? 'Acá ves lo que pide el evento, lo que ya nos mandaste y cómo quedó cada documento. Si algo quedó observado, subilo de nuevo.'
            : 'Acá ves lo que nos contaste al inscribirte y las novedades que te deje la organización.'}
        </p>
        <div className="perforated mt-8" />
      </header>
      <MiDocumentacion token={token} vistaInicial={vista} abierto={vista.evento.abierto} />
    </Marco>
  )
}

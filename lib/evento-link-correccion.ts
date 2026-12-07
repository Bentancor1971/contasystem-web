/**
 * Corregir un aviso de pago pendiente (server-only).
 *
 * Quien ya avisó un pago que todavía no se verificó y vuelve a avisarlo desde
 * la página del evento (con la cédula o con la referencia IN1234) no lo
 * reemplaza ahí: las dos cosas se consiguen —la cédula es semipública, la
 * referencia es correlativa y la búsqueda por cédula la muestra—, así que
 * ninguna prueba que es la misma persona. En cambio, le mandamos a la casilla
 * de SU inscripción el link único (/d/{token_pago}, 86_), que no se puede
 * adivinar y sí reemplaza el aviso. Quien pide el link no elige el destino.
 *
 * Sin copia oculta a la casilla de la empresa: es un trámite de la persona, no
 * un comprobante.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadGmailAccountForEmpresa } from '@/lib/birthday-template-store'
import { loadEmpresaBranding } from '@/lib/empresa-branding'
import { sendTextoEmail } from '@/lib/mailer'
import { escapeHtml } from '@/lib/sanitize-html'
import type { EventoRemoto } from '@/lib/eventos-types'

export type ResultadoLinkCorreccion =
  | { enviado: true }
  | { enviado: false; motivo: 'sin_casilla' | 'sin_destino' | 'sin_token' | 'error' }

export async function enviarLinkCorreccionPago(
  admin: SupabaseClient,
  p: { evento: EventoRemoto; insc: Record<string, unknown>; origen: string },
): Promise<ResultadoLinkCorreccion> {
  try {
    const to = ((p.insc.mail as string | null) ?? '').trim()
    if (!to.includes('@')) return { enviado: false, motivo: 'sin_destino' }
    const token = (p.insc.token_pago as string | null) ?? ''
    if (!token) return { enviado: false, motivo: 'sin_token' }

    const [cuenta, marca] = await Promise.all([
      loadGmailAccountForEmpresa(admin, p.evento.empresa_id),
      loadEmpresaBranding(admin, p.evento.empresa_id),
    ])
    if (!cuenta) return { enviado: false, motivo: 'sin_casilla' }

    const empresaNombre = marca?.empresa.nombre || cuenta.fromName
    const color = marca?.branding.color_primary || '#334155'
    const link = `${p.origen.replace(/\/+$/, '')}/d/${token}`
    const nombre = ((p.insc.nombre as string | null) ?? '').trim().split(/\s+/)[0] ?? ''
    const numero = (p.insc.numero as string | null) ?? null
    const subject = `${p.evento.nombre} - Corregir el aviso de tu pago`

    const text = [
      `${empresaNombre} - ${p.evento.nombre}`,
      '',
      `${nombre ? `Hola, ${nombre}. ` : ''}Pediste corregir el aviso del pago de tu inscripción${numero ? ` ${numero}` : ''}.`,
      'Ya hay uno sin verificar: para reemplazarlo, entrá a este link y cargá la referencia correcta.',
      '',
      link,
      '',
      'El link es personal: no lo compartas. Si no lo pediste vos, ignorá este mail; tu aviso sigue como estaba.',
    ].join('\n')

    const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb;">
      <div style="background:${escapeHtml(color)};padding:18px 24px;">
        <p style="margin:0;color:#ffffff;font-size:16px;font-weight:bold;">${escapeHtml(empresaNombre)}</p>
      </div>
      <div style="padding:24px;">
        <h1 style="margin:0 0 8px;font-size:18px;color:#111827;">Corregir el aviso de tu pago</h1>
        <p style="margin:0 0 6px;font-size:14px;color:#374151;line-height:1.5;">
          ${nombre ? `Hola, ${escapeHtml(nombre)}. ` : ''}Pediste corregir el aviso del pago de tu inscripción
          ${numero ? `<strong>${escapeHtml(numero)}</strong> ` : ''}a <strong>${escapeHtml(p.evento.nombre)}</strong>.
        </p>
        <p style="margin:0 0 20px;font-size:14px;color:#374151;line-height:1.5;">
          Ya hay uno sin verificar: para reemplazarlo, entrá con este botón y cargá la referencia correcta.
        </p>
        <p style="margin:0 0 20px;">
          <a href="${escapeHtml(link)}" style="display:inline-block;background:${escapeHtml(color)};color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 22px;border-radius:6px;">Corregir mi aviso de pago</a>
        </p>
        <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">
          El link es personal: no lo compartas. Si no lo pediste vos, ignorá este mail; tu aviso sigue como estaba.
        </p>
      </div>
    </div>
  </div>
</body></html>`

    const r = await sendTextoEmail({ cuenta, to, subject, text, html })
    if (!r.ok) {
      console.warn('[link-correccion] no se pudo enviar:', r.error)
      return { enviado: false, motivo: 'error' }
    }
    return { enviado: true }
  } catch (err) {
    console.error('[link-correccion] error:', err)
    return { enviado: false, motivo: 'error' }
  }
}

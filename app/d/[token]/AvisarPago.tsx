'use client'

/**
 * El aviso de pago del link único /d/{token} (ver page.tsx). Muestra lo que
 * hay que pagar y a dónde, y pide sólo la referencia de la operación: la
 * inscripción ya la identifica el link.
 */
import { useState } from 'react'
import { CheckCircle2, Landmark, Loader2 } from 'lucide-react'
import type { VistaLinkPago } from '@/lib/evento-link-pago'

interface Resultado {
  actualizado: boolean
  mail_mask: string | null
}

export function AvisarPago({ token, vista }: { token: string; vista: VistaLinkPago }) {
  const [referencia, setReferencia] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!referencia.trim()) { setError('Ingresá la referencia de la transferencia'); return }
    setEnviando(true)
    setError(null)
    try {
      const res = await fetch('/api/eventos/pago-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, referencia: referencia.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) { setResultado({ actualizado: !!data.actualizado, mail_mask: data.mail_mask ?? null }); return }
      if (data.redirigir) { window.location.href = data.redirigir; return }
      setError(data.error || 'No se pudo registrar tu pago. Reintentá en unos segundos.')
    } catch {
      setError('No se pudo conectar. Revisá tu conexión y reintentá.')
    } finally {
      setEnviando(false)
    }
  }

  const datos = (
    <div className="card p-6 sm:p-8 rise space-y-5">
      <dl className="font-mono text-sm space-y-2">
        {vista.total_texto && (
          <div className="flex justify-between gap-4">
            <dt className="text-ink-3">Total de tu inscripción</dt>
            <dd className="font-semibold text-right">{vista.total_texto}</dd>
          </div>
        )}
        {vista.a_pagar_texto && (
          <div className="flex justify-between gap-4">
            <dt className="text-ink-3">A pagar ahora</dt>
            <dd className="font-semibold text-right">{vista.a_pagar_texto}</dd>
          </div>
        )}
      </dl>
      {vista.datos_deposito && (
        <div>
          <p className="label-mono mb-1">Cuenta para depositar</p>
          <p className="whitespace-pre-line text-[15px] leading-relaxed">{vista.datos_deposito}</p>
        </div>
      )}
      {vista.referencia && (
        <div className="border-2 border-amber-deep rounded-lg p-4 text-center">
          <p className="label-mono">Tu referencia</p>
          <p className="font-display text-4xl font-medium tracking-wide mt-1">{vista.referencia}</p>
          <p className="text-[13px] text-ink-2 mt-2">Escribila en el concepto o la referencia del depósito: así identificamos tu pago.</p>
        </div>
      )}
    </div>
  )

  if (vista.motivo) {
    return (
      <div className="voto-aviso voto-aviso--alto mb-6" role="status">
        <p className="text-ink-2 text-[17px] leading-relaxed">{vista.motivo}</p>
      </div>
    )
  }

  if (resultado) {
    return (
      <div className="card p-8 rise">
        <div className="flex items-center gap-3 mb-4">
          <CheckCircle2 className="text-status-ok" size={28} />
          <h2 className="font-display text-3xl font-medium">Pago avisado</h2>
        </div>
        <p className="text-ink-2">
          {resultado.actualizado ? 'Actualizamos la referencia de tu pago.' : 'Registramos tu aviso de pago.'} La organización lo
          va a verificar contra el movimiento bancario.
        </p>
        {resultado.mail_mask && (
          <p className="text-[12px] text-ink-3 mt-4">
            Te enviamos el comprobante a <strong>{resultado.mail_mask}</strong>. Puede tardar unos minutos; revisá también el
            correo no deseado.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {datos}
      <form onSubmit={enviar} className="card p-6 sm:p-8 space-y-5">
        <div>
          <p className="font-medium">Ya deposité — avisar mi pago</p>
          {vista.declarada && (
            <p className="text-sm text-ink-2 mt-1">
              Ya nos avisaste un pago (ref. {vista.declarada}) que todavía no verificamos. Si la referencia estaba mal, escribí la
              correcta y la reemplazamos.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pago-referencia" className="label-mono block mb-1">Referencia de la transferencia o del depósito *</label>
          <input
            id="pago-referencia"
            className="field"
            placeholder="N° de comprobante de la operación"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            maxLength={80}
            disabled={enviando}
          />
        </div>
        {error && <p className="text-sm text-status-no" role="alert">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={enviando}>
          {enviando ? <Loader2 className="animate-spin" size={16} /> : <Landmark size={16} />}
          {enviando ? 'Registrando…' : vista.declarada ? 'Reemplazar mi aviso' : 'Avisar mi pago'}
        </button>
      </form>
    </div>
  )
}

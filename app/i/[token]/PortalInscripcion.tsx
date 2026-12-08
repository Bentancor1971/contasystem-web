'use client'

/**
 * El link personal de la inscripción, del lado del navegador: segundo factor →
 * estado de cuenta, con "Registrar un pago" y "Sumar un concepto".
 *
 * El factor validado se guarda en memoria (nunca en el storage del navegador)
 * y viaja con cada envío: el server lo revalida siempre.
 */
import { useRef, useState } from 'react'
import { Loader2, Lock, Upload, LogOut } from 'lucide-react'
import { etiquetaCuotas, generarCronograma, hoyUruguay, opcionesDeCuotas } from '@/lib/eventos-conceptos'
import {
  FORMA_PAGO, MAX_COMPROBANTE_BYTES, MEDIOS_PAGO, MIMES_COMPROBANTE, mensajeErrorPortal,
  type CuentaValidada, type ErrorPortal,
} from '@/lib/portal-inscripcion-types'
import { VisualConcepto } from '@/app/e/[slug]/TiendaConceptos'

type Aviso = { titulo: string; detalle: string; tono: 'ok' | 'medio' | 'alto' }

const ESTADO_CUOTA: Record<string, { texto: string; cls: string }> = {
  paga: { texto: 'Paga', cls: 'text-status-ok' },
  parcial: { texto: 'Parcial', cls: 'text-amber-deep' },
  pendiente: { texto: 'Pendiente', cls: 'text-ink-3' },
  vencida: { texto: 'Vencida', cls: 'text-status-no' },
}
const ESTADO_DECL: Record<string, string> = {
  pendiente: 'En revisión', importado: 'En revisión', validado: 'Registrado', rechazado: 'Rechazado',
  aplicado: 'Sumado',
}
const fecha = (f: string | null | undefined) => (f ? f.slice(0, 10).split('-').reverse().join('/') : 'sin vencimiento')

async function pedir<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; err: ErrorPortal }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' })
    if (res.status === 429) return { ok: false, err: { error: 'tope' } }
    const data = await res.json()
    if (data && typeof data === 'object' && 'error' in data) return { ok: false, err: data as ErrorPortal }
    return { ok: true, data: data as T }
  } catch {
    return { ok: false, err: { error: 'sin_respuesta' } }
  }
}

export function PortalInscripcion({ token, modoFactor, verificacionDigitos }: {
  token: string; modoFactor: 'cedula' | 'codigo'; verificacionDigitos: number
}) {
  const base = `/api/inscripcion/${token}`
  const [entrada, setEntrada] = useState('')
  const [factor, setFactor] = useState<string | null>(null)
  const [datos, setDatos] = useState<CuentaValidada | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const enVuelo = useRef(false)

  // Pago
  const [marcadas, setMarcadas] = useState<string[]>([])
  const [formaSel, setFormaSel] = useState<Record<string, number>>({})
  const [importe, setImporte] = useState('')
  const [fechaPago, setFechaPago] = useState(hoyUruguay())
  const [medio, setMedio] = useState<string>('transferencia')
  const [referencia, setReferencia] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  // Agregar
  const [agregarId, setAgregarId] = useState('')
  const [agregarCant, setAgregarCant] = useState(1)
  const [agregarOpcion, setAgregarOpcion] = useState('')
  const [agregarCuotas, setAgregarCuotas] = useState(0)

  const esCodigo = modoFactor === 'codigo'
  const factorLimpio = esCodigo ? entrada.trim().toUpperCase().replace(/\s+/g, '') : entrada.replace(/\D/g, '')
  const factorIncompleto = esCodigo ? factorLimpio.length < 4 : factorLimpio.length !== verificacionDigitos

  const mostrarError = (e: ErrorPortal) => {
    if (e.error === 'tope') { setAviso({ titulo: 'Demasiados intentos', detalle: 'Esperá un momento y volvé a probar.', tono: 'alto' }); return }
    if (e.error === 'sin_respuesta') { setAviso({ titulo: 'Sin conexión', detalle: 'Revisá tu conexión y volvé a probar.', tono: 'medio' }); return }
    const m = mensajeErrorPortal(e)
    setAviso({ titulo: m.titulo, detalle: m.detalle, tono: m.terminal ? 'alto' : 'medio' })
  }

  async function cargar(f: string): Promise<boolean> {
    const r = await pedir<CuentaValidada>(`${base}/validar`, { factor: f })
    if (!r.ok) { mostrarError(r.err); return false }
    setDatos(r.data)
    setFactor(f)
    return true
  }

  /** Sale de la cuenta: borra lo cargado y vuelve a pedir el factor. No hay
   *  sesión guardada (el factor vive sólo en esta pestaña), así que alcanza
   *  con olvidarlo acá. */
  function salir() {
    if (enVuelo.current) return
    setFactor(null); setDatos(null); setEntrada('')
    setMarcadas([]); setFormaSel({}); setImporte(''); setFechaPago(hoyUruguay())
    setMedio('transferencia'); setReferencia(''); setArchivo(null)
    setAgregarId(''); setAgregarCant(1); setAgregarOpcion(''); setAgregarCuotas(0)
    setAviso({ titulo: 'Saliste de tu inscripción', detalle: 'Para volver a entrar, escribí de nuevo los dígitos o abrí el link del mail.', tono: 'ok' })
    window.scrollTo({ top: 0 })
  }

  async function onValidar(e: React.FormEvent) {
    e.preventDefault()
    if (enVuelo.current || factorIncompleto) return
    enVuelo.current = true; setOcupado(true); setAviso(null)
    const ok = await cargar(factorLimpio)
    enVuelo.current = false; setOcupado(false)
    if (ok) setEntrada('')
    else setEntrada('')
  }

  if (!datos || !factor) {
    return (
      <div className="rise">
        {aviso && <AvisoCaja a={aviso} />}
        <form onSubmit={onValidar} className="card p-6 sm:p-7">
          <div className="flex items-center gap-2 mb-4">
            <Lock size={16} className="text-amber-deep" aria-hidden />
            <span className="label-mono">Verificá que sos vos</span>
          </div>
          <label htmlFor="factor" className="block text-[17px] leading-relaxed mb-5">
            {esCodigo
              ? <>Escribí el <span className="hl hl-thin">código de ingreso</span> que figura en el mail donde te llegó este link.</>
              : <>Escribí los <span className="hl hl-thin">últimos {verificacionDigitos} dígitos</span> de tu cédula, contando el dígito verificador.</>}
          </label>
          <input id="factor" className={`field text-center font-mono ${esCodigo ? 'tracking-[0.2em]' : 'tracking-[0.3em]'}`}
            value={entrada} autoComplete="off" autoFocus spellCheck={false}
            inputMode={esCodigo ? undefined : 'numeric'} maxLength={esCodigo ? 40 : verificacionDigitos}
            onChange={(e) => setEntrada(esCodigo ? e.target.value : e.target.value.replace(/\D/g, ''))} />
          <button type="submit" className="btn-primary w-full mt-7" disabled={ocupado || factorIncompleto}>
            {ocupado ? <Loader2 className="animate-spin" size={18} /> : null}
            Continuar
          </button>
        </form>
      </div>
    )
  }

  const { cuenta, declaraciones, agregados, ofrecibles } = datos
  const M = cuenta.moneda.codigo
  const nf = new Intl.NumberFormat('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const fmt = (n: number) => `${cuenta.moneda.simbolo || M} ${nf.format(n)}`
  const impagas = cuenta.items.flatMap((it) => it.cuotas.filter((q) => q.estado !== 'paga').map((q) => ({ ...q, concepto: it.nombre })))
  // Cuotas sobre el total: la persona eligió "N cuotas" para todo, así que las
  // ve (y las marca) sumadas por vencimiento; por dentro siguen por concepto.
  const total = cuenta.cuotas_total === true
  const porVencimiento = <T extends { vencimiento: string | null }>(qs: T[]) => {
    const m = new Map<string, T[]>()
    for (const q of qs) m.set(q.vencimiento || '9999-12-31', [...(m.get(q.vencimiento || '9999-12-31') ?? []), q])
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g)
  }
  const todasLasCuotas = cuenta.items.flatMap((it) => it.cuotas)
  const cuotasSumadas = porVencimiento(todasLasCuotas).map((g) => {
    const importe = Math.round(g.reduce((s, q) => s + q.importe, 0) * 100) / 100
    const pendiente = Math.round(g.reduce((s, q) => s + q.pendiente, 0) * 100) / 100
    const estado = pendiente <= 0.001 ? 'paga' : g.some((q) => q.estado === 'vencida') ? 'vencida' : pendiente < importe ? 'parcial' : 'pendiente'
    return { vencimiento: g[0].vencimiento, importe, pendiente, estado, ids: g.filter((q) => q.estado !== 'paga').map((q) => q.id) }
  })
  const contadoPendiente = Math.max(0, cuenta.saldo - impagas.reduce((s, q) => s + q.pendiente, 0))
  const recalcular = (ids: string[]) => {
    const imp = contadoPendiente + impagas.filter((q) => ids.includes(q.id)).reduce((s, q) => s + q.pendiente, 0)
    setImporte(imp > 0 ? (Math.round(imp * 100) / 100).toFixed(2) : '')
  }

  async function enviarPago(e: React.FormEvent) {
    e.preventDefault()
    if (enVuelo.current || !factor) return
    const imp = Math.round((Number(importe) || 0) * 100) / 100
    if (!(imp > 0)) { setAviso({ titulo: 'Revisá el importe', detalle: 'Tiene que ser mayor que cero.', tono: 'medio' }); return }
    if (archivo && (archivo.size > MAX_COMPROBANTE_BYTES || !(MIMES_COMPROBANTE as readonly string[]).includes(archivo.type))) {
      setAviso({ titulo: 'El comprobante no sirve', detalle: 'Tiene que ser una imagen (PNG, JPG, WEBP) o un PDF de hasta 5 MB.', tono: 'medio' }); return
    }
    enVuelo.current = true; setOcupado(true); setAviso(null)
    try {
      let path: string | null = null
      if (archivo) {
        const s = await pedir<{ ok: true; upload_url: string; path: string }>(`${base}/subir`, { factor, mime: archivo.type })
        if (!s.ok) { mostrarError(s.err); return }
        const put = await fetch(s.data.upload_url, { method: 'PUT', headers: { 'Content-Type': archivo.type }, body: archivo })
        if (!put.ok) { setAviso({ titulo: 'No se pudo subir el comprobante', detalle: 'Revisá tu conexión y volvé a probar.', tono: 'medio' }); return }
        path = s.data.path
      }
      const r = await pedir<{ ok: true }>(`${base}/declarar`, {
        factor, importe: imp, fecha: fechaPago, medio, referencia, cuotas: marcadas,
        comprobante_path: path, comprobante_mime: archivo?.type ?? null,
      })
      if (!r.ok) { mostrarError(r.err); return }
      setMarcadas([]); setImporte(''); setReferencia(''); setArchivo(null)
      await cargar(factor)
      setAviso({ titulo: 'Pago registrado', detalle: 'La organización lo va a revisar. Cuando lo confirme, lo vas a ver en tus pagos.', tono: 'ok' })
    } finally {
      enVuelo.current = false; setOcupado(false)
    }
  }

  const ofrecible = ofrecibles.find((o) => o.concepto.id === agregarId)

  // Etapa T8-b: pedir cambiar la forma de pago (lo confirma la organización).
  const formasPago = cuenta.forma_pago ?? []
  const pedidoFormaPendiente = agregados.some((a) => a.estado === 'pendiente' && a.concepto_id.startsWith(FORMA_PAGO))
  async function pedirFormaPago(fila: { concepto_id: string | null; actual: number }) {
    const clave = fila.concepto_id ?? ''
    const n = formaSel[clave] ?? fila.actual
    if (enVuelo.current || !factor || n === fila.actual) return
    enVuelo.current = true; setOcupado(true); setAviso(null)
    try {
      const r = await pedir<{ ok: true }>(`${base}/forma-pago`, { factor, concepto_id: fila.concepto_id, cuotas: n })
      if (!r.ok) { mostrarError(r.err); return }
      await cargar(factor)
      setAviso({ titulo: 'Pedido enviado', detalle: 'La organización lo confirma y vas a ver tus cuotas nuevas acá.', tono: 'ok' })
    } finally {
      enVuelo.current = false; setOcupado(false)
    }
  }

  async function enviarAgregado(e: React.FormEvent) {
    e.preventDefault()
    if (enVuelo.current || !factor || !ofrecible) return
    enVuelo.current = true; setOcupado(true); setAviso(null)
    try {
      const r = await pedir<{ ok: true }>(`${base}/agregar`, {
        factor, concepto_id: agregarId, cantidad: agregarCant, opcion: agregarOpcion, cuotas: agregarCuotas,
      })
      if (!r.ok) { mostrarError(r.err); return }
      setAgregarId(''); setAgregarCant(1); setAgregarOpcion(''); setAgregarCuotas(0)
      await cargar(factor)
      setAviso({ titulo: 'Pedido enviado', detalle: 'Se suma a tu inscripción cuando la organización lo confirme.', tono: 'ok' })
    } finally {
      enVuelo.current = false; setOcupado(false)
    }
  }

  const botonSalir = (
    <button type="button" onClick={salir} disabled={ocupado}
      className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink underline-offset-4 hover:underline disabled:opacity-50">
      <LogOut size={15} aria-hidden /> Salir
    </button>
  )

  return (
    <div className="space-y-6 rise">
      <div className="flex justify-end -mt-2">{botonSalir}</div>
      {aviso && <AvisoCaja a={aviso} />}

      {/* Resumen */}
      <section className="card p-6">
        <dl className="grid grid-cols-3 gap-4 text-center">
          <div><dt className="label-mono">Total</dt><dd className="font-mono text-lg mt-1">{cuenta.total_a_definir ? 'A definir' : fmt(cuenta.total)}</dd></div>
          <div><dt className="label-mono">Pagado</dt><dd className="font-mono text-lg mt-1">{fmt(cuenta.pagado)}</dd></div>
          <div><dt className="label-mono">Falta</dt><dd className="font-mono text-lg mt-1 font-semibold">{cuenta.total_a_definir ? '—' : fmt(cuenta.saldo)}</dd></div>
        </dl>
      </section>

      {/* Lo que tomó, con sus cuotas */}
      <section className="card p-6 space-y-4">
        <p className="label-mono">Tu inscripción</p>
        {cuenta.items.map((it) => (
          <div key={it.id} className="space-y-1">
            <div className="flex justify-between gap-3">
              <span className="font-medium">{it.nombre}{it.cantidad > 1 ? ` × ${it.cantidad}` : ''}{it.opcion ? ` · ${it.opcion}` : ''}</span>
              <span className="font-mono">{it.importe > 0 ? fmt(it.importe) : 'Sin costo'}</span>
            </div>
            {!total && it.cuotas.length > 0 && (
              <ul className="pl-2 text-sm font-mono text-ink-2 space-y-0.5">
                {it.cuotas.map((q) => (
                  <li key={q.id} className="flex justify-between">
                    <span>Cuota {q.numero} · {fecha(q.vencimiento)}</span>
                    <span>{fmt(q.importe)} <span className={`ml-2 ${ESTADO_CUOTA[q.estado]?.cls ?? ''}`}>{ESTADO_CUOTA[q.estado]?.texto ?? q.estado}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {total && cuotasSumadas.length > 0 && (
          <div className="border-t border-line pt-3 space-y-1">
            <p className="label-mono">Tus cuotas</p>
            <ul className="text-sm font-mono text-ink-2 space-y-0.5">
              {cuotasSumadas.map((g, i) => (
                <li key={g.vencimiento ?? `sv-${i}`} className="flex justify-between">
                  <span>Cuota {i + 1} · {fecha(g.vencimiento)}</span>
                  <span>{fmt(g.importe)} <span className={`ml-2 ${ESTADO_CUOTA[g.estado]?.cls ?? ''}`}>{ESTADO_CUOTA[g.estado]?.texto ?? g.estado}</span></span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Pagos y lo enviado */}
      {(cuenta.pagos.length > 0 || declaraciones.length > 0 || agregados.length > 0) && (
        <section className="card p-6 space-y-3">
          <p className="label-mono">Pagos y pedidos</p>
          {cuenta.pagos.map((p, i) => (
            <div key={`p${i}`} className="flex justify-between text-sm"><span>{fecha(p.fecha)} · {p.medio ?? 'Pago'}</span><span className="font-mono">{fmt(p.importe)} <span className="ml-2 text-status-ok">Registrado</span></span></div>
          ))}
          {declaraciones.filter((d) => d.estado !== 'validado').map((d) => (
            <div key={d.id} className="text-sm">
              <div className="flex justify-between"><span>{fecha(d.fecha)} · {MEDIOS_PAGO.find((m) => m.valor === d.medio)?.etiqueta ?? d.medio}{d.referencia ? ` · ${d.referencia}` : ''}</span>
                <span className="font-mono">{fmt(d.importe)} <span className={`ml-2 ${d.estado === 'rechazado' ? 'text-status-no' : 'text-amber-deep'}`}>{ESTADO_DECL[d.estado]}</span></span></div>
              {d.estado === 'rechazado' && d.motivo_rechazo && <p className="text-status-no text-[13px] mt-0.5">Motivo: {d.motivo_rechazo}</p>}
            </div>
          ))}
          {agregados.map((a) => (
            <div key={a.id} className="text-sm">
              <div className="flex justify-between"><span>{a.nombre}{a.cantidad > 1 ? ` × ${a.cantidad}` : ''}{a.cuotas ? ` · en ${a.cuotas} cuotas` : ''}</span>
                <span className="font-mono">{a.concepto_id.startsWith(FORMA_PAGO) ? '' : fmt(a.importe)} <span className={`ml-2 ${a.estado === 'rechazado' ? 'text-status-no' : a.estado === 'aplicado' ? 'text-status-ok' : 'text-amber-deep'}`}>{a.estado === 'pendiente' ? 'Por confirmar' : ESTADO_DECL[a.estado]}</span></span></div>
              {a.estado === 'rechazado' && a.motivo_rechazo && <p className="text-status-no text-[13px] mt-0.5">Motivo: {a.motivo_rechazo}</p>}
            </div>
          ))}
        </section>
      )}

      {/* Registrar un pago */}
      {cuenta.puede_declarar && (
        <form onSubmit={enviarPago} className="card p-6 space-y-4">
          <p className="label-mono">Registrar un pago</p>
          {cuenta.datos_deposito && (
            <div className="rounded-lg bg-paper-2 p-3 text-sm whitespace-pre-line">{cuenta.datos_deposito}</div>
          )}
          {/* Pago por depósito: la misma referencia en cada depósito. */}
          {cuenta.datos_deposito && cuenta.referencia && (
            <p className="text-sm text-ink-2">
              En el concepto del depósito escribí tu referencia{' '}
              <strong className="font-mono text-amber-deep">{cuenta.referencia}</strong>: así identificamos tu pago.
            </p>
          )}
          {impagas.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm text-ink-2">¿Qué cuotas pagás? (si no marcás ninguna, se aplica a lo que vence primero)</p>
              {total && cuotasSumadas.map((g, i) => g.ids.length === 0 ? null : (
                <label key={g.vencimiento ?? `sv-${i}`} className="flex items-center gap-3 text-sm cursor-pointer">
                  <input type="checkbox" className="accent-amber-deep w-4 h-4" checked={g.ids.every((id) => marcadas.includes(id))}
                    onChange={(e) => {
                      const n = e.target.checked ? [...new Set([...marcadas, ...g.ids])] : marcadas.filter((x) => !g.ids.includes(x))
                      setMarcadas(n); recalcular(n)
                    }} />
                  <span className="flex-1">Cuota {i + 1} · {fecha(g.vencimiento)}{g.estado === 'vencida' ? ' · vencida' : ''}</span>
                  <span className="font-mono">{fmt(g.pendiente)}</span>
                </label>
              ))}
              {!total && impagas.map((q) => (
                <label key={q.id} className="flex items-center gap-3 text-sm cursor-pointer">
                  <input type="checkbox" className="accent-amber-deep w-4 h-4" checked={marcadas.includes(q.id)}
                    onChange={(e) => { const n = e.target.checked ? [...marcadas, q.id] : marcadas.filter((x) => x !== q.id); setMarcadas(n); recalcular(n) }} />
                  <span className="flex-1">{q.concepto} · cuota {q.numero} · {fecha(q.vencimiento)}{q.estado === 'vencida' ? ' · vencida' : ''}</span>
                  <span className="font-mono">{fmt(q.pendiente)}</span>
                </label>
              ))}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label-mono block mb-1" htmlFor="imp">Importe ({cuenta.moneda.simbolo})</label>
              <input id="imp" className="field" type="number" min="0" step="0.01" value={importe} onChange={(e) => setImporte(e.target.value)} /></div>
            <div><label className="label-mono block mb-1" htmlFor="fec">Fecha del pago</label>
              <input id="fec" className="field" type="date" value={fechaPago} max={hoyUruguay()} onChange={(e) => setFechaPago(e.target.value)} /></div>
            <div><label className="label-mono block mb-1" htmlFor="med">Medio</label>
              <select id="med" className="field" value={medio} onChange={(e) => setMedio(e.target.value)}>
                {MEDIOS_PAGO.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
              </select></div>
            <div><label className="label-mono block mb-1" htmlFor="ref">Referencia</label>
              <input id="ref" className="field" value={referencia} maxLength={80} placeholder="N° de transferencia o de comprobante" onChange={(e) => setReferencia(e.target.value)} /></div>
          </div>
          <label className="flex items-center gap-3 text-sm cursor-pointer">
            <Upload size={16} className="text-amber-deep" aria-hidden />
            <span className="flex-1">{archivo ? archivo.name : 'Adjuntar el comprobante (imagen o PDF, hasta 5 MB)'}</span>
            <input type="file" className="sr-only" accept={MIMES_COMPROBANTE.join(',')} onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
          </label>
          <button type="submit" className="btn-primary w-full" disabled={ocupado || !(Number(importe) > 0)}>
            {ocupado ? <Loader2 className="animate-spin" size={18} /> : null}
            Enviar el pago
          </button>
        </form>
      )}

      {/* Cambiar la forma de pago (T8-b): queda como pedido para la organización. */}
      {formasPago.length > 0 && (
        <section className="card p-6 space-y-3">
          <p className="label-mono">Forma de pago</p>
          {pedidoFormaPendiente ? (
            <p className="text-sm text-ink-2">Ya pediste un cambio de forma de pago: la organización lo está revisando.</p>
          ) : formasPago.map((f) => {
            const clave = f.concepto_id ?? ''
            const n = formaSel[clave] ?? f.actual
            return (
              <div key={clave || 'total'} className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[10rem]">
                  <label className="label-mono block mb-1" htmlFor={`fp-${clave}`}>{f.nombre}</label>
                  <select id={`fp-${clave}`} className="field" value={n} onChange={(e) => setFormaSel({ ...formaSel, [clave]: Number(e.target.value) })}>
                    <option value={0}>Contado{f.actual === 0 ? ' (actual)' : ''}</option>
                    {opcionesDeCuotas(Math.max(f.cuotas_max, f.actual), true, f.actual).map((k) => (
                      <option key={k} value={k} disabled={k > f.cuotas_max || (k === 1 && f.actual !== 1)}>{k === 1 ? '1 cuota' : `${k} cuotas`}{f.actual === k ? ' (actual)' : ''}</option>
                    ))}
                  </select>
                </div>
                <button type="button" className="btn-secondary" disabled={ocupado || n === f.actual} onClick={() => void pedirFormaPago(f)}>
                  Pedir el cambio
                </button>
              </div>
            )
          })}
          <p className="text-[12px] text-ink-3">En cuotas vale el precio en cuotas; a contado, el de contado. Las cuotas se arman con los vencimientos que quedan.</p>
        </section>
      )}

      {/* Sumar un concepto */}
      {cuenta.puede_agregar && ofrecibles.length > 0 && (
        <form onSubmit={enviarAgregado} className="card p-6 space-y-4">
          <p className="label-mono">Sumar a tu inscripción</p>
          <div className="space-y-2">
            {ofrecibles.map((o) => (
              <label key={o.concepto.id} className={`flex items-center gap-3 rounded-lg border p-3 ${agregarId === o.concepto.id ? 'border-ink' : 'border-line'} ${o.concepto.completo ? 'opacity-60' : 'cursor-pointer'}`}>
                <input type="radio" name="agregar" className="accent-amber-deep" disabled={o.concepto.completo} checked={agregarId === o.concepto.id}
                  onChange={() => { setAgregarId(o.concepto.id); setAgregarOpcion(o.concepto.opciones[0] ?? ''); setAgregarCuotas(o.concepto.permite_contado ? 0 : (o.concepto.plan?.cuotas_max ?? 0)) }} />
                <VisualConcepto c={o.concepto} />
                <span className="flex-1">
                  <span className="font-medium">{o.concepto.nombre}</span>
                  {o.concepto.descripcion && <span className="block text-sm text-ink-2">{o.concepto.descripcion}</span>}
                </span>
                <span className="font-mono text-sm">{o.concepto.completo ? 'Sin lugares' : o.contado ? `${fmt(o.contado)}${o.concepto.admite_cantidad ? ' c/u' : ''}` : 'Sin costo'}</span>
              </label>
            ))}
          </div>
          {ofrecible && (
            <div className="grid gap-3 sm:grid-cols-3">
              {ofrecible.concepto.admite_cantidad && (
                <div><label className="label-mono block mb-1" htmlFor="cant">Cantidad</label>
                  <input id="cant" className="field" type="number" min={1} max={ofrecible.concepto.cantidad_max ?? undefined} value={agregarCant}
                    onChange={(e) => setAgregarCant(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></div>
              )}
              {ofrecible.concepto.opciones.length > 0 && (
                <div><label className="label-mono block mb-1" htmlFor="op">Opción</label>
                  <select id="op" className="field" value={agregarOpcion} onChange={(e) => setAgregarOpcion(e.target.value)}>
                    {ofrecible.concepto.opciones.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select></div>
              )}
              {!total && ofrecible.concepto.permite_financiado && ofrecible.concepto.plan && (
                <div><label className="label-mono block mb-1" htmlFor="cuo">Forma de pago</label>
                  <select id="cuo" className="field" value={agregarCuotas} onChange={(e) => setAgregarCuotas(Number(e.target.value))}>
                    {ofrecible.concepto.permite_contado && <option value={0}>Contado{ofrecible.contado ? ` · ${fmt(ofrecible.contado * agregarCant)}` : ''}</option>}
                    {opcionesDeCuotas(ofrecible.concepto.plan.cuotas_max, ofrecible.concepto.permite_contado, null, { plan: ofrecible.concepto.plan, fechaBase: hoyUruguay() }).map((k) => (
                      <option key={k} value={k}>
                        {etiquetaCuotas(generarCronograma(ofrecible.concepto.plan!, k, (ofrecible.en_cuotas ?? ofrecible.contado ?? 0) * agregarCant, hoyUruguay()).map((q) => q.importe), fmt)}
                      </option>
                    ))}
                  </select></div>
              )}
            </div>
          )}
          {ofrecible && total && ofrecible.concepto.plan_total && todasLasCuotas.length > 0 && (
            <p className="text-sm text-ink-2">Se suma a tus cuotas: se reparte en las que todavía no vencieron{ofrecible.en_cuotas && ofrecible.contado && ofrecible.en_cuotas > ofrecible.contado ? `, con el recargo (${fmt((ofrecible.en_cuotas ?? 0) * agregarCant)})` : ''}.</p>
          )}
          {ofrecible && !total && agregarCuotas > 0 && ofrecible.concepto.plan && (
            <ul className="text-sm font-mono text-ink-2">
              {generarCronograma(ofrecible.concepto.plan, agregarCuotas, (ofrecible.en_cuotas ?? ofrecible.contado ?? 0) * agregarCant, hoyUruguay())
                .map((q) => <li key={q.numero} className="flex justify-between max-w-sm"><span>Cuota {q.numero} · {fecha(q.vencimiento)}</span><span>{fmt(q.importe)}</span></li>)}
            </ul>
          )}
          <button type="submit" className="btn-secondary w-full" disabled={ocupado || !ofrecible || ofrecible.concepto.completo}>
            {ocupado ? <Loader2 className="animate-spin" size={18} /> : null}
            Pedir que lo sumen
          </button>
        </form>
      )}

      <div className="flex justify-center pt-2">{botonSalir}</div>
    </div>
  )
}

function AvisoCaja({ a }: { a: Aviso }) {
  return (
    <div className={`voto-aviso voto-aviso--${a.tono} mb-2`} role="status">
      <h2 className="font-display text-xl font-medium leading-tight mb-1">{a.titulo}</h2>
      <p className="text-ink-2 leading-relaxed">{a.detalle}</p>
    </div>
  )
}

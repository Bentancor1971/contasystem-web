/**
 * Conceptos de un evento y planes de cuotas, del lado de la web
 * (docs/eventos-conceptos-cuotas-propuesta.md, fase 3, en el repo del desktop;
 * docs/supabase/83_eventos_conceptos_web.sql).
 *
 * El desktop publica en `eventos_remoto.conceptos` lo que el evento vende
 * además de la inscripción (los "agregados": cena, kit…) y el plan de cuotas de
 * cada concepto, también del Costo General, la locomoción y la alimentación.
 *
 * Este archivo no toca la base: normaliza lo publicado, resuelve precios y
 * calcula el cronograma con la MISMA regla que el desktop
 * (src/lib/modules/eventos-cuotas.ts, `generarCronograma`). Si cambia allá,
 * cambia acá.
 */

export type ClaveConcepto = 'costo_general' | 'transporte' | 'alimentacion'
export type Periodicidad = 'mensual' | 'semanal' | 'fechas' | 'sin_vencimiento'

export interface PlanCuotas {
  cuotas_max: number
  periodicidad: Periodicidad
  fecha_primera: string | null
  fechas: string[] | null
  proporciones: number[] | null
}

export interface PrecioConcepto {
  /** null = todas las categorías; la fila de una categoría concreta le gana. */
  categoria_id: string | null
  tipo_participante: 'socio' | 'no_socio'
  moneda_codigo: string
  contado: number
  /** Precio en cuotas; null = el mismo que el contado. */
  financiado: number | null
}

/** Un concepto tal como lo publica el desktop. */
export interface ConceptoEvento {
  id: string
  clave: ClaveConcepto | null
  nombre: string
  descripcion: string | null
  orden: number
  activo: boolean
  con_costo: boolean
  visual_tipo: 'imagen' | 'icono' | 'sticker' | null
  icono: string | null
  etiqueta: string | null
  imagen_url: string | null
  cupo: number | null
  /**
   * Marcado completo a mano en el escritorio: se cierra en la web aunque
   * queden lugares (el escritorio lo sigue ofreciendo).
   */
  completo_manual: boolean
  /**
   * Cuotas sobre el total (docs/eventos-cuotas-total-propuesta.md, en el
   * desktop): el concepto entra al plan único del evento. Su `plan` y su precio
   * en cuotas ya vienen resueltos; la persona elige UNA vez para todo.
   */
  plan_total: boolean
  /** En modo total, va siempre al contado (T1). */
  solo_contado: boolean
  /** Cuota mínima del plan del total (T6); null = sin mínimo. */
  cuota_minima: number | null
  usados_desktop: number
  admite_cantidad: boolean
  cantidad_max: number | null
  opciones: string[]
  permite_contado: boolean
  permite_financiado: boolean
  plan: PlanCuotas | null
  precios: PrecioConcepto[]
}

/** Lo que ve el formulario: el concepto sin lo que no le hace falta, con el cupo ya resuelto. */
export interface ConceptoPublico extends Omit<ConceptoEvento, 'usados_desktop' | 'cupo'> {
  /** Sin lugares (cupo lleno, contando web y desktop). */
  completo: boolean
  /**
   * Quedan pocos (90 % o más). Como el semáforo del evento, nunca se expone el
   * conteo exacto (ver `nivelOcupacion` en lib/eventos.ts).
   */
  ultimos: boolean
  /**
   * Banda de ocupación para la barra de cupo (misma regla que el evento y el
   * transporte: < 70 % baja, < 90 % media, si no alta). null = sin cupo.
   */
  ocupacion_nivel: 'baja' | 'media' | 'alta' | null
}

/** Cuánto de cada concepto agregado ya se tomó en la web: personas y unidades. */
export type UsoConceptos = Map<string, { personas: number; unidades: number }>

/** Proyección pública: sin el cupo ni lo usado, con "completo" y "últimos" ya resueltos. */
export function conceptosPublicos(conceptos: ConceptoEvento[], uso: UsoConceptos): ConceptoPublico[] {
  return conceptos.filter(c => c.activo).map(c => {
    const u = uso.get(c.id)
    const usados = c.usados_desktop + (c.admite_cantidad ? (u?.unidades ?? 0) : (u?.personas ?? 0))
    const completo = c.completo_manual || (c.cupo != null && usados >= c.cupo)
    const ultimos = c.cupo != null && c.cupo > 0 && !completo && usados / c.cupo >= 0.9
    const pct = !completo && c.cupo != null && c.cupo > 0 ? usados / c.cupo : null
    const ocupacion_nivel = pct == null ? null : pct < 0.7 ? 'baja' as const : pct < 0.9 ? 'media' as const : 'alta' as const
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { usados_desktop, cupo, ...resto } = c
    return { ...resto, completo, ultimos, ocupacion_nivel }
  })
}

const num = (v: unknown): number | null => {
  const n = Number(v)
  return v == null || v === '' || !Number.isFinite(n) ? null : n
}

/** Lo publicado, saneado. Lista vacía si el evento no tiene (o el desktop es anterior a 83_). */
export function normalizarConceptos(raw: unknown): ConceptoEvento[] {
  if (!Array.isArray(raw)) return []
  const out: ConceptoEvento[] = []
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r.id !== 'string') continue
    const clave = r.clave === 'costo_general' || r.clave === 'transporte' || r.clave === 'alimentacion' ? r.clave : null
    const planRaw = r.plan as Record<string, unknown> | null
    const periodicidad = planRaw && ['mensual', 'semanal', 'fechas', 'sin_vencimiento'].includes(String(planRaw.periodicidad))
      ? (planRaw.periodicidad as Periodicidad) : 'mensual'
    const plan: PlanCuotas | null = planRaw && Number(planRaw.cuotas_max) >= 1 ? {
      cuotas_max: Math.floor(Number(planRaw.cuotas_max)),
      periodicidad,
      fecha_primera: typeof planRaw.fecha_primera === 'string' ? planRaw.fecha_primera.slice(0, 10) : null,
      fechas: Array.isArray(planRaw.fechas) ? (planRaw.fechas as unknown[]).map(f => String(f ?? '').slice(0, 10)) : null,
      proporciones: Array.isArray(planRaw.proporciones) ? (planRaw.proporciones as unknown[]).map(Number) : null,
    } : null
    out.push({
      id: r.id,
      clave,
      nombre: String(r.nombre ?? 'Concepto'),
      descripcion: typeof r.descripcion === 'string' && r.descripcion.trim() ? r.descripcion : null,
      orden: Number(r.orden) || 0,
      activo: r.activo !== false,
      con_costo: r.con_costo !== false,
      visual_tipo: r.visual_tipo === 'imagen' || r.visual_tipo === 'icono' || r.visual_tipo === 'sticker' ? r.visual_tipo : null,
      icono: typeof r.icono === 'string' ? r.icono : null,
      etiqueta: typeof r.etiqueta === 'string' && r.etiqueta.trim() ? r.etiqueta.trim() : null,
      imagen_url: typeof r.imagen_url === 'string' && /^https?:\/\//.test(r.imagen_url) ? r.imagen_url : null,
      cupo: num(r.cupo),
      completo_manual: r.completo === true,
      plan_total: r.plan_total === true,
      solo_contado: r.solo_contado === true,
      cuota_minima: num(r.cuota_minima),
      usados_desktop: Number(r.usados_desktop) || 0,
      admite_cantidad: r.admite_cantidad === true,
      cantidad_max: num(r.cantidad_max),
      opciones: Array.isArray(r.opciones) ? (r.opciones as unknown[]).map(o => String(o).trim()).filter(Boolean) : [],
      permite_contado: r.permite_contado !== false,
      permite_financiado: r.permite_financiado === true && !!plan,
      plan,
      precios: Array.isArray(r.precios) ? (r.precios as Record<string, unknown>[]).flatMap(p => {
        const tipo = p?.tipo_participante === 'no_socio' ? 'no_socio' : p?.tipo_participante === 'socio' ? 'socio' : null
        const contado = num(p?.contado)
        if (!tipo || contado == null || typeof p?.moneda_codigo !== 'string') return []
        return [{
          categoria_id: typeof p.categoria_id === 'string' && p.categoria_id ? p.categoria_id : null,
          tipo_participante: tipo, moneda_codigo: p.moneda_codigo, contado, financiado: num(p.financiado),
        } as PrecioConcepto]
      }) : [],
    })
  }
  return out.sort((a, b) => a.orden - b.orden)
}

/** La fila de precio que le toca: la de su categoría, o la de "todas". */
function filaPrecio(c: { precios: PrecioConcepto[] }, categoriaId: string | null, tipo: 'socio' | 'no_socio', moneda: string): PrecioConcepto | null {
  const deMoneda = c.precios.filter(p => p.tipo_participante === tipo && p.moneda_codigo === moneda)
  return deMoneda.find(p => p.categoria_id && p.categoria_id === categoriaId) ?? deMoneda.find(p => !p.categoria_id) ?? null
}

/**
 * Precio unitario de un concepto para esta persona. null = sin precio en esa
 * moneda (no se puede tomar). Sin costo: 0. En cuotas, el precio financiado si
 * lo tiene (P1).
 */
export function precioConcepto(c: { con_costo: boolean; precios: PrecioConcepto[] }, categoriaId: string | null,
  tipo: 'socio' | 'no_socio', moneda: string, enCuotas = false): number | null {
  if (!c.con_costo) return 0
  const f = filaPrecio(c, categoriaId, tipo, moneda)
  if (!f) return null
  return enCuotas && f.financiado != null ? f.financiado : f.contado
}

/**
 * El precio en cuotas de un importe que ya se calculó por otro lado (la
 * categoría, la locomoción y la alimentación siguen saliendo de sus tablas de
 * siempre): el financiado de su fila si existe, si no el mismo importe.
 */
export function enCuotasDe(c: { precios: PrecioConcepto[] } | undefined, categoriaId: string | null,
  tipo: 'socio' | 'no_socio', moneda: string, contado: number): number {
  if (!c) return contado
  const f = filaPrecio(c, categoriaId, tipo, moneda)
  return f && f.financiado != null ? f.financiado : contado
}

// ── Cronograma (misma regla que el desktop) ───────────────────────

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function sumarMeses(fecha: string, n: number): string {
  const [y, m, d] = fecha.slice(0, 10).split('-').map(Number)
  const total = (m - 1) + n
  const anio = y + Math.floor(total / 12)
  const mes = ((total % 12) + 12) % 12
  const ultimo = new Date(anio, mes + 1, 0).getDate()
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}

function sumarDias(fecha: string, n: number): string {
  const [y, m, d] = fecha.slice(0, 10).split('-').map(Number)
  const f = new Date(y, m - 1, d + n)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

function fechasDelPlan(plan: PlanCuotas): (string | null)[] {
  const n = Math.max(1, plan.cuotas_max)
  if (plan.periodicidad === 'sin_vencimiento') return Array(n).fill(null)
  if (plan.periodicidad === 'fechas') return Array.from({ length: n }, (_, i) => plan.fechas?.[i] || null)
  if (!plan.fecha_primera) return Array(n).fill(null)
  return Array.from({ length: n }, (_, i) =>
    plan.periodicidad === 'mensual' ? sumarMeses(plan.fecha_primera!, i) : sumarDias(plan.fecha_primera!, 7 * i))
}

export interface CuotaPropuesta { numero: number; importe: number; vencimiento: string | null }

/**
 * Reparte `total` según `pesos`: cada parte sin decimales (para abajo) y lo que
 * falta, a la primera (misma regla que el desktop, `repartirEntero`).
 */
function repartirEntero(total: number, pesos: number[]): number[] {
  const suma = pesos.reduce((s, x) => s + x, 0) || 1
  const partes = pesos.map(w => Math.max(0, Math.floor(total * w / suma + 1e-9)))
  partes[0] = r2(partes[0] + (total - partes.reduce((s, x) => s + x, 0)))
  return partes
}

/**
 * Las opciones de cuotas de un selector: de 1 a `max`, salvo la de 1 cuota
 * cuando se puede pagar al contado (sería el contado con recargo). La que ya
 * tiene la inscripción (`actual`) se mantiene aunque quede afuera.
 */
export function opcionesDeCuotas(max: number, permiteContado: boolean, actual?: number | null,
  vigentes?: { plan: PlanCuotas; fechaBase: string }): number[] {
  const desde = permiteContado ? 2 : 1
  let out = Array.from({ length: Math.max(0, Math.max(1, max) - desde + 1) }, (_, i) => desde + i)
  // Con fechas ya pasadas, "k cuotas" son menos pagos (08/12): no se ofrece
  // la que deja un solo pago donde hay contado (sería el contado con recargo).
  if (vigentes && permiteContado) out = out.filter(k => pagosDelPlan(vigentes.plan, k, vigentes.fechaBase) >= 2)
  if (actual && actual > 0 && !out.includes(actual)) out.push(actual)
  return out.sort((a, b) => a - b)
}

/**
 * Cuántos pagos quedan de verdad al elegir `k` cuotas a `fechaBase`: las
 * fechas del plan que ya pasaron no son un pago aparte (su parte se reparte
 * entre las que quedan). Al menos 1. Igual que el desktop.
 */
export function pagosDelPlan(plan: PlanCuotas, k: number, fechaBase: string): number {
  const base = fechaBase.slice(0, 10)
  return Math.max(1, fechasDelPlan(plan).slice(0, Math.max(1, k)).filter(f => !f || f >= base).length)
}

/** ¿Las fechas del plan ya no dan para cuotas? (menos de 2 pagos con el máximo). */
export const cuotasVencidas = (plan: PlanCuotas, fechaBase: string) =>
  pagosDelPlan(plan, plan.cuotas_max, fechaBase) < 2

/**
 * Cuánto es cada cuota, dicho en palabras (08/12: "2 cuotas · $ 6.600" se
 * leía como si cada cuota valiera eso). Iguales: "2 cuotas de $ 3.300"; sólo
 * la primera distinta (lleva el redondeo): "3 cuotas de $ 2.000 (la 1ª de
 * $ 2.001)"; distintas (proporciones del plan): "3 cuotas · total $ 6.001".
 * Igual que `etiquetaCuotas` del desktop.
 */
export function etiquetaCuotas(importes: number[], fmt: (n: number) => string, n: number = importes.length): string {
  const k = n === 1 ? '1 cuota' : `${n} cuotas`
  if (importes.length === 0) return k
  const total = r2(importes.reduce((s, x) => s + x, 0))
  if (importes.length === 1) return n === 1 ? `1 cuota de ${fmt(total)}` : `${k} · total ${fmt(total)}`
  const resto = importes.slice(1)
  const iguales = resto.every(x => Math.abs(x - resto[0]) < 0.005)
  if (!iguales || importes.length !== n) return `${k} · total ${fmt(total)}`
  if (Math.abs(importes[0] - resto[0]) < 0.005) return `${k} de ${fmt(resto[0])}`
  return `${k} de ${fmt(resto[0])} (la 1ª de ${fmt(importes[0])})`
}

/**
 * `total` en `n` cuotas: proporciones del plan (o partes iguales), lo que no se
 * toma va a la última elegida, cuotas sin decimales con el redondeo en la
 * primera, y las cuotas ya
 * vencidas a `fechaBase` se reparten entre las que no vencieron (08/12; antes, D2: a la primera).
 */
/** ¿El evento financia sobre el total? Lo dice cualquier concepto que entra al plan único. */
export const esModoTotal = (conceptos: { plan_total: boolean }[]) => conceptos.some(c => c.plan_total)

/**
 * Hasta cuántas cuotas se ofrecen sobre `total` (T6, misma regla que el
 * desktop, `cuotasPosibles`): la cuota más chica del cronograma no puede quedar
 * por debajo del mínimo. Al menos 1.
 */
export function cuotasPosibles(plan: PlanCuotas, total: number, minimo: number | null | undefined): number {
  const max = Math.max(1, plan.cuotas_max)
  if (!minimo || minimo <= 0 || total <= 0) return max
  for (let n = max; n > 1; n--) {
    const cs = generarCronograma(plan, n, total, '0000-00-00')
    if (cs.length && Math.min(...cs.map(c => c.importe)) >= minimo - 0.001) return n
  }
  return 1
}

/**
 * Las cuotas de varios conceptos sumadas por vencimiento (lo que ve la persona
 * en modo total). Las sin vencimiento no se juntan entre sí (serían una sola):
 * van por su número, después de las que tienen fecha.
 */
export function sumarPorVencimiento(cuotas: { numero?: number; vencimiento: string | null; importe: number }[]): { numero: number; vencimiento: string | null; importe: number }[] {
  const por = new Map<string, number>()
  for (const c of cuotas) {
    const k = c.vencimiento || `~${String(c.numero ?? 0).padStart(4, '0')}`
    por.set(k, r2((por.get(k) ?? 0) + c.importe))
  }
  return [...por.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([k, importe], i) => ({ numero: i + 1, vencimiento: k.startsWith('~') ? null : k, importe }))
}

export function generarCronograma(plan: PlanCuotas, n: number, total: number, fechaBase: string): CuotaPropuesta[] {
  total = r2(total)
  if (total <= 0) return []
  const max = Math.max(1, plan.cuotas_max)
  n = Math.min(max, Math.max(1, Math.floor(n) || 1))
  const p = plan.proporciones
  const todas = p && p.length === max && p.every(x => x > 0) ? p : Array(max).fill(100 / max)
  const props = todas.slice(0, n)
  props[n - 1] += todas.slice(n).reduce((s, x) => s + x, 0)
  const fechas = fechasDelPlan(plan).slice(0, n)
  const importes = repartirEntero(total, props)
  let cuotas: CuotaPropuesta[] = importes.map((importe, i) => ({ numero: i + 1, importe, vencimiento: fechas[i] }))
  const base = fechaBase.slice(0, 10)
  const vencida = (c: CuotaPropuesta) => !!c.vencimiento && c.vencimiento < base
  if (cuotas.some(vencida)) {
    // Lo vencido se reparte entre las que no vencieron, con las proporciones
    // del plan (08/12; antes iba a la primera). Igual que el desktop.
    const idx = cuotas.map((c, i) => (vencida(c) ? -1 : i)).filter(i => i >= 0)
    if (idx.length === 0) cuotas = [{ numero: 1, importe: total, vencimiento: base }]
    else {
      const imps = repartirEntero(total, idx.map(i => props[i]))
      cuotas = idx.map((i, k) => ({ numero: k + 1, importe: imps[k], vencimiento: cuotas[i].vencimiento }))
    }
  }
  return cuotas
}

/** Hoy en Uruguay, YYYY-MM-DD (la fecha base del cronograma en la web). */
export function hoyUruguay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/**
 * Tipos, constantes y textos del link personal /i/{token} (fase 4 de conceptos
 * y cuotas). Sin nada de servidor: lo importa también el componente del
 * navegador. Las llamadas a Supabase están en lib/portal-inscripcion.ts.
 */
import type { ConceptoPublico } from '@/lib/eventos-conceptos'

export const BUCKET_COMPROBANTES = 'comprobantes-pago'
export const MAX_COMPROBANTE_BYTES = 5 * 1024 * 1024
export const MIMES_COMPROBANTE = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'] as const

export const MEDIOS_PAGO = [
  { valor: 'transferencia', etiqueta: 'Transferencia' },
  { valor: 'deposito', etiqueta: 'Depósito' },
  { valor: 'redes_cobranza', etiqueta: 'Abitab / RedPagos' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const

export interface CuotaCuenta { id: string; numero: number; importe: number; vencimiento: string | null; pagado: number; pendiente: number; estado: 'paga' | 'parcial' | 'pendiente' | 'vencida' }
export interface ItemCuenta {
  id: string; concepto_id: string; nombre: string; cantidad: number; opcion: string | null
  importe: number; modalidad: 'contado' | 'financiado'; cuotas: CuotaCuenta[]
}
/** Lo que arma el desktop (src/lib/modules/eventos-portal.ts, `cuentaParaWeb`). */
export interface CuentaInscripcion {
  evento: { id: string; nombre: string; fecha: string | null; lugar: string | null }
  persona: { nombre: string }
  moneda: { codigo: string; simbolo: string }
  categoria_id: string | null
  tipo_participante: 'socio' | 'no_socio'
  total: number
  pagado: number
  saldo: number
  total_a_definir: boolean
  items: ItemCuenta[]
  pagos: { fecha: string; importe: number; medio: string | null }[]
  datos_deposito: string | null
  /** Referencia para el concepto del depósito (IN1234). Ausente en cuentas subidas antes. */
  referencia?: string | null
  puede_declarar: boolean
  puede_agregar: boolean
  /**
   * Cuotas sobre el total (lo manda el desktop): las cuotas se muestran y se
   * marcan sumadas por vencimiento, y lo que se suma sigue a la inscripción.
   * Falta en cuentas subidas antes de este cambio = modo por concepto.
   */
  cuotas_total?: boolean
  /**
   * Etapa T8-b (lo manda el desktop): lo que se puede pedir cambiar de forma
   * de pago. concepto_id null = toda la inscripción (cuotas sobre el total).
   * cuotas_max 0 = ya vencieron todas: sólo contado.
   */
  forma_pago?: { concepto_id: string | null; nombre: string; actual: number; cuotas_max: number }[]
  actualizado_at: string
}

/** Concepto especial con el que viaja un pedido de cambio de forma de pago (84_, agregados). */
export const FORMA_PAGO = '__forma_pago__'
export interface DeclaracionPortal {
  id: string; fecha: string; importe: number; moneda_codigo: string; medio: string; referencia: string | null
  cuotas: string[]; estado: 'pendiente' | 'importado' | 'validado' | 'rechazado'; motivo_rechazo: string | null
  con_comprobante: boolean; created_at: string
}
export interface AgregadoPortal {
  id: string; concepto_id: string; nombre: string; cantidad: number; opcion: string | null; cuotas: number | null
  importe: number; estado: 'pendiente' | 'aplicado' | 'rechazado'; motivo_rechazo: string | null; created_at: string
}
/** Un concepto que se puede sumar, con su precio para esta persona. */
export interface Ofrecible { concepto: ConceptoPublico; contado: number | null; en_cuotas: number | null }

export type ErrorPortal = { error: string; intentos_restantes?: number; hasta?: string }
export const esErrorPortal = (r: unknown): r is ErrorPortal => !!r && typeof r === 'object' && 'error' in (r as object)

export interface CuentaValidada {
  ok: true
  cuenta: CuentaInscripcion
  declaraciones: DeclaracionPortal[]
  agregados: AgregadoPortal[]
  ofrecibles: Ofrecible[]
}

/** Textos de los errores que ve la persona. */
export function mensajeErrorPortal(e: ErrorPortal): { titulo: string; detalle: string; terminal: boolean } {
  switch (e.error) {
    case 'factor_incorrecto':
      return { titulo: 'No coincide', detalle: e.intentos_restantes != null ? `Te quedan ${e.intentos_restantes} intento(s) antes de que el acceso se bloquee unos minutos.` : 'Revisá lo que escribiste.', terminal: false }
    case 'bloqueado': return { titulo: 'Demasiados intentos', detalle: 'Por seguridad el acceso quedó bloqueado unos minutos. Esperá y volvé a abrir el link.', terminal: true }
    case 'no_habilitado': return { titulo: 'Este link ya no está vigente', detalle: 'Si creés que es un error, comunicate con la organización.', terminal: true }
    case 'credencial_inexistente': return { titulo: 'El link no es válido', detalle: 'Revisá que hayas abierto el link completo tal como llegó al mail.', terminal: true }
    case 'no_admite_pagos': return { titulo: 'No hay pagos para registrar', detalle: 'Tu inscripción no tiene saldo pendiente.', terminal: false }
    case 'no_admite_agregados': return { titulo: 'Ya no se pueden sumar conceptos', detalle: 'El evento no admite agregados en este momento.', terminal: false }
    case 'ya_pedido': return { titulo: 'Ya lo pediste', detalle: 'Ese concepto está esperando que la organización lo confirme.', terminal: false }
    case 'demasiadas_pendientes': return { titulo: 'Tenés muchos pagos en revisión', detalle: 'Esperá a que la organización revise los que ya mandaste.', terminal: false }
    case 'comprobante_invalido': return { titulo: 'No encontramos el comprobante', detalle: 'Volvé a adjuntarlo y enviá de nuevo.', terminal: false }
    case 'importe_invalido': return { titulo: 'Revisá el importe', detalle: 'Tiene que ser mayor que cero.', terminal: false }
    case 'sin_precio': return { titulo: 'No disponible', detalle: 'Ese concepto no tiene precio para vos en esta moneda.', terminal: false }
    case 'sin_lugares': return { titulo: 'Sin lugares', detalle: 'Ese concepto ya no tiene lugares disponibles.', terminal: false }
    case 'sin_forma_pago': return { titulo: 'No disponible', detalle: 'La forma de pago de eso no se puede cambiar desde acá.', terminal: false }
    case 'sin_cambio': return { titulo: 'Ya está así', detalle: 'Elegiste la misma forma de pago que tenés.', terminal: false }
    default: return { titulo: 'Algo salió mal', detalle: 'Volvé a probar en unos segundos.', terminal: false }
  }
}

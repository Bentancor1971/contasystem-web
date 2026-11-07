/**
 * /v/[token] — Pantalla PÚBLICA de votación.
 *
 * Es `/v/` y no `/e/` porque `/e/{slug}` ya es la inscripción a eventos y
 * `/a/{token}` el escáner de asistencia.
 *
 * El token de la URL ES la identidad: no hay login ni contraseña. Por eso esta
 * pantalla, que se resuelve entera en el servidor con la service key:
 *
 *   · muestra el instructivo COMPLETO —es donde la institución avisa que el
 *     voto es nominal, y quien vota tiene derecho a saberlo antes de votar—;
 *   · NO muestra el nombre del votante ni la boleta hasta que el segundo factor
 *     validó: un mail reenviado no puede filtrar datos de quien ni votó;
 *   · no ofrece seguir si la credencial ya votó, fue dada de baja, está
 *     bloqueada, o la ventana horaria no está abierta.
 *
 * No hay pantalla de resultados en ninguna parte de la web: el conteo sale del
 * desktop, del acta.
 */

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { buscarCredencial, validarCredencial } from '@/lib/elecciones'
import {
  cierreDeLaVotacion,
  esError,
  fechaHoraCorta,
  horaAperturaPasada,
  mensajeDeError,
  tokenValido,
  votoEnMesa,
  type BoletaValidada,
  type EleccionPublica,
  type VentanaEleccion,
} from '@/lib/elecciones-types'
import { diagnosticarAcceso, esTokenDePrueba } from '@/lib/prueba-acceso'
import { PruebaAcceso } from '@/components/PruebaAcceso'
import { ipDeHeaders, LIMITES, permitidoPorIpYClave } from '@/lib/rate-limit'
import { Votacion } from './Votacion'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Votación',
  // Un link personal de votación no se indexa. Y `no-referrer` evita que el
  // token se filtre por el header Referer al pedir la imagen de la elección,
  // que puede estar alojada en otro dominio.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

// ── Piezas de la pantalla ───────────────────────────────────────────────────

/** Motivo por el que la pantalla no ofrece votar. */
interface Impedimento {
  titulo: string
  detalle: string
  tono: 'ok' | 'medio' | 'alto'
}

/** Si el local tiene apertura propia (78_) y todavía no llegó. */
function localPorAbrir(e: EleccionPublica): boolean {
  const abre = e.fecha_apertura_presencial
  return !!abre && Date.now() < new Date(abre).getTime()
}

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper">
      <div className="mx-auto w-full max-w-xl px-5 sm:px-6 py-10 sm:py-14">
        {children}
        <footer className="font-mono text-[11px] text-ink-3 mt-14">
          CONTASYSTEM · VOTACIÓN
        </footer>
      </div>
    </main>
  )
}

function Aviso({
  titulo,
  detalle,
  tono = 'medio',
}: {
  titulo: string
  detalle: string
  tono?: 'ok' | 'medio' | 'alto'
}) {
  return (
    <div className={`voto-aviso voto-aviso--${tono}`} role="status">
      <h2 className="font-display text-2xl font-medium leading-tight mb-2">{titulo}</h2>
      <p className="text-ink-2 text-[17px] leading-relaxed">{detalle}</p>
    </div>
  )
}

/** Pantalla completa sin datos de elección: link roto o tope por IP. */
function Cortada({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <Marco>
      <div className="rise">
        <span className="label-mono">Votación</span>
        <div className="mt-6">
          <Aviso titulo={titulo} detalle={detalle} tono="alto" />
        </div>
      </div>
    </Marco>
  )
}

/**
 * `ventana` y no `estado`: desde 43_publicacion_eleccion.sql la elección se
 * publica al congelar el padrón, así que una credencial abierta antes de la
 * apertura llega con `estado: 'padron'`. Mirando el estado, esa persona leía
 * "Votación cerrada" el día antes de votar.
 *
 * La regla del módulo es que `ventana` es el único campo que decide: lo resuelve
 * Postgres contra su propio reloj, no el del visitante.
 *
 * Lo único que se mira acá además de `ventana` es si la hora de apertura ya
 * pasó, y sólo para no anunciar en futuro algo que quedó en el pasado: con la
 * elección todavía en `padron` a las once de la mañana, "la votación abre a las
 * 09:00" es una frase que no se sostiene.
 */
function Encabezado({ eleccion, ventana }: { eleccion: EleccionPublica; ventana: VentanaEleccion }) {
  const cerrada = ventana === 'cerrada'
  // Con el voto por internet cerrado tampoco va la descripción (26/10/2026):
  // la regla es la de la votación terminada, ver `portada`.
  const sinVotoWeb = cerrada || ventana === 'cerrada_web'
  return (
    <header className="rise mb-8">
      <span className="label-mono">Votación</span>
      <h1 className="font-display text-4xl sm:text-5xl font-medium leading-[1.05] mt-3 mb-4">
        {eleccion.nombre}
      </h1>
      {eleccion.imagen_url && (
        // eslint-disable-next-line @next/next/no-img-element -- URL externa cargada por el desktop
        <img
          src={eleccion.imagen_url}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-auto rounded-xl border border-line mb-5"
        />
      )}
      {/* Esta línea es lo primero que se lee bajo el título. Con el acto ya
          terminado tiene que decirlo acá —"Votación cerrada" a secas no
          distinguía una elección escrutada de una anulada— y sin esperar a que
          la persona baje hasta el aviso. */}
      <p className={`font-mono text-sm ${cerrada ? 'text-ink font-medium' : 'text-ink-2'}`}>
        {ventana === 'abierta'
          // Con cierre propio del voto por internet (26/10/2026), el de este link:
          // antes decía el cierre general, que con mesas es el de las mesas.
          ? (eleccion.fecha_cierre_web
              && new Date(eleccion.fecha_cierre_web).getTime() < new Date(eleccion.fecha_cierre).getTime()
            ? `Se puede votar por internet hasta el ${fechaHoraCorta(eleccion.fecha_cierre_web)}`
            : `Se puede votar hasta el ${fechaHoraCorta(eleccion.fecha_cierre)}`)
          : ventana === 'no_abierta'
            ? horaAperturaPasada(eleccion.fecha_apertura)
              ? `Apertura prevista: ${fechaHoraCorta(eleccion.fecha_apertura)}`
              : `La votación abre el ${fechaHoraCorta(eleccion.fecha_apertura)}`
            : ventana === 'cerrada_web'
              ? // La votación NO cerró: cerró el canal web. Ver `cerrada_web`.
                // Con apertura propia del local todavía por llegar (78_), desde cuándo.
                localPorAbrir(eleccion)
                  ? `El voto por internet cerró · en el local se vota desde el ${fechaHoraCorta(eleccion.fecha_apertura_presencial)} hasta el ${fechaHoraCorta(eleccion.fecha_cierre)}`
                  : `El voto por internet cerró · se vota en el local hasta el ${fechaHoraCorta(eleccion.fecha_cierre)}`
              : cierreDeLaVotacion(eleccion, null).linea}
      </p>
      {/* Regla común a las cuatro pantallas públicas (esta, la elección sin
          token, la convocatoria y el evento): terminado el acto queda el nombre,
          la imagen y la línea de estado, y nada más. Los textos que escribe la
          institución están escritos para convocar, y con el acto cerrado
          invitan a algo que ya no se puede hacer. */}
      {!sinVotoWeb && eleccion.descripcion && (
        <p className="text-ink-2 mt-5 text-[17px] leading-relaxed whitespace-pre-line">
          {eleccion.descripcion}
        </p>
      )}
      {/* `texto_antes` NO va acá: se fue a la portada, con el instructivo.
          Este encabezado dice qué elección es y cómo está, y eso vale en
          cualquier pantalla; el texto de apertura le habla a alguien que está
          por votar y no tiene nada que hacer arriba de un "ya votaste". */}
      <div className="perforated mt-8" />
    </header>
  )
}

/** El instructivo va entero, sin recortar ni plegar. */
function Instructivo({ texto }: { texto: string }) {
  return (
    <section className="card p-6 mb-8" aria-labelledby="instructivo-titulo">
      <h2 id="instructivo-titulo" className="label-mono mb-3">
        Antes de votar
      </h2>
      <p className="text-[17px] leading-relaxed whitespace-pre-line">{texto}</p>
    </section>
  )
}

// ── Página ──────────────────────────────────────────────────────────────────

export default async function VotacionPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params

  const LINK_INVALIDO = {
    titulo: 'El link no es válido',
    detalle: 'Revisá que hayas abierto el link completo tal como llegó al mail.',
  }

  // El link tiene la forma de una credencial pero ya no está en la nube. Casi
  // siempre es una credencial que no se usó y se dio de baja al terminar la
  // votación: "revocar las no usadas" borra el token también en el desktop, así
  // que no queda forma de saber de qué elección era (07/11/2026, A.U.P.).
  const LINK_NO_VIGENTE = {
    titulo: 'Este link ya no está vigente',
    detalle: 'Al terminar una votación, las credenciales que no se usaron se dan de baja.',
  }

  if (!tokenValido(token)) return <Cortada {...LINK_INVALIDO} />

  // El token reservado de prueba, antes de crear el cliente admin: que falte la
  // service key es una de las cosas que la prueba tiene que poder contar, y si
  // se crea acá el fallo sale como un 500 en vez de como un diagnóstico.
  // No pertenece a nadie y no abre ninguna credencial. Ver lib/prueba-acceso.ts.
  if (esTokenDePrueba(token)) {
    return (
      <PruebaAcceso
        modulo="votacion"
        resultado={await diagnosticarAcceso('votacion', token, await headers())}
      />
    )
  }

  const admin = createAdminClient()

  // Tope por IP. El token es inadivinable, pero los N dígitos del segundo factor
  // son pocas combinaciones: esto encarece al que prueba muchas credenciales.
  const ip = ipDeHeaders(await headers())
  if (!(await permitidoPorIpYClave(admin, ip, token, LIMITES.votoVer, LIMITES.votoVerIp))) {
    return (
      <Cortada
        titulo="Demasiados intentos"
        detalle="Esperá un momento y volvé a abrir el link de tu mail."
      />
    )
  }

  const estado = await buscarCredencial(admin, token)
  // `credencial_inexistente` y `eleccion_inexistente` se responden igual: sin
  // decir cuál de las dos cosas pasó.
  if (esError(estado)) return <Cortada {...LINK_NO_VIGENTE} />

  const { eleccion } = estado
  const contacto = eleccion.email_contacto
  const escribinos = contacto ? ` Si creés que es un error, escribinos a ${contacto}.` : ''

  // Cómo se cuenta que este acto terminó: por hora cumplida, por cierre
  // anticipado, porque ya se escrutó o porque quedó sin efecto. Se arma una sola
  // vez y se usa en el encabezado y en el aviso, para que las dos frases no
  // puedan contarse distinto.
  const cierre = cierreDeLaVotacion(eleccion, contacto)

  // Qué impide votar, si algo lo impide. El orden importa: "ya votaste" es más
  // informativo que "la votación cerró" para quien votó y vuelve a entrar.
  // Desde 76_: votó en una mesa (la del local o la del sistema). No recibe
  // constancia por mail, y si no fue esa persona lo que corresponde es ir a la
  // mesa: puede ser una marca equivocada que la mesa todavía puede deshacer.
  const votoEnLaMesa = estado.ya_voto && votoEnMesa(estado.voto_canal)

  const impedimento: Impedimento | null =
    votoEnLaMesa
      ? {
          titulo: 'Ya figura tu voto',
          detalle:
            'Figura que votaste en la mesa del local' +
            (estado.emitido_at ? ` el ${fechaHoraCorta(estado.emitido_at)}` : '') +
            '. Si no fuiste vos, acercate a la mesa.',
          tono: 'ok',
        }
      : estado.ya_voto
      ? {
          titulo: 'Ya votaste',
          // La fecha es el punto de esta pantalla. Al votar le dijimos a esta
          // persona que guardara la hora como comprobante; si vuelve al link
          // —al día siguiente, que es cuando más se vuelve— tiene que
          // encontrarla acá y no depender de haber sacado una captura.
          // Llega desde `54_`; sin ese script se cae al texto sin fecha.
          //
          // Y la constancia por mail NO se promete como un hecho: sale sólo si
          // la credencial tiene dirección y la empresa tiene casilla. Es el
          // mismo cuidado que ya tenía la pantalla de voto emitido, que decía
          // "si tenés un mail registrado" mientras acá se afirmaba que llegaba.
          detalle:
            (estado.emitido_at
              ? `Registramos tu voto el ${fechaHoraCorta(estado.emitido_at)}. `
              : 'Tu voto está registrado. ') +
            'No se puede votar dos veces. Si tenés un mail registrado, te llegó una constancia.',
          tono: 'ok',
        }
      : !estado.habilitado
        ? {
            titulo: 'Esta credencial fue dada de baja',
            detalle: `Ya no habilita a votar.${escribinos}`,
            tono: 'alto',
          }
        : estado.ventana === 'no_abierta'
          ? horaAperturaPasada(eleccion.fecha_apertura)
            ? {
                // La hora llegó y la elección sigue sin habilitarse: el acto se
                // abre a mano. No se promete una hora nueva porque no la hay.
                titulo: 'La votación todavía no está habilitada',
                detalle:
                  `Estaba prevista para el ${fechaHoraCorta(eleccion.fecha_apertura)} y todavía no la ` +
                  `abrieron. Volvé a entrar con este mismo link en un rato.${escribinos}`,
                tono: 'medio',
              }
            : {
                titulo: 'La votación todavía no está abierta',
                detalle: `Abre el ${fechaHoraCorta(eleccion.fecha_apertura)}. Volvé a entrar con este mismo link.`,
                tono: 'medio',
              }
          : estado.ventana === 'cerrada'
            ? { titulo: cierre.titulo, detalle: cierre.detalle, tono: 'alto' }
            : estado.ventana === 'cerrada_web'
              ? {
                  // El mensaje más caro de todo el módulo. Esta persona TODAVÍA
                  // PUEDE VOTAR: si lee "la votación terminó" se queda en su
                  // casa. La elección sigue abierta; lo que cerró es internet.
                  titulo: 'El voto por internet cerró',
                  detalle:
                    (eleccion.fecha_cierre_web
                      ? `Cerró el ${fechaHoraCorta(eleccion.fecha_cierre_web)}. `
                      : '') +
                    // Desde 76_ (§4.6): hasta cuándo, que es lo que decide si
                    // la persona llega.
                    (localPorAbrir(eleccion)
                      ? `La votación sigue: en el local, en persona, se vota desde el ` +
                        `${fechaHoraCorta(eleccion.fecha_apertura_presencial)} hasta el `
                      : `La votación sigue abierta: ahora se vota en el local, en persona, hasta el `) +
                    `${fechaHoraCorta(eleccion.fecha_cierre)}. Llevá tu documento.${escribinos}`,
                  tono: 'medio',
                }
              : estado.bloqueado
              ? {
                  titulo: 'Demasiados intentos',
                  detalle:
                    'Por seguridad, esta credencial quedó bloqueada unos minutos. Esperá y volvé a abrir el link.',
                  tono: 'alto',
                }
              : null

  // Sin segundo factor la boleta se resuelve acá, en el servidor: llega en el
  // HTML de la primera respuesta y se lee aunque el JavaScript no corra.
  let boletaInicial: BoletaValidada | null = null
  let errorBoleta: Impedimento | null = null
  if (!impedimento && estado.verificacion_digitos === 0) {
    const r = await validarCredencial(admin, token, '')
    if (esError(r)) {
      const m = mensajeDeError(r, contacto, eleccion)
      errorBoleta = { titulo: m.titulo, detalle: m.detalle, tono: m.tono }
    } else {
      boletaInicial = r
    }
  }

  const bloqueada = impedimento ?? errorBoleta

  /**
   * El instructivo se muestra mientras esta persona todavía pueda votar por
   * algún camino, y no cuando ya no.
   *
   * No es una regla estética. Contra la elección de ATRI ya escrutada, alguien
   * que votó ayer leía «Ya votaste» y debajo, entero, el «Antes de votar»:
   * cómo marcar la boleta, y que escriba al mail de contacto «antes de que
   * cierre la votación» —de una votación que terminó y ya se escrutó—. Son
   * instrucciones para hacer algo que no se puede hacer.
   *
   * Los que SÍ lo siguen viendo son los que tienen algo por delante: la
   * votación que todavía no abrió, la credencial bloqueada un rato, y sobre
   * todo `cerrada_web`, donde la persona va a votar al local y el instructivo
   * suele ser el que explica cómo.
   */
  /**
   * El acto terminó: cerró la votación, se escrutó, o quedó sin efecto. Es lo
   * único que decide si esta pantalla habla de algo que todavía va a pasar.
   */
  const actoTerminado = estado.ventana === 'cerrada'

  const puedeVotarTodavia = !estado.ya_voto && estado.habilitado && !actoTerminado

  /**
   * Lo que se lee ANTES de votar: el texto de apertura de la institución y el
   * instructivo. Van juntos porque son la misma clase de cosa —contenido
   * dirigido a alguien que está por votar— y por lo tanto aparecen y
   * desaparecen juntos: en la pantalla de entrada sí, con la boleta delante no,
   * y nunca cuando esta persona ya no puede votar.
   */
  // Con el voto por internet cerrado (`cerrada_web`) tampoco (26/10/2026,
  // decisión del usuario): el texto de apertura invita a recorrer la boleta y el
  // instructivo explica el link personal y los dígitos de la cédula, cosas que
  // este link ya no permite. Queda el aviso, que dice hasta cuándo se vota en el
  // local. Reemplaza el criterio anterior, que lo dejaba por si explicaba cómo
  // votar en persona.
  const portada = puedeVotarTodavia && estado.ventana !== 'cerrada_web'
    && (eleccion.texto_antes || eleccion.instructivo) && (
    <>
      {eleccion.texto_antes && (
        <p className="text-ink-2 text-[17px] leading-relaxed mb-6 whitespace-pre-line">
          {eleccion.texto_antes}
        </p>
      )}
      {eleccion.instructivo && <Instructivo texto={eleccion.instructivo} />}
    </>
  )

  // Con la votación abierta, el encabezado y el instructivo NO los pinta esta
  // página: se los pasa armados a `Votacion`, que es quien sabe en qué paso
  // está la persona. Con la boleta a la vista tienen que desaparecer, y eso no
  // se puede decidir desde el servidor.
  return (
    <Marco>
      {bloqueada ? (
        <>
          <Encabezado eleccion={eleccion} ventana={estado.ventana} />
          <div className="mb-8">
            <Aviso titulo={bloqueada.titulo} detalle={bloqueada.detalle} tono={bloqueada.tono} />
          </div>
          {/* El cierre que escribe la institución vivía sólo en la pantalla de
              recién votado, o sea en la sesión en que se votó. Quien vuelve al
              link al día siguiente leía "Ya votaste" y ese texto no aparecía
              nunca más, cuando es justo el que contesta el "¿y ahora qué?".

              Pero deja de contestarlo cuando ya no hay "ahora qué": está
              escrito para el minuto siguiente al voto y habla en futuro —"vas a
              recibir por mail una constancia", "si no fuiste vos, avisanos
              enseguida"—. Contra la elección de ATRI ya escrutada eso prometía
              un mail que salió hace días y pedía avisar a tiempo de algo que ya
              se contó. Terminado el acto, el aviso de arriba dice todo lo que
              hay para decir. Misma regla que el instructivo: ver
              `puedeVotarTodavia`. */}
          {/* Tampoco para quien votó en la mesa: ese texto habla de la
              constancia por mail y del voto por internet (76_). */}
          {estado.ya_voto && !votoEnLaMesa && !actoTerminado && eleccion.texto_despues && (
            <p className="text-ink-2 text-[17px] leading-relaxed mb-8 whitespace-pre-line">
              {eleccion.texto_despues}
            </p>
          )}
          {portada}
        </>
      ) : (
        <Votacion
          token={token}
          verificacionDigitos={estado.verificacion_digitos}
          emailContacto={contacto}
          textoDespues={eleccion.texto_despues}
          boletaInicial={boletaInicial}
          eleccion={eleccion}
          encabezado={<Encabezado eleccion={eleccion} ventana={estado.ventana} />}
          portada={portada || null}
        />
      )}
    </Marco>
  )
}

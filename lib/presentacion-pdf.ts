/**
 * La presentación de una persona en un solo PDF, armado en el navegador
 * (14/12/2026). Es la vista previa de /e/ antes de enviar: carátula con los
 * datos, lo que escribió y la lista de documentos, y detrás cada archivo en el
 * orden de la lista del evento. Nada sale del navegador.
 *
 * Mismo criterio que el legajo PDF del desktop
 * (contasystem-desktop/src/lib/modules/eventos-documentos-pdf.ts): pie
 * "Nombre - Documento - pág. X de N" en cada hoja, marcadores por documento y
 * una hoja de aviso para lo que no se puede incluir (PDF con contraseña,
 * archivo dañado). Se importa con `import()` desde la vista previa: pdf-lib
 * pesa y sólo hace falta al apretar el botón.
 */
import {
  PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, rgb,
  type PDFFont, type PDFPage, type PDFRef,
} from 'pdf-lib'

export interface PresentacionPdf {
  evento: string
  /** Nombre y apellido. */
  nombre: string
  /** Pares etiqueta → valor de la carátula (cédula, mail, categoría…). */
  datos: { etiqueta: string; valor: string }[]
  anotaciones: { nombre: string; valor: string }[]
  documentos: { nombre: string; obligatorio: boolean; archivos: File[] }[]
  presentacionUnica: boolean
}

export interface ResultadoPresentacionPdf {
  bytes: Uint8Array
  paginas: number
  /** "archivo (motivo)" de lo que quedó en una hoja de aviso. */
  noIncluidos: string[]
}

const A4 = { w: 595.28, h: 841.89 }
const M = 50
const PIE = 34
const GRIS = rgb(0.42, 0.42, 0.45)
const TINTA = rgb(0.12, 0.12, 0.16)
const LINEA = rgb(0.82, 0.82, 0.85)
const ROJO = rgb(0.75, 0.15, 0.15)
const VERDE = rgb(0.1, 0.5, 0.2)

// ─── Texto ───────────────────────────────────────────────────────────────

/** Las fuentes estándar sólo tienen WinAnsi: lo demás se cambia o se cae. */
function limpiador(font: PDFFont): (s: string) => string {
  const cache = new Map<string, boolean>()
  const ok = (ch: string) => {
    let v = cache.get(ch)
    if (v === undefined) {
      try { font.widthOfTextAtSize(ch, 10); v = true } catch { v = false }
      cache.set(ch, v)
    }
    return v
  }
  // Por punto de código (Array.from): un emoji es un solo "?", no dos.
  return (s: string) => Array.from(s
    .replace(/[‐-―]/g, '-').replace(/[→⇒]/g, '->').replace(/\t/g, '    ')
    .replace(/[   ]/g, ' '))
    .map((ch) => (ch === '\n' || ok(ch) ? ch : '?')).join('')
}

function envolver(texto: string, font: PDFFont, size: number, ancho: number): string[] {
  const out: string[] = []
  for (const parrafo of texto.split(/\r?\n/)) {
    let linea = ''
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const cand = linea ? `${linea} ${palabra}` : palabra
      if (font.widthOfTextAtSize(cand, size) <= ancho) { linea = cand; continue }
      if (linea) out.push(linea)
      let resto = palabra
      while (font.widthOfTextAtSize(resto, size) > ancho) {
        let n = resto.length - 1
        while (n > 1 && font.widthOfTextAtSize(resto.slice(0, n), size) > ancho) n--
        out.push(resto.slice(0, n))
        resto = resto.slice(n)
      }
      linea = resto
    }
    out.push(linea)
  }
  return out
}

function recortar(texto: string, font: PDFFont, size: number, ancho: number): string {
  if (font.widthOfTextAtSize(texto, size) <= ancho) return texto
  let t = texto
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > ancho) t = t.slice(0, -1)
  return `${t}...`
}

interface Fuentes { normal: PDFFont; negrita: PDFFont; T: (s: string) => string }

/** Escribe de arriba hacia abajo y pasa de hoja cuando no entra. */
class Escritor {
  page!: PDFPage
  y = 0
  constructor(private doc: PDFDocument, private f: Fuentes, private alNuevaHoja: () => void) { this.nuevaHoja() }
  nuevaHoja() {
    this.page = this.doc.addPage([A4.w, A4.h])
    this.y = A4.h - M
    this.alNuevaHoja()
  }
  asegurar(alto: number) { if (this.y - alto < M + PIE - 10) this.nuevaHoja() }
  espacio(n: number) { this.y -= n }
  texto(t: string, o: { size?: number; negrita?: boolean; color?: ReturnType<typeof rgb>; x?: number; ancho?: number } = {}) {
    const size = o.size ?? 10
    const font = o.negrita ? this.f.negrita : this.f.normal
    const x = M + (o.x ?? 0)
    const ancho = o.ancho ?? (A4.w - M - x)
    for (const l of envolver(this.f.T(t), font, size, ancho)) {
      this.asegurar(size + 4)
      this.y -= size
      this.page.drawText(l, { x, y: this.y, size, font, color: o.color ?? TINTA })
      this.y -= 4
    }
  }
  dato(etq: string, valor: string) {
    this.asegurar(16)
    this.y -= 11
    this.page.drawText(this.f.T(etq), { x: M, y: this.y, size: 9, font: this.f.normal, color: GRIS })
    this.page.drawText(recortar(this.f.T(valor || '-'), this.f.negrita, 11, A4.w - 2 * M - 110), { x: M + 110, y: this.y, size: 11, font: this.f.negrita, color: TINTA })
    this.y -= 6
  }
  raya() {
    this.asegurar(10)
    this.y -= 4
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4.w - M, y: this.y }, thickness: 0.6, color: LINEA })
    this.y -= 8
  }
}

/** El pie abajo al centro tal como se VE la hoja, aunque venga girada. */
function dibujarPie(page: PDFPage, texto: string, font: PDFFont) {
  const size = 7
  const mb = page.getMediaBox()
  const rot = ((page.getRotation().angle % 360) + 360) % 360
  const girada = rot === 90 || rot === 270
  const anchoVisual = girada ? mb.height : mb.width
  const t = recortar(texto, font, size, anchoVisual - 40)
  const tw = font.widthOfTextAtSize(t, size)
  const vx = (anchoVisual - tw) / 2
  const vy = 12
  const aHoja = (x: number, y: number) => {
    if (rot === 90) return { x: mb.x + mb.width - y, y: mb.y + x }
    if (rot === 180) return { x: mb.x + mb.width - x, y: mb.y + mb.height - y }
    if (rot === 270) return { x: mb.x + y, y: mb.y + mb.height - x }
    return { x: mb.x + x, y: mb.y + y }
  }
  const giro = degrees(rot)
  page.drawRectangle({ ...aHoja(vx - 4, vy - 3), width: tw + 8, height: size + 6, color: rgb(1, 1, 1), opacity: 0.85, rotate: giro })
  page.drawText(t, { ...aHoja(vx, vy), size, font, color: GRIS, rotate: giro })
}

function agregarMarcadores(doc: PDFDocument, lista: { titulo: string; pagina: number }[]) {
  if (!lista.length) return
  const ctx = doc.context
  const paginas = doc.getPages()
  const raiz = ctx.nextRef()
  const refs: PDFRef[] = lista.map(() => ctx.nextRef())
  lista.forEach((m, i) => {
    const dict: Record<string, unknown> = {
      Title: PDFHexString.fromText(m.titulo),
      Parent: raiz,
      Dest: ctx.obj([paginas[m.pagina].ref, PDFName.of('Fit')]),
    }
    if (i > 0) dict.Prev = refs[i - 1]
    if (i < refs.length - 1) dict.Next = refs[i + 1]
    ctx.assign(refs[i], ctx.obj(dict as Parameters<typeof ctx.obj>[0] & object))
  })
  ctx.assign(raiz, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }))
  doc.catalog.set(PDFName.of('Outlines'), raiz)
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

// ─── Archivos ────────────────────────────────────────────────────────────

function tipoDeBytes(b: Uint8Array): 'pdf' | 'jpg' | 'png' | 'otro' {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  return 'otro'
}

/** WebP (u otra imagen que el navegador lea) → PNG, con un canvas. */
async function imagenAPng(f: File): Promise<Uint8Array> {
  const bmp = await createImageBitmap(f)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Sin canvas')
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  if (!blob) throw new Error('No se pudo convertir la imagen')
  return new Uint8Array(await blob.arrayBuffer())
}

const tamanio = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

// ─── El armado ───────────────────────────────────────────────────────────

export async function armarPresentacionPdf(o: PresentacionPdf): Promise<ResultadoPresentacionPdf> {
  const doc = await PDFDocument.create()
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const T = limpiador(normal)
  const f: Fuentes = { normal, negrita, T }
  const quien = o.nombre.trim() || 'Sin nombre'
  const pies: string[] = []
  const noIncluidos: string[] = []

  // ── Carátula ──
  const esc = new Escritor(doc, f, () => pies.push(`${quien} - Carátula`))
  esc.texto(o.evento, { size: 9, color: GRIS })
  esc.espacio(6)
  esc.texto(quien, { size: 20, negrita: true })
  esc.texto(`Vista previa de la presentación · ${new Date().toLocaleDateString('es-UY')}`, { size: 9, color: GRIS })
  esc.raya()
  for (const d of o.datos) esc.dato(d.etiqueta, d.valor)

  if (o.anotaciones.length) {
    esc.espacio(10)
    esc.texto('Lo que nos contaste', { size: 13, negrita: true })
    esc.raya()
    for (const a of o.anotaciones) {
      esc.asegurar(28)
      esc.texto(a.nombre, { size: 9, color: GRIS })
      esc.texto(a.valor || '-', { size: 10 })
      esc.espacio(6)
    }
  }

  if (o.documentos.length) {
    esc.espacio(10)
    esc.texto('Documentos', { size: 13, negrita: true })
    esc.raya()
    for (const d of o.documentos) {
      esc.asegurar(30)
      const yNombre = esc.y
      esc.texto(`${d.nombre}${d.obligatorio ? ' (obligatorio)' : ''}`, { size: 10.5, negrita: true, ancho: A4.w - 2 * M - 90 })
      const etq = T(d.archivos.length ? 'Adjunto' : 'No adjuntado')
      esc.page.drawText(etq, { x: A4.w - M - negrita.widthOfTextAtSize(etq, 10), y: yNombre - 10.5, size: 10, font: negrita, color: d.archivos.length ? VERDE : ROJO })
      for (const a of d.archivos) esc.texto(`• ${a.name} - ${tamanio(a.size)}`, { size: 9, x: 12 })
      esc.espacio(6)
    }
  }
  if (o.presentacionUnica) {
    esc.espacio(10)
    esc.texto('Al confirmar, esta presentación queda enviada así y no se puede modificar.', { size: 9.5, negrita: true, color: ROJO })
  }

  // ── Los archivos ──
  const hojaAviso = (titulo: string, detalle: string) => {
    const p = doc.addPage([A4.w, A4.h])
    p.drawRectangle({ x: M, y: A4.h / 2 - 70, width: A4.w - 2 * M, height: 140, borderColor: LINEA, borderWidth: 1 })
    let y = A4.h / 2 + 40
    for (const l of envolver(T(titulo), negrita, 13, A4.w - 2 * M - 40)) { p.drawText(l, { x: M + 20, y, size: 13, font: negrita, color: TINTA }); y -= 18 }
    y -= 4
    for (const l of envolver(T(detalle), normal, 10, A4.w - 2 * M - 40)) { p.drawText(l, { x: M + 20, y, size: 10, font: normal, color: GRIS }); y -= 14 }
  }
  const marcadores = [{ titulo: 'Carátula', pagina: 0 }]
  for (const d of o.documentos) {
    if (!d.archivos.length) continue
    const primera = doc.getPageCount()
    for (const a of d.archivos) {
      const antes = doc.getPageCount()
      const avisar = (motivo: string) => {
        hojaAviso(`No se pudo mostrar «${a.name}»`, `${d.nombre}. ${motivo} El archivo se envía igual tal como lo adjuntaste.`)
        noIncluidos.push(`${a.name} (${motivo.replace(/\.$/, '')})`)
      }
      try {
        const bytes = new Uint8Array(await a.arrayBuffer())
        const tipo = tipoDeBytes(bytes)
        if (tipo === 'pdf') {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
          if (src.isEncrypted) avisar('Es un PDF protegido con contraseña.')
          else (await doc.copyPages(src, src.getPageIndices())).forEach((p) => doc.addPage(p))
        } else {
          const img = tipo === 'jpg' ? await doc.embedJpg(bytes)
            : tipo === 'png' ? await doc.embedPng(bytes)
            : await doc.embedPng(await imagenAPng(a))
          const apaisada = img.width > img.height
          const pw = apaisada ? A4.h : A4.w
          const ph = apaisada ? A4.w : A4.h
          const k = Math.min(1, (pw - 56) / img.width, (ph - 56 - PIE) / img.height)
          const p = doc.addPage([pw, ph])
          p.drawImage(img, { x: (pw - img.width * k) / 2, y: (ph - img.height * k + PIE) / 2, width: img.width * k, height: img.height * k })
        }
      } catch (err) {
        while (doc.getPageCount() > antes) doc.removePage(doc.getPageCount() - 1)
        console.warn('[presentacion-pdf]', a.name, err)
        avisar('El archivo está dañado o no se puede leer.')
      }
      for (let i = antes; i < doc.getPageCount(); i++) pies.push(`${quien} - ${d.nombre}`)
    }
    marcadores.push({ titulo: d.nombre, pagina: primera })
  }

  const total = doc.getPageCount()
  doc.getPages().forEach((p, i) => dibujarPie(p, T(`${pies[i] ?? quien} - pág. ${i + 1} de ${total}`), normal))
  agregarMarcadores(doc, marcadores)
  doc.setTitle(T(`${quien} - ${o.evento}`))
  doc.setProducer('ContaSystem')
  doc.setCreator('ContaSystem')
  return { bytes: await doc.save(), paginas: total, noIncluidos }
}

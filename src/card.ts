import { Chess } from 'chess.js'
import { sideName } from './explain'
import { moveLoss, replay, type GradedMove, type Report } from './grade'
import { badgeSvg, GRADE_ORDER, GRADES, iconLabel, iconOf, type Icon } from './grades'
import { PIECE_NAME } from './material'
import { HOME } from './site'
import type { Eval, Game, Grade, Side } from './types'

// The picture of a reviewed game to share. It is drawn on the device; nothing is sent anywhere.

export const WIDTH = 1080
export const HEIGHT = 1350
const CORNER = 56
export type CardTheme = 'dark' | 'light'
/** The colours of the site's own two themes. */
const COLORS = {
  dark: { GROUND: '#0C1529', PANEL: '#172646', INK: '#F4EBD9', MUTED: '#A9B4CD', LINE: '#31456F', ACCENT: '#F2A541' },
  light: { GROUND: '#F4EBD9', PANEL: '#FFFAF0', INK: '#14213D', MUTED: '#59627A', LINE: '#DCCDAE', ACCENT: '#B85C14' },
}
const DISPLAY = "'Red Hat Display Variable', sans-serif"
const BODY = "'Red Hat Text Variable', sans-serif"

export interface Card {
  game: Pick<Game, 'meta' | 'startFen' | 'moves'>
  report: Report
  evals: Eval[]
  rating: Record<Side, number | null>
  /** Whose result it is. */
  side: Side
}

/** The grades that happened, in the usual order. Seven fit beside the board; the plainest make way. */
export function shownGrades(counts: Partial<Record<Grade, number>>): Grade[] {
  const list = GRADE_ORDER.filter((g) => counts[g] && g !== 'forced')
  for (const plain of ['book', 'good', 'excellent', 'inaccuracy', 'tricky'] as const) {
    if (list.length > 7 && list.includes(plain)) list.splice(list.indexOf(plain), 1)
  }
  return list
}

/**
 * The move to show off: the rarest grade first, then a checkmate, then the best move that was
 * hardest to do without. Forced moves and simple recaptures are nothing to be proud of.
 */
export function highlight(report: Report, evals: Eval[], side: Side): GradedMove | undefined {
  const own = report.moves.filter((m) => m.side === side)
  const gap = (m: GradedMove) => {
    const { before, secondChance } = moveLoss(m.move, evals[m.ply - 1], evals[m.ply])
    return before - secondChance
  }
  const top = (list: GradedMove[]) => list.sort((a, b) => gap(b) - gap(a))[0]
  const graded = (grade: Grade) => own.filter((m) => m.grade === grade)
  return top(graded('brilliant')) ?? top(graded('great')) ?? own.find((m) => m.move.san.endsWith('#'))
    ?? top(graded('best').filter((m) => !(m.prior?.captured && m.prior.to === m.move.to) && gap(m) >= 3))
}

/** Two long names are both shortened, so that neither falls off the end. */
export function headline({ white, black, result }: Game['meta'], side: Side): string {
  const short = (name: string) => (white.length + black.length > 36 && name.length > 18 ? `${[...name].slice(0, 17).join('')}…` : name)
  const [me, rival] = (side === 'w' ? [white, black] : [black, white]).map(short)
  if (result === '½-½') return `${me} drew with ${rival}`
  if (result !== '1-0' && result !== '0-1') return `${me} vs ${rival}`
  return (result === '1-0') === (side === 'w') ? `${me} beat ${rival}` : `${me} lost to ${rival}`
}

const load = (src: string) => new Promise<HTMLImageElement>((done, fail) => {
  const img = new Image()
  img.onload = () => done(img)
  img.onerror = () => fail(new Error('A drawing for the picture could not be loaded.'))
  img.src = src
})
const svgImage = (markup: string) => load(`data:image/svg+xml,${encodeURIComponent(markup)}`)

/** The pieces from the board on screen, which come as pictures in its style sheet. */
async function pieceImages(): Promise<Map<string, HTMLImageElement>> {
  const box = document.createElement('div')
  box.className = 'cg-wrap'
  box.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0'
  document.body.append(box)
  try {
    return new Map(await Promise.all((['w', 'b'] as const).flatMap((color) => (['p', 'n', 'b', 'r', 'q', 'k'] as const).map(async (type) => {
      const piece = document.createElement('piece')
      piece.className = `${PIECE_NAME[type]} ${color === 'w' ? 'white' : 'black'}`
      box.append(piece)
      const src = /url\("?(.*?)"?\)/.exec(getComputedStyle(piece).backgroundImage)?.[1] ?? ''
      return [color + type, await load(src)] as const
    }))))
  } finally {
    box.remove()
  }
}

export async function drawCard({ game, report, evals, rating, side }: Card, theme: CardTheme, day?: string): Promise<Blob> {
  const { GROUND, PANEL, INK, MUTED, LINE, ACCENT } = COLORS[theme]
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const c = canvas.getContext('2d')!
  // A picture without a size of its own can't be drawn in every browser.
  const sized = (text: string) => text.replace('<svg ', '<svg width="1853" height="512" ')
  const [logo, pieces] = await Promise.all([
    fetch(`logo-for-${theme}.svg`).then((r) => r.text()).then((t) => svgImage(sized(t))), pieceImages(),
    document.fonts.load(`800 60px ${DISPLAY}`), document.fonts.load(`500 30px ${BODY}`),
  ])

  const box = (x: number, y: number, w: number, h: number, r: number, fill: string, line?: string) => {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fillStyle = fill
    c.fill()
    if (line) { c.strokeStyle = line; c.lineWidth = 2; c.stroke() }
  }
  /** Writes one line, smaller when it's long, and cut off when it would get too small to read. */
  const write = (text: string, x: number, y: number, size: number, o: { weight?: number; font?: string; color?: string; width?: number; align?: CanvasTextAlign } = {}) => {
    const { weight = 500, font = BODY, color = INK, width = Infinity, align = 'left' } = o
    const set = (px: number) => { c.font = `${weight} ${px}px ${font}` }
    set(size)
    const px = Math.max(size * 0.6, Math.min(size, size * width / c.measureText(text).width))
    set(px)
    let shown = text
    while (shown.length > 1 && c.measureText(shown).width > width + 1) shown = `${[...shown.replace(/…$/, '')].slice(0, -1).join('')}…`
    c.fillStyle = color
    c.textAlign = align
    c.fillText(shown, x, y)
    return c.measureText(shown).width
  }
  const badge = async (icon: Icon, x: number, y: number, size: number) => c.drawImage(await svgImage(badgeSvg(icon, size)), x, y, size, size)

  const rule = (x: number, y: number, w: number) => { c.fillStyle = LINE; c.fillRect(x, y, w, 2) }

  // ---- The card itself; outside its round corners the picture is see-through
  c.beginPath()
  c.roundRect(0, 0, WIDTH, HEIGHT, CORNER)
  c.clip()
  c.fillStyle = GROUND
  c.fillRect(0, 0, WIDTH, HEIGHT)

  // ---- Top
  c.drawImage(logo, 64, 32, 88 * (1853 / 512), 88)
  write('Game review', WIDTH - 64, 87, 32, { color: MUTED, align: 'right' })
  rule(64, 148, WIDTH - 128)

  // ---- Who won
  write(headline(game.meta, side), 64, 238, 62, { weight: 800, font: DISPLAY, width: WIDTH - 128 })
  write([report.opening?.slice(4), day].filter(Boolean).join(' · ') || `Played as ${sideName(side)}`, 64, 286, 30, { color: MUTED, width: WIDTH - 128 })

  // ---- Numbers
  const rival = side === 'w' ? 'b' : 'w'
  const percent = (s: Side) => (report.accuracy[s] === null ? '–' : `${report.accuracy[s]!.toFixed(1)}%`)
  const own = report.moves.filter((m) => m.side === side).length
  // A short game has no rating.
  const second = rating[side] === null ? ['Moves', own, ''] as const : ['Game rating', rating[side], rating[rival] ?? '–'] as const
  const numbers = [['Accuracy', percent(side), percent(rival)] as const, second]
  numbers.forEach(([label, mine, theirs], i) => {
    const x = 64 + i * 484
    box(x, 322, 468, 164, 28, PANEL, LINE)
    write(label, x + 28, 366, 28, { color: MUTED })
    write(String(mine), x + 28, 450, 80, { weight: 800, font: DISPLAY, color: ACCENT })
    if (theirs === '') return
    write('Opponent', x + 440, 412, 24, { color: MUTED, align: 'right' })
    write(String(theirs), x + 440, 448, 34, { weight: 700, font: DISPLAY, align: 'right' })
  })

  // ---- The board, after the best move
  const best = highlight(report, evals, side)
  const [left, topEdge, size] = [64, 522, 656]
  const cell = size / 8
  const last = best?.move ?? replay(game.startFen, game.moves).at(-1)
  const place = (square: string) => {
    const [file, rank] = ['abcdefgh'.indexOf(square[0]), Number(square[1]) - 1]
    return side === 'w' ? [left + file * cell, topEdge + (7 - rank) * cell] : [left + (7 - file) * cell, topEdge + rank * cell]
  }
  c.save()
  c.beginPath()
  c.roundRect(left, topEdge, size, size, 24)
  c.clip()
  for (let i = 0; i < 64; i++) {
    c.fillStyle = (i + (i >> 3)) % 2 ? '#7387AB' : '#EFE4CD'
    c.fillRect(left + (i % 8) * cell, topEdge + (i >> 3) * cell, cell + 0.5, cell + 0.5)
  }
  const icon = best && iconOf(best.grade, best.move.san)
  if (last) for (const square of [last.from, last.to]) {
    const [x, y] = place(square)
    c.globalAlpha = 0.6
    c.fillStyle = best ? GRADES[best.grade].color : '#F2A541'
    c.fillRect(x, y, cell, cell)
    c.globalAlpha = 1
  }
  for (const piece of new Chess(last?.after ?? game.startFen).board().flat()) {
    if (piece) c.drawImage(pieces.get(piece.color + piece.type)!, ...(place(piece.square) as [number, number]), cell, cell)
  }
  c.restore()
  if (best) {
    const [x, y] = place(best.move.to)
    // Stays on the picture when the move is at the edge of the board.
    await badge(icon!, Math.min(x + cell - 26, left + size - 34), y - 18, 46)
  }

  // ---- Beside the board
  const [x, width] = [752, WIDTH - 752 - 64]
  if (best) await badge(icon!, x, 536, 64)
  write(best ? iconLabel(icon!) : 'Final position', x, 646, 32, { weight: 700, width })
  if (last) write(`${last.before.split(' ')[5]}${last.color === 'w' ? '.' : '...'} ${last.san}`, x, 700, 50, { weight: 800, font: DISPLAY, width })
  rule(x, 744, width)
  let y = 796
  for (const grade of shownGrades(report.counts[side])) {
    const count = report.counts[side][grade]
    await badge(grade, x, y - 29, 38)
    write(GRADES[grade].many, x + 54, y, 27, { width: width - 110 })
    write(String(count), x + width, y, 30, { weight: 700, font: DISPLAY, align: 'right' })
    y += 58
  }

  // ---- Bottom
  rule(64, 1214, WIDTH - 128)
  write('Review your own games, free', WIDTH / 2, 1276, 30, { color: MUTED, align: 'center' })
  write(HOME, WIDTH / 2, 1322, 40, { weight: 750, font: DISPLAY, color: ACCENT, align: 'center' })

  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made.'))), 'image/png'))
}

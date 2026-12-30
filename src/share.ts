import { Chess } from 'chess.js'
import { clean } from './backup'
import { copy, position, quickMoves, quickPlay, type Position } from './quickmoves'
import type { Eval, Line, SavedReview } from './types'

/**
 * A share link holds the whole review, so nothing is stored on a server. To keep it short, a move is
 * written as its place in the list of possible moves, and everything together becomes one large number.
 *
 * Links already sent must keep working: never change this format, add a new VERSION beside it.
 */
const VERSION = '1'
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const START = new Chess().fen()
const SITES = ['', 'https://www.chess.com/game/live/', 'https://www.chess.com/game/daily/', 'https://lichess.org/']
/** Moves kept of the engine's first and second line. Explanations use the first line. */
const KEEP = [8, 3]
const OVER = [undefined, 'white', 'black', 'draw'] as const
const MAX_MOVES = 1000
const MAX_TEXT = 500

/** Takes a value from 0 up to `size` and hands it back. Reading ignores the value given and returns the stored one. */
type Coder = (size: number, value: number) => number

/** Writing and reading follow the same steps, so they can't drift apart. */
function code(put: Coder, from?: SavedReview): SavedReview {
  // The number of binary digits first, then the digits after the leading one.
  const count = (value = 0) => {
    const length = put(24, value ? Math.floor(Math.log2(value)) + 1 : 0)
    return length < 2 ? length : 2 ** (length - 1) + put(2 ** (length - 1), value - 2 ** (length - 1))
  }
  const signed = (value = 0) => {
    const n = count(value < 0 ? -2 * value - 1 : 2 * value)
    return n % 2 ? -(n + 1) / 2 : n / 2
  }
  const text = (value?: string) => {
    const given = value ?? ''
    const plain = put(3, /^\d*$/.test(given) ? 0 : /^[ -~]*$/.test(given) ? 1 : 2)
    const [size, first] = [[10, 48], [95, 32], [256, 0]][plain]
    const bytes = new TextEncoder().encode(given)
    const length = count(bytes.length)
    if (length > MAX_TEXT) throw new Error('text too long')
    const out = Uint8Array.from({ length }, (_, i) => put(size, bytes[i] - first) + first)
    return new TextDecoder().decode(out) || undefined
  }
  /** Plays the move on the board given and returns it. */
  const move = (board: Position, uci?: string) => {
    const all = quickMoves(board)
    const played = all[put(all.length, uci ? all.indexOf(uci) : 0)]
    quickPlay(board, played)
    return played
  }

  const depth = count(from?.depth)
  const id = text(from?.id) ?? ''
  const white = text(from?.meta.white) ?? '', black = text(from?.meta.black) ?? ''
  const whiteElo = text(from?.meta.whiteElo), blackElo = text(from?.meta.blackElo)
  const result = text(from?.meta.result) ?? '', date = text(from?.meta.date), timeControl = text(from?.meta.timeControl)
  const link = from?.meta.url ?? ''
  const site = put(SITES.length, SITES.findLastIndex((s) => link.startsWith(s)))
  const url = SITES[site] + (text(link.slice(SITES[site].length)) ?? '') || undefined
  const me = ([undefined, 'w', 'b'] as const)[put(3, from?.me ? (from.me === 'w' ? 1 : 2) : 0)]
  const startFen = put(2, from && from.startFen !== START ? 1 : 0) ? text(from?.startFen) ?? '' : START
  const total = count(from?.moves.length)
  if (total > MAX_MOVES) throw new Error('game too long')

  const game = position(startFen)
  const moves: string[] = [], evals: Eval[] = []
  let last = 0
  for (let i = 0; i <= total; i++) {
    const given = from?.evals[i]
    const lines: Line[] = []
    const size = put(3, Math.min(2, given?.lines.length ?? 0))
    const over = size ? undefined : OVER[put(OVER.length, OVER.indexOf(given?.over))]
    for (let k = 0; k < size; k++) {
      const line = given?.lines[k]
      const isMate = put(2, line?.mate === undefined ? 0 : 1)
      const score = isMate ? signed(line?.mate) : last + signed((line?.cp ?? 0) - last)
      if (!isMate) last = score
      const board = copy(game)
      const length = put(KEEP[k] + 1, Math.min(KEEP[k], line?.pv.length ?? 0))
      const pv = Array.from({ length }, (_, n) => move(board, line?.pv[n]))
      lines.push(isMate ? { mate: score, pv } : { cp: score, pv })
    }
    last = lines[0]?.cp ?? last
    evals.push({ depth: over ? 0 : depth, lines, over })
    if (i === total) break
    // Players often choose one of the engine's two moves, which takes less room to say.
    const next = from?.moves[i]
    const suggested = lines.map((l) => l.pv[0])
    const pick = put(3, next && suggested.includes(next) ? suggested.indexOf(next) : 2)
    if (pick < 2) {
      quickPlay(game, suggested[pick])
      moves.push(suggested[pick])
    } else moves.push(move(game, next))
  }

  const seconds = from?.clocks.map((c) => c?.split(':').reduce((sum, part) => sum * 60 + Number(part), 0))
  const clocks: (string | undefined)[] = moves.map(() => undefined)
  if (put(2, seconds?.some((s) => s !== undefined) ? 1 : 0)) {
    const before = [0, 0]
    for (let i = 0; i < total; i++) {
      if (!put(2, seconds?.[i] === undefined ? 0 : 1)) continue
      before[i % 2] -= signed(before[i % 2] - (seconds?.[i] ?? 0))
      clocks[i] = clockText(before[i % 2])
    }
  }
  return {
    id, startFen, moves, clocks, me, depth, evals, savedAt: Date.now(),
    meta: { white, black, whiteElo, blackElo, result, date, timeControl, url },
  }
}

const two = (n: number) => String(n).padStart(2, '0')
const clockText = (s: number) =>
  `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`

/** Three characters that no longer match when part of a link gets lost on the way. */
function check(body: string): string {
  let sum = 7
  for (const c of body) sum = (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0
  return [0, 1, 2].map((i) => DIGITS[Math.floor(sum / 62 ** i) % 62]).join('')
}

/** The review as letters and digits. */
export function pack(review: SavedReview): string {
  const steps: [bigint, bigint][] = []
  code((size, value) => {
    if (!(value >= 0 && value < size)) throw new Error(`${value} doesn't fit in ${size}`)
    steps.push([BigInt(size), BigInt(value)])
    return value
  }, review)
  let all = 0n
  for (const [size, value] of steps.reverse()) all = all * size + value
  let body = ''
  for (; all; all /= 62n) body += DIGITS[Number(all % 62n)]
  return VERSION + check(body) + body
}

/** The review in a link, or null when the link is damaged. */
export function unpack(packed: string): SavedReview | null {
  const body = packed.slice(4)
  if (packed.length > 20_000 || packed[0] !== VERSION || packed.slice(1, 4) !== check(body)) return null
  try {
    let all = 0n
    for (const c of [...body].reverse()) all = all * 62n + BigInt(DIGITS.indexOf(c))
    return clean(code((size) => {
      const value = Number(all % BigInt(size))
      all /= BigInt(size)
      return value
    }))
  } catch {
    return null
  }
}

export const shareLink = (review: SavedReview) => `${location.origin}${location.pathname}#/shared/${pack(review)}`

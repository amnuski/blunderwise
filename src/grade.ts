import { Chess, type Move } from 'chess.js'
import { captureGain, sacrifice, threatens, type Offer } from './material'
import type { Eval, Game, Grade, Line, Side } from './types'

export interface GradedMove {
  ply: number
  move: Move
  /** The opponent's move just before this one. */
  prior?: Move
  side: Side
  grade: Grade
  /** Win chance given away, 0-100. */
  loss: number
  /** Mover's win chance in the evaluations before and after the move, 0-100. */
  before: number
  after: number
  /** The engine's choice, when it differs from the move played. */
  better?: Move
  /** Top engine choice and the runner-up, in the position before the move. */
  secondSan?: string
  offer?: Offer
  opening?: string
}

export interface Report {
  moves: GradedMove[]
  accuracy: Record<Side, number | null>
  counts: Record<Side, Partial<Record<Grade, number>>>
  opening?: string
}

/** Win chance for White, 0-100. Curve fitted by Lichess on real games. */
export function whiteChance(line: Line | undefined): number {
  if (!line) return 50
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (line.cp ?? 0))) - 1)
}

export function evalChance(e: Eval): number {
  if (e.over) return e.over === 'white' ? 100 : e.over === 'black' ? 0 : 50
  return whiteChance(e.lines[0])
}

const forSide = (chance: number, side: Side) => (side === 'w' ? chance : 100 - chance)

export const bookKey = (fen: string) => fen.split(' ').slice(0, 3).join(' ')

export function replay(startFen: string, uci: string[]): Move[] {
  const chess = new Chess(startFen)
  return uci.map((u) => playUci(chess, u))
}

export const playUci = (chess: Chess, uci: string): Move =>
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })

/** What a move gave away, from the evaluations before and after it. Chances are the mover's, 0-100. */
export function moveLoss(move: Pick<Move, 'color' | 'lan'>, prev: Eval, next: Eval) {
  const side = move.color
  const [top, second] = prev.lines
  const mates = next.over === (side === 'w' ? 'white' : 'black')
  const isTop = top?.pv[0] === move.lan || mates
  const before = forSide(evalChance(prev), side)
  const after = forSide(evalChance(next), side)
  const secondChance = second ? forSide(whiteChance(second), side) : before
  // The top move costs nothing by definition; any gap is just search noise.
  // For the runner-up we have two readings, and take the kinder one.
  const loss = isTop ? 0 : Math.max(0, Math.min(before - after,
    second?.pv[0] === move.lan ? before - secondChance : Infinity))
  return { mates, isTop, before, after, secondChance, loss }
}

export function gradeGame(
  game: Pick<Game, 'startFen' | 'moves'>,
  evals: Eval[],
  book: Record<string, string>,
): Report {
  const played = replay(game.startFen, game.moves)
  const moves: GradedMove[] = []
  let inBook = true
  let opening: string | undefined

  played.forEach((move, i) => {
    const side = move.color
    const prevEval = evals[i]
    const [top, second] = prevEval.lines
    const chess = new Chess(move.before)
    const legalCount = chess.moves().length

    const { mates, isTop, before, after, secondChance, loss } = moveLoss(move, prevEval, evals[i + 1])

    const name = book[bookKey(move.after)]
    inBook &&= name !== undefined
    if (inBook && name) opening = name

    const g: GradedMove = { ply: i + 1, move, prior: played[i - 1], side, grade: 'good', loss, before, after, opening }
    if (!isTop && top?.pv[0]) g.better = playUci(new Chess(move.before), top.pv[0])
    const secondMove = second?.pv[0] ? playUci(new Chess(move.before), second.pv[0]) : undefined
    g.secondSan = secondMove?.san

    const isBrilliant = () => {
      if (loss > 2 || after < 50 || secondChance > 97 || !secondMove) return false
      const offer = sacrifice(move)
      if (!offer) return false
      // If the obvious alternative also drops a piece, it was lost anyway.
      const alternative = isTop ? secondMove : g.better!
      if (sacrifice(alternative)) return false
      g.offer = offer
      return true
    }
    const last = played[i - 1]
    const isGreat = () =>
      isTop && !mates && legalCount > 2 && after >= 40 && before - secondChance >= 12 &&
      !(last?.captured && last.to === move.to) && // a plain recapture
      captureGain(move) <= 0 // simply taking something that hangs

    // Costs a little, but sets a threat or a sacrifice that only one, not obvious, reply answers.
    const isTricky = () => {
      if (loss < 2 || loss >= 10) return false
      const [answer, other] = evals[i + 1].lines
      if (!answer?.pv[0] || !other || Math.abs(whiteChance(answer) - whiteChance(other)) < 10) return false
      const reply = playUci(new Chess(move.after), answer.pv[0])
      if (reply.to === move.to || captureGain(reply) > 0) return false // simply taking something
      const offer = sacrifice(move)
      if (offer) g.offer = offer
      return !!offer || threatens(move)
    }

    const rivalError = moves[i - 1]
    const isMiss = () =>
      loss >= 10 && !!rivalError && rivalError.loss >= 10 &&
      after >= 100 - rivalError.before - 5

    if (inBook) g.grade = 'book'
    else if (legalCount === 1) g.grade = 'forced'
    else if (isBrilliant()) g.grade = 'brilliant'
    else if (isGreat()) g.grade = 'great'
    else if (isTop) g.grade = 'best'
    else if (loss < 2) g.grade = 'excellent'
    else if (isTricky()) g.grade = 'tricky'
    else if (loss < 5) g.grade = 'good'
    else if (loss < 10) g.grade = 'inaccuracy'
    else if (isMiss()) g.grade = 'miss'
    else if (loss < 20) g.grade = 'mistake'
    else g.grade = 'blunder'
    moves.push(g)
  })

  const counts: Report['counts'] = { w: {}, b: {} }
  for (const m of moves) counts[m.side][m.grade] = (counts[m.side][m.grade] ?? 0) + 1
  return { moves, counts, opening, accuracy: gameAccuracy(moves, evals) }
}

/** Accuracy alone. Grading a whole game takes up to a second, too long for a list of games. */
export const accuracyOf = (
  game: Pick<Game, 'startFen' | 'moves'>, evals: Eval[], played = replay(game.startFen, game.moves),
): Report['accuracy'] =>
  gameAccuracy(played.map((move, i) => (
    { side: move.color, loss: moveLoss(move, evals[i], evals[i + 1]).loss })), evals)

export const moveAccuracy = (loss: number) =>
  Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669))

/**
 * Lichess's published method: sharp phases of the game weigh more, and the
 * harmonic mean keeps one terrible move from vanishing in the average.
 */
function gameAccuracy(moves: Pick<GradedMove, 'side' | 'loss'>[], evals: Eval[]): Record<Side, number | null> {
  const chances = evals.map(evalChance)
  const size = Math.min(8, Math.max(2, Math.floor(moves.length / 10)))
  const weights = moves.map((_, i) => {
    const start = Math.max(0, Math.min(i + 2 - size, chances.length - size))
    const win = chances.slice(start, start + size)
    const mean = win.reduce((a, b) => a + b, 0) / win.length
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length)
    return Math.min(12, Math.max(0.5, sd))
  })
  const side = (s: Side) => {
    const own = moves.map((m, i) => ({ m, w: weights[i] })).filter(({ m }) => m.side === s)
    if (!own.length) return null
    const acc = own.map(({ m }) => moveAccuracy(m.loss))
    const totalW = own.reduce((a, { w }) => a + w, 0)
    const weighted = own.reduce((a, { w }, i) => a + w * acc[i], 0) / totalW
    const harmonic = acc.length / acc.reduce((a, x) => a + 1 / Math.max(x, 1), 0)
    return (weighted + harmonic) / 2
  }
  return { w: side('w'), b: side('b') }
}

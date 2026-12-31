import { Chess, type Move } from 'chess.js'
import { gameOver } from './engine'
import { consequence, explain, purpose, standing } from './explain'
import { evalChance, moveLoss, type GradedMove, type Report } from './grade'
import { GRADES } from './grades'
import { PIECE_NAME } from './material'
import type { Eval, Grade, SavedReview, Side } from './types'
import { compare, inside, prize, subject } from './why'

/** The moves worth another go: each cost at least a tenth of the winning chances. */
export const practiceMoves = (report: Report, side: Side): GradedMove[] =>
  report.moves.filter((m) => m.side === side && !!m.better && ['mistake', 'miss', 'blunder'].includes(m.grade))

/**
 * The numbers of the moves that may be worth another go, from the scores alone. Grading a whole game takes
 * far longer. A few of these turn out to be opening theory or the only legal move, but none is left out.
 */
export function costlyMoves({ startFen, moves, evals }: Pick<SavedReview, 'startFen' | 'moves' | 'evals'>, side: Side): number[] {
  const first = startFen.split(' ')[1] === side ? 0 : 1
  return moves.flatMap((lan, i) => (i % 2 === first && moveLoss({ color: side, lan }, evals[i], evals[i + 1]).loss >= 10 ? [i + 1] : []))
}

/** Grades an attempt on the same scale as the review. "good" or better counts as solved. */
export function judge(attempt: Move, prev: Eval, next: Eval): { grade: Grade; solved: boolean } {
  const { loss, isTop } = moveLoss(attempt, prev, next)
  const grade: Grade = isTop ? 'best' : loss < 2 ? 'excellent' : loss < 5 ? 'good'
    : loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder'
  return { grade, solved: isTop || loss < 5 }
}

export interface Exercise {
  g: GradedMove
  tries: number
  hinted: boolean
  result?: 'solved' | 'shown'
}

export const exercise = (g: GradedMove): Exercise => ({ g, tries: 0, hinted: false })
/** Found without a hint or being shown, however many tries it took. */
export const unaided = (e: Exercise) => e.result === 'solved' && !e.hinted

export function resultText(e: Exercise): string {
  if (!e.result) return ''
  if (e.result === 'shown') return 'Answer shown'
  if (e.hinted) return 'Solved with a hint'
  return e.tries > 1 ? `Solved in ${e.tries} tries` : 'Solved'
}

/** Where someone is with the position on the board. */
export interface Attempt {
  stage: 'ask' | 'checking' | 'wrong' | 'right' | 'shown' | 'done'
  /** Whether the hint is showing. */
  hint?: boolean
  /** The answer on the board, and what the engine makes of it. */
  attempt?: Move
  after?: Eval
  grade?: Grade
}

/** What the review already knows about an answer: the move from the game, or the engine's own first choice. */
export const knownResult = (attempt: Move, g: GradedMove, prev: Eval, next: Eval): Eval | undefined =>
  (attempt.lan === g.move.lan ? next : topResult(attempt, prev))
/** Where the engine's own first choice leads. */
export function topResult(attempt: Move, prev: Eval): Eval | undefined {
  const [top] = prev.lines
  if (attempt.lan === top?.pv[0]) {
    return { depth: prev.depth, lines: [{ ...top, pv: top.pv.slice(1) }], over: gameOver(new Chess(attempt.after)) }
  }
}

/** What the coach says. `prev` and `next` are the evaluations around the move from the game, `me` the reader's side. */
export function attemptText(a: Attempt, g: GradedMove, prev: Eval, next: Eval, me?: Side): string {
  const label = GRADES[g.grade].label.toLowerCase()
  const why = () => `Why ${g.move.san} was a ${label}: ${explain(g, prev, next, { me })}`
  switch (a.stage) {
    case 'ask':
      return a.hint
        ? `Hint: look at the ${PIECE_NAME[g.better!.piece]} on ${g.better!.from}.`
        : `${subject(g.side, me)} played ${g.move.san} here, a ${label}. Find something better.`
    case 'checking':
      return 'Checking your move…'
    case 'wrong': {
      if (a.attempt!.lan === g.move.lan) return "That's the move from the game. Look for something else."
      const chance = evalChance(a.after!)
      const at = consequence(a.attempt!, a.after!, me)
      if (at) return at
      const { lost } = compare(a.attempt!, a.after!.lines[0]?.pv ?? [], prev.lines[0].pv, g.prior)
      if (lost) return `Loses ${prize(lost)}.`
      return a.after!.over ? 'That ends the game in a draw.'
        : `It leaves ${inside(g.side, me)} ${standing(g.side === 'w' ? chance : 100 - chance)}. There is a better move.`
    }
    case 'right':
      return `${a.grade === 'best' ? "That's the best move." : `That works well. The engine's favourite is ${g.better!.san}.`} ${why()}`
    case 'shown':
      return `${purpose(g.better!, g.prior, prev.lines[0].pv.slice(1), g.before, me)} ${why()}`
    case 'done':
      return ''
  }
}

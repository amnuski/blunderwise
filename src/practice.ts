import { moveLoss, type GradedMove, type Report } from './grade'
import type { Eval, Grade, Side } from './types'
import type { Move } from 'chess.js'

/** The moves worth another go: each cost at least a tenth of the winning chances. */
export const practiceMoves = (report: Report, side: Side): GradedMove[] =>
  report.moves.filter((m) => m.side === side && !!m.better && ['mistake', 'miss', 'blunder'].includes(m.grade))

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

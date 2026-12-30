import { Chess } from 'chess.js'
import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => { (globalThis as { location?: unknown }).location = { host: 'test' } })
import { headline, highlight, shownGrades } from './card'
import type { GradedMove, Report } from './grade'
import type { Eval, Grade } from './types'

const meta = (result: string) => ({ white: 'Ann', black: 'Bob', result })

describe('the headline', () => {
  it('tells the result from the side of the card', () => {
    expect(headline(meta('1-0'), 'w')).toBe('Ann beat Bob')
    expect(headline(meta('1-0'), 'b')).toBe('Bob lost to Ann')
    expect(headline(meta('0-1'), 'b')).toBe('Bob beat Ann')
    expect(headline(meta('½-½'), 'w')).toBe('Ann drew with Bob')
    expect(headline(meta('*'), 'b')).toBe('Bob vs Ann')
  })
  it('keeps both names when they are long', () => {
    const text = headline({ white: 'A'.repeat(25), black: 'B'.repeat(25), result: '1-0' }, 'w')
    expect(text).toBe(`${'A'.repeat(17)}… beat ${'B'.repeat(17)}…`)
  })
})

describe('the list of grades', () => {
  it('leaves out what did not happen, and the plainest when there are too many', () => {
    expect(shownGrades({ book: 5, best: 0, forced: 2 })).toEqual(['book'])
    const all = shownGrades({ brilliant: 1, great: 1, tricky: 1, book: 1, best: 1, excellent: 1, good: 1, forced: 1, inaccuracy: 1, mistake: 1, miss: 1, blunder: 1 })
    expect(all).toEqual(['brilliant', 'great', 'tricky', 'best', 'mistake', 'miss', 'blunder'])
  })
})

describe('the move to show off', () => {
  /** White's moves of a game, with a grade each, and how much worse the second choice was in pawns. */
  const pick = (sans: string, grades: [Grade, number][]) => {
    const chess = new Chess()
    const evals: Eval[] = []
    const moves: GradedMove[] = []
    sans.split(' ').forEach((san, i) => {
      const [grade, gap] = grades[i] ?? ['good', 0]
      const move = chess.move(san)
      const sign = move.color === 'w' ? 1 : -1
      evals.push({ depth: 15, lines: [{ cp: 0, pv: [move.lan] }, { cp: -100 * gap * sign, pv: ['a1a1'] }] })
      moves.push({ ply: i + 1, move, prior: moves[i - 1]?.move, side: move.color, grade, loss: 0, before: 50, after: 50 })
    })
    evals.push({ depth: 15, lines: [{ cp: 0, pv: [] }] })
    return highlight({ moves } as Report, evals, 'w')?.move.san
  }
  it('prefers brilliant, then great, then mate', () => {
    expect(pick('e4 e5 Nf3 Nc6 Bc4', [['great', 9], ['good', 0], ['brilliant', 1], ['brilliant', 9], ['best', 9]])).toBe('Nf3')
    expect(pick('e4 e5 Nf3 Nc6 Bc4', [['great', 2], ['good', 0], ['great', 4]])).toBe('Nf3')
    expect(pick('e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#', [['best', 9]])).toBe('Qxf7#')
  })
  it('takes the hardest best move, but not a recapture or an easy choice', () => {
    expect(pick('e4 d5 exd5 Qxd5 Nc3', [['best', 1], ['good', 0], ['best', 2], ['good', 0], ['best', 1.5]])).toBe('exd5')
    expect(pick('e4 e5 Nf3 d6 d4 exd4 Nxd4', [['best', 1], ['good', 0], ['good', 0], ['good', 0], ['good', 0], ['good', 0], ['best', 9]])).toBe('e4')
    expect(pick('e4 e5 Nf3', [['best', 0.1], ['good', 0], ['best', 0.2]])).toBeUndefined()
  })
})

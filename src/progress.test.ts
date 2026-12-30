import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { gradeGame } from './grade'
import { advice, byDate, byOpening, change, gameStats, mySide, myNames, smooth, speedOf, timeShare, type GameStats } from './progress'
import { scale } from './progressview'
import type { Eval, SavedReview } from './types'

const game = (change: Partial<GameStats> = {}): GameStats => ({
  id: 'a', savedAt: 1, side: 'w', date: '2026.12.01', opponent: 'b', outcome: 'win', speed: 'Rapid', opening: 'Italian Game: Two Knights Defense',
  accuracy: 80, rating: 1500, mistakes: 0, blunders: 0, timed: true, rushed: 0, low: 0, ...change,
})
const games = (n: number, make: (i: number) => Partial<GameStats> = () => ({})) => Array.from({ length: n }, (_, i) => game({ id: `g${i}`, ...make(i) }))

/** A 24-move game in which the scores swing, so it has errors of every size on both sides. */
function review(): SavedReview {
  const chess = new Chess()
  const moves: string[] = []
  const evals: Eval[] = []
  const swings = [0, 30, 300, -200, -150, 400, 380, 60, 500, -500, 20, 200, 190, -90]
  for (let i = 0; i <= 24; i++) {
    const legal = chess.moves({ verbose: true })
    evals.push({ depth: 15, lines: [{ cp: swings[i % swings.length], pv: [legal[0].lan] }, { cp: 0, pv: [legal[1].lan] }] })
    if (i < 24) moves.push(chess.move(legal[(i * 7 + 3) % legal.length]).lan)
  }
  const clocks = moves.map((_, i) => `0${9 - Math.floor(i / 4)}:0${i % 2}`)
  return {
    id: 'r', savedAt: Date.UTC(2026, 11, 30), depth: 15, startFen: new Chess().fen(), moves, evals, clocks,
    meta: { white: 'Me', black: 'You', result: '0-1', timeControl: '600' },
  }
}

describe('numbers for one game', () => {
  it('counts exactly what the full review shows', () => {
    const r = review()
    const full = gradeGame(r, r.evals, {})
    for (const side of ['w', 'b'] as const) {
      const s = gameStats(r, side, {})!
      const c = full.counts[side]
      expect([s.accuracy, s.blunders, s.mistakes]).toEqual([full.accuracy[side], c.blunder ?? 0, (c.mistake ?? 0) + (c.miss ?? 0)])
    }
    expect((full.counts.w.blunder ?? 0) + (full.counts.b.blunder ?? 0)).toBeGreaterThan(0)
  })
  it('sees the game from the right side', () => {
    const r = review()
    expect(gameStats(r, 'w', {})).toMatchObject({ opponent: 'You', outcome: 'loss', speed: 'Rapid', date: '2026.12.30', timed: true })
    expect(gameStats(r, 'b', {})).toMatchObject({ opponent: 'Me', outcome: 'win' })
  })
  it('skips games too short to judge', () => {
    const r = review()
    expect(gameStats({ ...r, moves: r.moves.slice(0, 12), evals: r.evals.slice(0, 13) }, 'w', {})).toBeNull()
  })
  it('recognises the user in pasted games, and never guesses', () => {
    const known = { me: 'b', meta: { white: 'x', black: 'Imnuski', result: '' } } as SavedReview
    const names = myNames([known], [' Other ', ''])
    const side = (white: string, black: string) => mySide({ meta: { white, black, result: '' } }, names)
    expect([side('imnuski', 'z'), side('z', 'OTHER'), side('y', 'z'), side('imnuski', 'other')]).toEqual(['w', 'b', undefined, undefined])
  })
  it('names the speed as the two sites do', () => {
    expect(['60', '120+1', '180', '180+2', '600', '1/86400', undefined].map((c) => speedOf(c))).toEqual(['Bullet', 'Bullet', 'Blitz', 'Blitz', 'Rapid', 'Daily', 'Other'])
    expect([speedOf('300+5'), speedOf('300+5', 'https://lichess.org/abcd1234')]).toEqual(['Blitz', 'Rapid'])
  })
})

describe('progress over many games', () => {
  it('puts games in the order they were played', () => {
    const list = [game({ id: 'c', date: '2026.12.05' }), game({ id: 'b', savedAt: 5 }), game({ id: 'a', savedAt: 2 })]
    expect(list.sort(byDate).map((g) => g.id)).toEqual(['a', 'b', 'c'])
  })
  it('compares the latest games with those before, when there are enough', () => {
    expect(change([1, 2, 3, 4, 5])).toBeNull()
    expect(change([70, 70, 70, 80, 80, 80])).toEqual({ by: 10, games: 3 })
    expect(change(Array.from({ length: 50 }, (_, i) => i))).toEqual({ by: 10, games: 10 })
    expect(change([null, null, null, 1, 2, 3])).toBeNull()
    expect(smooth([10, 20, null, 30])).toEqual([10, 15, 15, 20])
  })
  it('groups openings by family', () => {
    const [first, second] = byOpening([game(), game({ opening: 'Italian Game: Evans Gambit', outcome: 'loss', accuracy: 70 }), game({ opening: undefined, outcome: 'draw' })])
    expect(first).toEqual({ name: 'Italian Game', games: 2, win: 1, draw: 0, loss: 1, accuracy: 75 })
    expect(second.name).toBe('Unusual opening')
  })
  it('leaves games without clocks out of the time figures', () => {
    expect(timeShare([game({ mistakes: 3, blunders: 1, rushed: 2, low: 1 }), game({ timed: false, mistakes: 9 })]))
      .toEqual({ games: 1, errors: 4, rushed: 2, low: 1, other: 1 })
  })
  it('gives one piece of advice that fits the numbers', () => {
    expect(advice(games(5))).toBe('Review 1 more game and I can tell you how your play is changing.')
    expect(advice(games(6))).toMatch(/^Your accuracy is steady over your last 3 games\. Blunders are rare/)
    expect(advice(games(6, (i) => ({ accuracy: i < 3 ? 70 : 80, blunders: 2 })))).toMatch(/^Your accuracy is up 10 points .* You blunder 2\.0 times a game/)
    expect(advice(games(6, () => ({ mistakes: 2, rushed: 1 })))).toContain('50% of your mistakes are played in a hurry')
    expect(advice(games(6, () => ({ mistakes: 2, low: 1 })))).toContain('come when time is nearly out')
    expect(advice(games(9, (i) => (i % 3 ? {} : { opening: 'Pirc Defense', accuracy: 60 })))).toContain('The Pirc Defense as White is your weakest opening, at 60%')
  })
  it('picks round numbers for the charts', () => {
    expect(scale([71, 97], [0, 100])).toEqual([70, 80, 90, 100])
    expect(scale([80, 80], [0, 100])).toEqual([80, 81])
    expect(scale([100, 100], [0, 100])).toEqual([99, 100])
    expect(scale([0, 9], [0, 999])).toEqual([0, 5, 10])
  })
})

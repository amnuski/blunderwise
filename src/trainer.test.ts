import { Chess } from 'chess.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gradeGame } from './grade'
import { attemptText, costlyMoves, exercise, practiceMoves } from './practice'
import { dayNumber, dueCount, GAPS, pickRound, remember, ROUND, taskKey } from './trainer'
import type { Eval, SavedReview } from './types'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k),
})
vi.mock('./book', () => ({ openings: async () => ({}) }))

/** A game in which White goes wrong on every move. `seed` changes the moves, so games differ. */
function review(id: string, seed: number, savedAt: number, length = 24): SavedReview {
  const chess = new Chess()
  const moves: string[] = []
  const evals: Eval[] = []
  for (let i = 0; i <= length; i++) {
    const legal = chess.moves({ verbose: true })
    evals.push({ depth: 15, lines: [{ cp: i % 2 ? -400 : 0, pv: [legal[0].lan] }, { cp: 0, pv: [legal[1].lan] }] })
    if (i < length) moves.push(chess.move(legal[2 + ((i * 7 + seed * 5) % (legal.length - 2))]).lan)
  }
  return { id, savedAt, depth: 15, startFen: new Chess().fen(), moves, evals, clocks: moves.map(() => undefined), me: 'w', meta: { white: 'Me', black: `Rival ${id}`, result: '0-1' } }
}
const save = (...list: SavedReview[]) => kept.set('blunderwise:reviews', JSON.stringify(list))
const solved = (t: { g: Parameters<typeof exercise>[0] }, tries = 1) => ({ ...exercise(t.g), tries, result: 'solved' as const })

beforeEach(() => { kept.clear(); vi.useRealTimers() })

describe('picking positions', () => {
  it('mixes games, never repeats a position, and only takes your own mistakes', async () => {
    save(review('a', 1, 4), review('b', 2, 3), review('c', 3, 2), review('d', 4, 1))
    const round = await pickRound()
    expect(round.tasks).toHaveLength(ROUND)
    expect(round.more).toBe(true)
    expect(new Set(round.tasks.map((t) => t.key)).size).toBe(ROUND)
    expect(new Set(round.tasks.slice(0, 4).map((t) => t.review.id)).size).toBe(4)
    expect(round.tasks.every((t) => t.g.side === 'w' && t.g.better)).toBe(true)
  })
  it('counts the same position in two games once', async () => {
    save(review('a', 1, 2, 6), review('b', 1, 1, 6))
    const { tasks, more } = await pickRound()
    expect(tasks.map((t) => t.review.id)).toEqual(['a', 'a', 'a'])
    expect(more).toBe(false)
  })
  it('has nothing without reviews, or without knowing who you are', async () => {
    expect(await pickRound()).toMatchObject({ tasks: [], games: 0, nextIn: undefined })
    save({ ...review('a', 1, 1), me: undefined })
    expect(await pickRound()).toMatchObject({ tasks: [], games: 1, nextIn: undefined })
  })
})

describe('coming back', () => {
  it('waits longer each time a position is found at once, and starts over when it goes wrong', async () => {
    save(review('a', 1, 1))
    const [task] = (await pickRound()).tasks
    expect([1, 2, 3, 4, 5].map(() => remember(task, solved(task)))).toEqual([3, 7, 21, 60, 60])
    expect(remember(task, { ...exercise(task.g), result: 'shown' })).toBe(1)
    expect(remember(task, solved(task))).toBe(3)
    expect(remember(task, solved(task, 2))).toBe(GAPS[0])
    expect(remember(task, { ...solved(task), hinted: true })).toBe(GAPS[0])
  })
  it('shows due positions first on their day, and not before', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 30, 22), toFake: ['Date'] })
    save(review('a', 1, 2, 6), review('b', 2, 1))
    const first = (await pickRound()).tasks
    const hard = first.find((t) => t.review.id === 'b')!
    remember(hard, { ...exercise(hard.g), result: 'shown' })
    expect(dueCount()).toBe(0)
    expect((await pickRound()).tasks.some((t) => t.key === hard.key)).toBe(false)
    vi.setSystemTime(new Date(2026, 11, 31, 0, 5)) // just after midnight is already the next day
    expect(dueCount()).toBe(1)
    expect((await pickRound()).tasks[0].key).toBe(hard.key)
  })
  it('brings back due positions from a game with nothing new left', async () => {
    save(review('a', 1, 1, 6))
    const { tasks } = await pickRound()
    kept.set('blunderwise:practice', JSON.stringify(Object.fromEntries(tasks.map((t) => [t.key, ['a', t.g.ply, 1, dayNumber()]]))))
    expect(dueCount()).toBe(tasks.length)
    expect((await pickRound()).tasks.map((t) => t.key).sort()).toEqual(tasks.map((t) => t.key).sort())
  })
  it('never passes over a move that is worth practising', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = review('a', seed, 1)
      for (const side of ['w', 'b'] as const) {
        const plies = practiceMoves(gradeGame(r, r.evals, {}), side).map((g) => g.ply)
        expect(costlyMoves(r, side)).toEqual(expect.arrayContaining(plies))
        if (side === 'w') expect(plies.length).toBeGreaterThan(5)
      }
    }
  })
  it('says when the next one comes once everything is practised', async () => {
    save(review('a', 1, 1, 6))
    for (const t of (await pickRound()).tasks) remember(t, solved(t))
    expect(await pickRound()).toMatchObject({ tasks: [], more: false, nextIn: 3 })
  })
  it('forgets positions a deeper review no longer calls mistakes, and ignores deleted reviews', async () => {
    const r = review('a', 1, 1, 6)
    save(r)
    kept.set('blunderwise:practice', JSON.stringify({ gone: ['a', 1, 0, dayNumber() - 1], other: ['deleted', 1, 0, dayNumber() - 1] }))
    expect(dueCount()).toBe(1)
    await pickRound()
    expect(dueCount()).toBe(0)
    expect(JSON.parse(kept.get('blunderwise:practice')!)).toHaveProperty('other') // comes back with the review
  })
  it('leaves out a damaged review and still offers the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    save({ ...review('bad', 1, 2), moves: ['e2e5'] }, review('b', 2, 1))
    expect((await pickRound()).tasks.every((t) => t.review.id === 'b')).toBe(true)
  })
  it('works when what was stored is damaged', async () => {
    save(review('a', 1, 1))
    kept.set('blunderwise:practice', '{oops')
    expect((await pickRound()).tasks).toHaveLength(ROUND)
  })
})

describe('words', () => {
  it('names the mistake when the board shows another move, so the reply makes sense', () => {
    // 1. Ba3 lets Black take the bishop; the answer is another move, after which a3 is empty.
    const startFen = '4k3/8/8/2b5/8/8/8/2B1K3 w - - 0 1'
    const evals: Eval[] = [
      { depth: 15, lines: [{ cp: 0, pv: ['c1d2'] }, { cp: -10, pv: ['c1f4'] }] },
      { depth: 15, lines: [{ cp: -500, pv: ['c5a3'] }] },
    ]
    const [g] = gradeGame({ startFen, moves: ['c1a3'] }, evals, {}).moves
    const text = attemptText({ stage: 'right', grade: 'best' }, g, evals[0], evals[1], 'w')
    expect(text).toBe("That's the best move. Why Ba3 was a blunder: Loses your bishop on a3.")
    expect(taskKey(g)).toBeTruthy()
  })
})

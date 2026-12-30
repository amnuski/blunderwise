import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportReviews, importReviews } from './backup'
import { reviews, saveReview } from './store'
import type { SavedReview } from './types'

function storage(room = 5_000_000) {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem(k: string, v: string) {
      if (k.length + v.length > room) throw new DOMException('full', 'QuotaExceededError')
      data.set(k, v)
    },
  }
}
const newDevice = (room?: number) => vi.stubGlobal('localStorage', storage(room))
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const at = (cp: number, ...pv: string[]) => ({ depth: 15, lines: [{ cp, pv }] })
const review = (n: number, change: Partial<SavedReview> = {}): SavedReview => ({
  id: `r${n}`, savedAt: n, depth: 15, startFen: START, moves: ['e2e4', 'e7e5'], clocks: ['9:58', undefined], me: 'w',
  evals: [at(30, 'e2e4'), at(25, 'e7e5'), at(28, 'g1f3', 'b8c6')],
  meta: { white: 'a', black: 'b', result: '1-0', url: 'https://www.chess.com/game/1' }, ...change,
})
const file = (...list: unknown[]) => JSON.stringify({ app: 'blunderwise', version: 1, reviews: list })
const ids = () => reviews().map((r) => r.id)
const none = { added: 0, deeper: 0, already: 0, noRoom: 0, damaged: 0 }

beforeEach(() => newDevice())

describe('export and import', () => {
  it('brings every review to another device unchanged', () => {
    const list = [3, 2, 1].map((n) => review(n))
    list.forEach(saveReview)
    const saved = exportReviews()
    newDevice()
    expect(importReviews(saved)).toEqual({ ...none, added: 3 })
    expect(JSON.parse(JSON.stringify(reviews()))).toEqual(JSON.parse(saved).reviews)
    expect(reviews()).toHaveLength(3)
    expect(importReviews(saved)).toEqual({ ...none, already: 3 })
  })
  it('adds to what is here, newest first, and keeps the deeper review of the same game', () => {
    ;[review(1), review(3, { depth: 18 }), review(5)].forEach(saveReview)
    expect(importReviews(file(review(1, { depth: 18, me: undefined }), review(3), review(4)))).toEqual({ ...none, added: 1, deeper: 1, already: 1 })
    expect(ids()).toEqual(['r5', 'r4', 'r3', 'r1'])
    expect(reviews().map((r) => r.depth)).toEqual([15, 15, 18, 18])
    expect(reviews()[3].me).toBe('w')
  })
  it('counts a game listed twice in the file once', () => {
    expect(importReviews(file(review(1), review(1, { depth: 18 })))).toEqual({ ...none, added: 1, already: 1 })
    expect(reviews()[0].depth).toBe(18)
  })
  it('takes the newest that fit when space runs out, and loses nothing that was here', () => {
    const size = JSON.stringify(review(1)).length + 1
    for (const room of [1, 2, 3, 4, 6, 7, 8]) {
      newDevice(size * room + 100)
      saveReview(review(1))
      const incoming = [2, 3, 4, 5, 6, 7, 8].map((n) => review(n))
      expect(importReviews(file(...incoming))).toEqual({ ...none, added: room - 1, noRoom: 8 - room })
      expect(ids()).toEqual([...[8, 7, 6, 5, 4, 3, 2].slice(0, room - 1), 1].map((n) => `r${n}`))
    }
  })
  it('refuses other files and leaves saved reviews alone', () => {
    saveReview(review(1))
    for (const text of ['', '1. e4 e5', 'null', '[]', '{}', '{"app":"other","reviews":[]}', '{"app":"blunderwise"}', exportReviews().slice(0, -5)])
      expect(importReviews(text)).toBeNull()
    expect(ids()).toEqual(['r1'])
  })
  it('leaves out damaged reviews and unsafe links', () => {
    const bad = [
      null, 5, {}, review(2, { id: '../x' }), review(2, { moves: ['e2e5', 'e7e5'] }), review(2, { moves: [] }),
      review(2, { evals: [] }), review(2, { savedAt: 'x' as any }), review(2, { startFen: 'nonsense' }), review(2, { meta: null as any }),
      review(2, { evals: [at(30, 'e2e4'), { depth: 15, lines: [] }, at(28, 'g1f3')] }),
      review(2, { evals: [at(30, 'e2e4'), at(NaN, 'e7e5'), at(28, 'g1f3')] }),
    ]
    const linked = review(1, { meta: { white: 'a', black: 'b', result: '', url: 'javascript:alert(1)' } })
    expect(importReviews(file(...bad, linked))).toEqual({ ...none, added: 1, damaged: bad.length })
    expect(reviews()[0].meta.url).toBeUndefined()
  })
})

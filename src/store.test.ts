import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteOldest, deleteReview, reviews, saveReview, spaceUsed } from './store'
import type { SavedReview } from './types'

/** A stand-in for the browser's storage that runs out of room like the real one. */
function storage(room: number) {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem(k: string, v: string) {
      if (k.length + v.length > room) throw new DOMException('full', 'QuotaExceededError')
      data.set(k, v)
    },
  }
}
const review = (n: number) => ({
  id: `r${n}`, savedAt: n, depth: 15, moves: [], clocks: [], evals: [], startFen: '', meta: { white: 'a', black: 'b', result: '' },
}) as SavedReview
const ids = () => reviews().map((r) => r.id)

beforeEach(() => vi.stubGlobal('localStorage', storage(1_000_000)))

describe('saved reviews', () => {
  it('keeps far more than sixty, newest first', () => {
    for (let n = 1; n <= 200; n++) expect(saveReview(review(n))).toBe(true)
    expect(reviews()).toHaveLength(200)
    expect(ids().slice(0, 2)).toEqual(['r200', 'r199'])
  })
  it('never deletes anything to make room', () => {
    vi.stubGlobal('localStorage', storage(1000))
    let n = 1
    while (saveReview(review(n))) n++
    expect(n).toBeGreaterThan(3)
    expect(ids()).toHaveLength(n - 1)
    expect(ids()).toContain('r1')
    expect(ids()).not.toContain(`r${n}`)
    // Room is made only when asked, from the oldest end.
    expect(deleteOldest(2)).toBe(true)
    expect(saveReview(review(n))).toBe(true)
    expect(ids()).not.toContain('r1')
    expect(ids()[0]).toBe(`r${n}`)
  })
  it('deletes one review and puts it back where it was', () => {
    ;[1, 2, 3].forEach((n) => saveReview(review(n)))
    deleteReview('r2')
    expect(ids()).toEqual(['r3', 'r1'])
    saveReview(review(2))
    expect(ids()).toEqual(['r3', 'r2', 'r1'])
  })
  it('replaces a review of the same game instead of adding another', () => {
    saveReview(review(1))
    saveReview({ ...review(1), depth: 18, savedAt: 9 })
    expect(reviews()).toHaveLength(1)
    expect(reviews()[0].depth).toBe(18)
  })
  it('measures space and copes with storage being switched off', () => {
    expect(spaceUsed()).toBe(0)
    saveReview(review(1))
    expect(spaceUsed()).toBeGreaterThan(0)
    vi.stubGlobal('localStorage', { get length() { throw new Error('denied') }, getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } })
    expect([saveReview(review(1)), spaceUsed(), reviews()]).toEqual([false, 0, []])
  })
})

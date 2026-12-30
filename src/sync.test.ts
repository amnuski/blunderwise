import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteReview, loadSync, mergeReviews, reviews, saveReview, saveSync } from './store'
import { syncWith, type Cloud, type Entry } from './sync'
import type { SavedReview } from './types'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const at = (cp: number, move: string) => ({ depth: 15, lines: [{ cp, pv: [move] }] })
const review = (n: number, depth = 15): SavedReview => ({
  id: `r${n}`, savedAt: n, depth, startFen: START, moves: ['e2e4'], clocks: [undefined], me: 'w',
  evals: [at(30, 'e2e4'), at(25, 'e7e5')], meta: { white: 'a', black: 'b', result: '' },
})
const ids = () => reviews().map((r) => r.id)

/** A browser's storage. `use` makes it the current device. */
function device(room = 5_000_000) {
  const data = new Map<string, string>()
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => { data.delete(k) },
    setItem(k: string, v: string) {
      const others = [...data].reduce((sum, [key, value]) => sum + (key === k ? 0 : value.length), 0)
      if (others + v.length > room) throw new DOMException('full', 'QuotaExceededError')
      data.set(k, v)
    },
  }
  return { use: () => vi.stubGlobal('localStorage', storage) }
}

/** Stands in for the online database, with a clock that ticks once per batch, as the real one does. */
function online() {
  const docs = new Map<string, Entry & { updated: number }>()
  const count = { read: 0, written: 0 }
  let clock = 0
  const cloud = (uid = 'me'): Cloud => ({
    uid,
    async *changes(cursor) {
      const all = [...docs.values()].filter((d) => d.updated > Number(cursor ?? 0)).sort((a, b) => a.updated - b.updated || (a.id < b.id ? -1 : 1))
      for (let i = 0; i < all.length; i += 25) {
        const entries = all.slice(i, i + 25)
        count.read += entries.length
        yield { entries: structuredClone(entries), cursor: String(entries.at(-1)!.updated) }
      }
    },
    async write(entries) {
      clock++
      count.written += entries.length
      for (const e of entries) docs.set(e.id, { ...e, updated: clock })
    },
  })
  return { docs, count, cloud }
}

let net: ReturnType<typeof online>, pc: ReturnType<typeof device>, phone: ReturnType<typeof device>
const syncOn = async (d: ReturnType<typeof device>) => { d.use(); return syncWith(net.cloud()) }
beforeEach(() => { net = online(); pc = device(); phone = device() })

describe('syncing', () => {
  it('brings both devices together, whichever had the reviews', async () => {
    pc.use(); [1, 2, 3].forEach((n) => saveReview(review(n)))
    phone.use(); [3, 4].forEach((n) => saveReview(review(n)))
    await syncOn(pc); await syncOn(phone); await syncOn(pc)
    expect(ids()).toEqual(['r4', 'r3', 'r2', 'r1'])
    phone.use()
    expect(ids()).toEqual(['r4', 'r3', 'r2', 'r1'])
    expect(reviews()[3]).toMatchObject({ savedAt: 1, me: 'w', moves: ['e2e4'], depth: 15 })
  })
  it('handles many reviews and then settles down', async () => {
    pc.use(); for (let n = 1; n <= 130; n++) saveReview(review(n))
    await syncOn(pc); await syncOn(phone)
    expect(reviews()).toHaveLength(130)
    for (const d of [pc, phone, pc, phone]) await syncOn(d)
    const before = { ...net.count }
    for (const d of [pc, phone, pc]) await syncOn(d)
    expect(net.count).toEqual(before)
  })
  it('deletes on every device, and only what was deleted', async () => {
    pc.use(); [1, 2, 3].forEach((n) => saveReview(review(n)))
    await syncOn(pc); await syncOn(phone)
    deleteReview('r2')
    await syncOn(phone); await syncOn(pc)
    expect(ids()).toEqual(['r3', 'r1'])
    const tablet = device()
    await syncOn(tablet)
    expect(ids()).toEqual(['r3', 'r1'])
  })
  it('brings back a review after Undo, before or after the deletion went online', async () => {
    pc.use(); saveReview(review(1)); await syncOn(pc); await syncOn(phone)
    pc.use(); deleteReview('r1'); saveReview(review(1)); await syncOn(pc)
    expect(net.docs.get('r1')!.deleted).toBeUndefined()
    deleteReview('r1'); await syncOn(pc); saveReview(review(1)); await syncOn(pc); await syncOn(phone)
    expect(ids()).toEqual(['r1'])
    pc.use(); deleteReview('r1'); await syncOn(pc); mergeReviews([review(1)]); await syncOn(pc)
    expect(net.docs.get('r1')!.deleted).toBeUndefined()
  })
  it('keeps the deeper review everywhere', async () => {
    pc.use(); saveReview(review(1)); await syncOn(pc)
    phone.use(); saveReview(review(1, 18)); await syncOn(phone); await syncOn(pc)
    expect(reviews()[0].depth).toBe(18)
    pc.use(); saveReview(review(2)); await syncOn(pc); await syncOn(phone)
    pc.use(); saveReview(review(2, 18)); await syncOn(pc); await syncOn(phone)
    expect(reviews().map((r) => r.depth)).toEqual([18, 18])
  })
  it('keeps a game reviewed again, deeper, while another device deleted it', async () => {
    pc.use(); saveReview(review(1)); await syncOn(pc); await syncOn(phone)
    deleteReview('r1'); await syncOn(phone)
    pc.use(); saveReview(review(1, 18)); await syncOn(pc); await syncOn(phone)
    expect(reviews().map((r) => r.depth)).toEqual([18])
  })
  it('never deletes online when this browser loses its reviews', async () => {
    pc.use(); [1, 2].forEach((n) => saveReview(review(n)))
    await syncOn(pc)
    localStorage.setItem('blunderwise:reviews', 'broken')
    await syncOn(pc)
    expect([...net.docs.values()].some((d) => d.deleted)).toBe(false)
  })
  it('says how many had no room and gets them once there is', async () => {
    pc.use(); for (let n = 1; n <= 20; n++) saveReview(review(n))
    await syncOn(pc)
    const size = JSON.stringify(review(10)).length
    const small = device(size * 12)
    const missing = await syncOn(small)
    expect(missing).toBeGreaterThan(5)
    expect(reviews()).toHaveLength(20 - missing)
    expect([...net.docs.values()].some((d) => d.deleted)).toBe(false)
    const gone = ids().slice(0, 4)
    gone.forEach(deleteReview)
    expect(await syncOn(small)).toBe(missing - 4)
    await syncOn(pc)
    expect(reviews()).toHaveLength(16)
  })
  it('carries on after the connection drops halfway', async () => {
    pc.use(); for (let n = 1; n <= 60; n++) saveReview(review(n))
    const flaky = net.cloud(), write = flaky.write
    let left = 1
    flaky.write = async (e) => { if (!left--) throw new Error('network'); return write(e) }
    await expect(syncWith(flaky)).rejects.toThrow('network')
    expect(net.docs.size).toBe(25)
    await syncOn(pc)
    expect([net.docs.size, net.count.written]).toEqual([60, 60])
  })
  it('notices reviews saved and deleted while it runs', async () => {
    pc.use(); saveReview(review(1)); saveReview(review(2))
    const slow = net.cloud(), write = slow.write
    slow.write = async (e) => { deleteReview('r1'); saveReview(review(3)); return write(e) }
    await syncWith(slow)
    await syncOn(pc); await syncOn(phone)
    expect(ids()).toEqual(['r3', 'r2'])
  })
  it('stops quietly after signing out, and starts afresh with another account', async () => {
    pc.use(); saveReview(review(1))
    const leaving = net.cloud(), write = leaving.write
    leaving.write = async (e) => { await write(e); saveSync(null) }
    await expect(syncWith(leaving)).rejects.toThrow('stopped')
    expect([loadSync(), ids()]).toEqual([null, ['r1']])
    await syncOn(pc)
    net = online()
    await syncWith(net.cloud('other'))
    expect([net.docs.size, loadSync()!.uid]).toEqual([1, 'other'])
  })
  it('skips an entry it cannot read', async () => {
    net.docs.set('bad', { id: 'bad', depth: 15, savedAt: 1, packed: '1xyzbroken', updated: 1 })
    expect(await syncOn(pc)).toBe(0)
    expect(ids()).toEqual([])
  })
  it('remembers nothing about syncing when signed out', () => {
    pc.use(); saveReview(review(1)); deleteReview('r1')
    expect(loadSync()).toBeNull()
  })
})

import type { Game, SavedReview } from './types'

const REVIEWS = 'blunderwise:reviews'
const PREFS = 'blunderwise:prefs'
const PENDING = 'blunderwise:pending'
const SYNC = 'blunderwise:sync'

export interface Prefs {
  tab: 'chesscom' | 'lichess' | 'pgn'
  chesscom: string
  lichess: string
  depth: number
  theme?: 'light' | 'dark'
  /** Colours of the result card; dark until chosen. */
  cardTheme?: 'light' | 'dark'
  sounds: boolean
  voice: boolean
  /** Speed of the voice and of auto-play. */
  speed: number
  /** Chosen voice; without one, the best female English voice is used. */
  voiceName?: string
}

function read<T>(storage: Storage, key: string, fallback: T): T {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}

export const reviews = (): SavedReview[] => read(localStorage, REVIEWS, [])
export const findReview = (id: string) => reviews().find((r) => r.id === id)

function write(list: SavedReview[]): boolean {
  try {
    localStorage.setItem(REVIEWS, JSON.stringify(list))
    return true
  } catch {
    return false // out of room, or storage is switched off; what was saved before is untouched
  }
}

/** What this device knows about the online copy. Only there when signed in. */
export interface SyncState {
  uid: string
  /** Time of the last change seen online. */
  cursor?: string
  /** Depth of each review online, as far as this device knows. */
  known: Record<string, number>
  /** Deleted here, but not online yet. */
  gone: string[]
  fullAt: number
  syncedAt: number
}
export const loadSync = () => read<SyncState | null>(localStorage, SYNC, null)
export function saveSync(state: SyncState | null): boolean {
  try {
    if (state) localStorage.setItem(SYNC, JSON.stringify(state))
    else localStorage.removeItem(SYNC)
    return true
  } catch {
    return false
  }
}

let tellSync = () => {}
/** Calls back when the user saves, imports or deletes reviews, but not when syncing does. */
export const watchReviews = (f: () => void) => { tellSync = f }
const deletedHere = (ids: string[], deleted: boolean) => {
  const state = loadSync()
  if (state) {
    const others = state.gone.filter((id) => !ids.includes(id))
    saveSync({ ...state, gone: deleted ? [...others, ...ids] : others })
  }
  tellSync()
}

/** Keeps the list newest first. Never removes other reviews: when there is no room it returns false. */
export function saveReview(review: SavedReview): boolean {
  const list = [...reviews().filter((r) => r.id !== review.id), review]
  if (!write(list.sort((a, b) => b.savedAt - a.savedAt))) return false
  deletedHere([review.id], false)
  return true
}

export interface Merged { added: number; deeper: number; already: number; noRoom: number }

/**
 * Adds reviews from another device. Nothing saved here is lost: a game that is in both places keeps
 * its deeper review, and when space runs out the oldest newcomers are left out.
 */
export function mergeReviews(incoming: SavedReview[], syncing = false): Merged {
  const here = new Map(reviews().map((r) => [r.id, r]))
  const fresh = new Map<string, SavedReview>()
  for (const r of incoming) {
    const best = fresh.get(r.id) ?? here.get(r.id)
    if (!best || r.depth > best.depth) fresh.set(r.id, { ...r, me: r.me ?? best?.me })
  }
  const queue = [...fresh.values()].sort((a, b) => b.savedAt - a.savedAt)
  const save = (count: number) => {
    const list = new Map(here)
    for (const r of queue.slice(0, count)) list.set(r.id, r)
    return write([...list.values()].sort((a, b) => b.savedAt - a.savedAt))
  }
  // Usually everything fits. Otherwise home in on how many do; the last one that worked stays saved.
  let fits = 0
  for (let tooMany = queue.length + 1, tryNow = queue.length; tooMany - fits > 1; tryNow = (fits + tooMany) >> 1) {
    if (save(tryNow)) fits = tryNow
    else tooMany = tryNow
  }
  if (fits && !syncing) deletedHere(queue.slice(0, fits).map((r) => r.id), false)
  const deeper = queue.slice(0, fits).filter((r) => here.has(r.id)).length
  return { added: fits - deeper, deeper, already: incoming.length - queue.length, noRoom: queue.length - fits }
}

export const removeReviews = (ids: string[]): boolean => write(reviews().filter((r) => !ids.includes(r.id)))
export function deleteReview(id: string): boolean {
  if (!removeReviews([id])) return false
  deletedHere([id], true)
  return true
}
export function deleteOldest(count: number): boolean {
  const ids = reviews().slice(-count).map((r) => r.id)
  if (!removeReviews(ids)) return false
  deletedHere(ids, true)
  return true
}

/** Browsers give a site about 5 million characters. A rough guide: the real limit varies. */
const ROOM = 5_000_000

/** Share of the browser's space in use, 0 to 1. */
export function spaceUsed(): number {
  try {
    let used = 0
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!
      used += key.length + (localStorage.getItem(key)?.length ?? 0)
    }
    return Math.min(1, used / ROOM)
  } catch {
    return 0
  }
}

/** Asks the browser not to clear saved reviews by itself when the device runs low on space. */
export const keepSafe = () => void navigator.storage?.persist?.().catch(() => {})

export const prefs = (): Prefs =>
  ({ tab: 'chesscom', chesscom: '', lichess: '', depth: 15, sounds: true, voice: true, speed: 1, ...read(localStorage, PREFS, {}) })

export function setPrefs(change: Partial<Prefs>) {
  try {
    localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...change }))
  } catch { /* preferences are a convenience; the site works without them */ }
}

/** The game being analysed, kept so that a refresh doesn't lose it. */
export const pending = (id: string) => {
  const game = read<Game | null>(sessionStorage, PENDING, null)
  return game?.id === id ? game : null
}
export const setPending = (game: Game) => {
  try {
    sessionStorage.setItem(PENDING, JSON.stringify(game))
  } catch { /* only affects refreshing mid-analysis */ }
}

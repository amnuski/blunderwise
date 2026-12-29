import type { Game, SavedReview } from './types'

const REVIEWS = 'blunderwise:reviews'
const PREFS = 'blunderwise:prefs'
const PENDING = 'blunderwise:pending'

export interface Prefs {
  tab: 'chesscom' | 'lichess' | 'pgn'
  chesscom: string
  lichess: string
  depth: number
  theme?: 'light' | 'dark'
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

/** Keeps the list newest first. Never removes other reviews: when there is no room it returns false. */
export function saveReview(review: SavedReview): boolean {
  const list = [...reviews().filter((r) => r.id !== review.id), review]
  return write(list.sort((a, b) => b.savedAt - a.savedAt))
}

export const deleteReview = (id: string): boolean => write(reviews().filter((r) => r.id !== id))
export const deleteOldest = (count: number): boolean => write(reviews().slice(0, -count))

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

import type { Game, SavedReview } from './types'

const REVIEWS = 'blunderwise:reviews'
const PREFS = 'blunderwise:prefs'
const PENDING = 'blunderwise:pending'
const LIMIT = 60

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

/** Newest first. Drops the oldest reviews if the browser runs out of room. */
export function saveReview(review: SavedReview): boolean {
  let list = [review, ...reviews().filter((r) => r.id !== review.id)].slice(0, LIMIT)
  while (list.length) {
    try {
      localStorage.setItem(REVIEWS, JSON.stringify(list))
      return true
    } catch {
      list = list.slice(0, Math.floor(list.length / 2))
    }
  }
  return false
}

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

import { openings } from './book'
import { gradeGame, type GradedMove } from './grade'
import { costlyMoves, practiceMoves, type Exercise, unaided } from './practice'
import { mySide, myNames } from './progress'
import { hash } from './sources'
import { prefs, reviews } from './store'
import type { SavedReview, Side } from './types'

// Practising mistakes from all saved games. What was practised, and when it should come back, is kept on this device.

const KEY = 'blunderwise:practice'
export const ROUND = 10
/** Days until a position comes back: the first for one that went wrong, the next each time it's found again. */
export const GAPS = [1, 3, 7, 21, 60]

/** A position that was practised: the review and move it came from, how often it was found in a row, and the day it's due. */
type Memory = [id: string, ply: number, step: number, due: number]
type Memories = Record<string, Memory>

export interface Task {
  review: SavedReview
  side: Side
  g: GradedMove
  key: string
}

/** Counts the days on the user's own calendar. */
export const dayNumber = (now = new Date()) => Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000)

/** The same position is one thing to learn, whichever game it was in. The move counters don't matter. */
export const positionKey = (fen: string) => hash(fen.split(' ').slice(0, 4).join(' '))
export const taskKey = (g: GradedMove) => positionKey(g.move.before)
/** How far along a position is after an answer. Only finding it at once counts as knowing it. */
export const nextStep = (step: number | undefined, known: boolean) => (known ? Math.min((step ?? 0) + 1, GAPS.length - 1) : 0)

function load(): Memories {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

function store(all: Memories) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no room: practising still works, but the position counts as new next time */ }
}

/** How many practised positions are due again. Those from deleted reviews don't count. */
export function dueCount(): number {
  const here = new Set(reviews().map((r) => r.id))
  const today = dayNumber()
  return Object.values(load()).filter(([id, , , due]) => due <= today && here.has(id)).length
}

/** Notes how it went, and returns in how many days the position comes back. */
export function remember(task: Task, e: Exercise): number {
  const all = load()
  const step = nextStep(all[task.key]?.[2], unaided(e) && e.tries === 1)
  all[task.key] = [task.review.id, task.g.ply, step, dayNumber() + GAPS[step]]
  store(all)
  return GAPS[step]
}

export interface Round {
  tasks: Task[]
  /** Whether there is enough left for another round. */
  more: boolean
  /** Set when every position is known for now: days until the first one comes back. */
  nextIn?: number
  games: number
}

/**
 * Picks what to practise: first what is due again, then new positions from the latest games, taking turns
 * between games so that one bad game doesn't fill the whole round.
 */
export async function pickRound(breathe: () => Promise<void> = async () => {}): Promise<Round> {
  const list = reviews()
  const names = myNames(list, [prefs().chesscom, prefs().lichess])
  const book = await openings()
  const memories = load()
  const kept = Object.keys(memories).length
  const today = dayNumber()
  const wanted = ROUND + 1 // one extra tells whether there is more
  const worked = new Map<string, Task[]>()
  const practised = new Set(Object.values(memories).map(([id, ply]) => `${id}:${ply}`))
  /** Working out a game is slow, so when only new positions are wanted, games without any are passed over. */
  const tasksOf = (review: SavedReview, onlyNew = false): Task[] => {
    const side = mySide(review, names)
    const done = worked.get(review.id)
    if (done) return done
    let tasks: Task[] = []
    try {
      if (side && !(onlyNew && costlyMoves(review, side).every((ply) => practised.has(`${review.id}:${ply}`)))) {
        tasks = practiceMoves(gradeGame(review, review.evals, book), side)
          .map((g) => ({ review, side, g, key: taskKey(g) })).sort((a, b) => b.g.loss - a.g.loss)
      }
    } catch (e) {
      console.error(e) // one damaged review shouldn't stop the rest
    }
    worked.set(review.id, tasks)
    return tasks
  }
  const picked = new Map<string, Task>()

  const byId = new Map(list.map((r) => [r.id, r]))
  const known = Object.entries(memories).filter(([, [id]]) => byId.has(id)).sort(([, a], [, b]) => a[3] - b[3])
  for (const [key, [id, , , due]] of known) {
    if (due > today || picked.size >= wanted) break
    const task = tasksOf(byId.get(id)!).find((t) => t.key === key)
    if (task) picked.set(key, task)
    else delete memories[key] // a deeper review no longer calls the move a mistake
    await breathe()
  }
  if (Object.keys(memories).length !== kept) store(memories)

  const fresh: Task[][] = []
  const seen = new Set<string>()
  let enough = 0
  for (const r of list) {
    if (picked.size + enough >= wanted) break
    const tasks = tasksOf(r, true).filter(({ key }) => !memories[key] && !seen.has(key) && !!seen.add(key))
    if (tasks.length) fresh.push(tasks)
    enough += Math.min(3, tasks.length)
    await breathe()
  }
  for (let turn = 0; picked.size < wanted && fresh.some((tasks) => tasks.length > turn); turn++) {
    for (const tasks of fresh) if (tasks[turn] && picked.size < wanted) picked.set(tasks[turn].key, tasks[turn])
  }

  const tasks = [...picked.values()]
  return {
    tasks: tasks.slice(0, ROUND), more: tasks.length > ROUND, games: list.length,
    nextIn: !tasks.length && known.length ? Math.max(1, known[0][1][3] - today) : undefined,
  }
}

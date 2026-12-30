import type { Move } from 'chess.js'
import { openings } from './book'
import { bookKey, moveLoss, replay } from './grade'
import { mySide, myNames } from './progress'
import { prefs, reviews } from './store'
import { dayNumber, GAPS, nextStep, positionKey } from './trainer'
import type { Eval, Side } from './types'

// The openings the user plays, as trees of positions built from the start of every saved game.

const KEY = 'blunderwise:openings'
/** Only the first ten moves of each side. */
export const DEPTH = 20
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** A move played from a position, and in how many games. */
export interface Reply { move: Move; games: number; to: Node; book: boolean }
export interface Node {
  key: string
  fen: string
  /** Games that reached this position. */
  games: number
  /** The deepest look a review took at this position. */
  eval: Eval
  replies: Map<string, Reply>
}
export interface Opening {
  /** Missing for all games with one colour together. */
  name?: string
  side: Side
  games: number
  root: Node
}

const node = (fen: string, evaluation: Eval): Node => ({ key: positionKey(fen), fen, games: 0, eval: evaluation, replies: new Map() })

/** Adds the start of a game to a tree. */
export function grow(root: Node, played: Move[], evals: Eval[], book: Record<string, string>) {
  let at = root
  at.games++
  played.slice(0, DEPTH).forEach((move, i) => {
    const deeper = evals[i + 1]
    let reply = at.replies.get(move.lan)
    if (!reply) at.replies.set(move.lan, (reply = { move, games: 0, to: node(move.after, deeper), book: book[bookKey(move.after)] !== undefined }))
    reply.games++
    at = reply.to
    at.games++
    if (deeper.depth > at.eval.depth) at.eval = deeper
  })
}

/** Moves worth repeating: opening theory, or at least graded good. The most played comes first. */
export const goodReplies = (from: Node): Reply[] => [...from.replies.values()]
  .filter((r) => r.book || moveLoss(r.move, from.eval, r.to.eval).loss < 5).sort((a, b) => b.games - a.games)

const mine = (n: Node, side: Side) => n.fen.split(' ')[1] === side

/** The user's positions from here on that can be reached with good moves, and that `wanted` picks. */
export function positions(from: Node, side: Side, wanted: (key: string) => boolean = () => true): Set<string> {
  const found = new Set<string>()
  const walk = (n: Node) => {
    if (!n.replies.size) return
    const own = mine(n, side)
    if (own && wanted(n.key)) found.add(n.key)
    for (const r of own ? goodReplies(n) : n.replies.values()) walk(r.to)
  }
  walk(from)
  return found
}

/** The way to the most positions still wanted; between equals, the one played most. */
export function route(from: Node, side: Side, wanted: (key: string) => boolean): Reply | undefined {
  const ways = mine(from, side) ? goodReplies(from) : [...from.replies.values()].sort((a, b) => b.games - a.games)
  let best: Reply | undefined
  let most = -1
  for (const r of ways) {
    const { size } = positions(r.to, side, wanted)
    if (size > most) [best, most] = [r, size]
  }
  return best
}

/** Every opening in the saved reviews, by colour: first all games together, then the most played. */
export async function repertoire(breathe: () => Promise<void> = async () => {}): Promise<{ openings: Opening[]; games: number }> {
  const list = reviews()
  const names = myNames(list, [prefs().chesscom, prefs().lichess])
  const book = await openings()
  const found = new Map<string, Opening>()
  for (const r of list) {
    const side = mySide(r, names)
    if (!side || positionKey(r.startFen) !== positionKey(START) || !r.moves.length) continue
    try {
      const played = replay(r.startFen, r.moves.slice(0, DEPTH))
      let name: string | undefined
      for (const move of played) {
        const known = book[bookKey(move.after)]
        if (known === undefined) break
        if (known) name = known.slice(4).split(':')[0]
      }
      for (const group of [undefined, name ?? 'Unusual opening']) {
        const id = `${side} ${group ?? ''}`
        let o = found.get(id)
        if (!o) found.set(id, (o = { name: group, side, games: 0, root: node(r.startFen, r.evals[0]) }))
        grow(o.root, played, r.evals, book)
        o.games++
      }
    } catch (e) {
      console.error(e) // one damaged review shouldn't stop the rest
    }
    await breathe()
  }
  const all = [...found.values()].sort((a, b) => Number(!!a.name) - Number(!!b.name) || b.games - a.games)
  // With a single opening, "all games" would be the same thing twice.
  return { games: list.length, openings: all.filter((o) => o.name || all.filter((x) => x.side === o.side).length > 2) }
}

// ---- What is known -----------------------------------------------------------

/** How often a position was known in a row, and the day it should come back. */
type Memories = Record<string, [step: number, due: number]>

export function memories(): Memories {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
export function learn(key: string, known: boolean) {
  const all = memories()
  const step = nextStep(all[key]?.[0], known)
  all[key] = [step, dayNumber() + GAPS[step]]
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no room: training still works, but the position counts as new next time */ }
}
/** Tells which positions are new, or due again. */
export const wantedToday = (known = memories(), today = dayNumber()) => (key: string) => !known[key] || known[key][1] <= today
/** Days until the first position of an opening comes back, once all are known. */
export function nextIn(o: Opening, known = memories()): number {
  const days = [...positions(o.root, o.side)].flatMap((key) => (known[key] ? [known[key][1] - dayNumber()] : []))
  return Math.max(1, Math.min(...days))
}

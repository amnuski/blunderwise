import { Chess } from 'chess.js'
import { accuracyOf, bookKey, moveLoss, replay } from './grade'
import { gameRating, MIN_MOVES } from './rating'
import { moveTimes, timeControl, timeFault } from './time'
import type { Game, SavedReview, Side } from './types'

export type Outcome = 'win' | 'draw' | 'loss'
export type Speed = 'Bullet' | 'Blitz' | 'Rapid' | 'Classical' | 'Daily' | 'Other'

/** One game from the user's side: the few numbers the progress page needs. */
export interface GameStats {
  id: string
  /** Changes when the game is reviewed again. */
  savedAt: number
  side: Side
  /** When it was played, as "2026.12.26"; when it was reviewed if the game doesn't say. */
  date: string
  opponent: string
  outcome?: Outcome
  speed: Speed
  opening?: string
  accuracy: number
  rating: number | null
  /** Mistakes and missed chances. */
  mistakes: number
  blunders: number
  /** Whether the game has clock times; without them the two below say nothing. */
  timed: boolean
  rushed: number
  low: number
}

/** The names the user plays under: in games imported by username, and the usernames typed in. */
export function myNames(list: SavedReview[], typed: string[]): Set<string> {
  const names = list.filter((r) => r.me).map((r) => (r.me === 'w' ? r.meta.white : r.meta.black))
  return new Set([...names, ...typed].map((n) => n.trim().toLowerCase()).filter(Boolean))
}

/** Which side the user played. Pasted games don't say, but the player names may. */
export function mySide(game: Pick<Game, 'me' | 'meta'>, names: Set<string>): Side | undefined {
  if (game.me) return game.me
  const [w, b] = [game.meta.white, game.meta.black].map((n) => names.has(n.toLowerCase()))
  return w === b ? undefined : w ? 'w' : 'b'
}

export function speedOf(control: string | undefined, url = ''): Speed {
  if (/^1\/\d+$/.test(control ?? '')) return 'Daily'
  const c = timeControl(control)
  if (!c) return 'Other'
  // Both sites judge by the time a 40-move game would take, but draw the line for rapid differently.
  const length = c.base + 40 * c.increment
  if (length < 180) return 'Bullet'
  if (length < (/lichess/.test(url) ? 480 : 600)) return 'Blitz'
  return length < 3600 && (length < 1500 || !/lichess/.test(url)) ? 'Rapid' : 'Classical'
}

/**
 * The user's numbers for one saved review, or null for a game too short to say anything.
 * Mistakes are counted by the same rules as gradeGame, without its slower work on the good moves.
 */
export function gameStats(r: SavedReview, side: Side, book: Record<string, string>): GameStats | null {
  const played = replay(r.startFen, r.moves)
  const accuracy = accuracyOf(r, r.evals, played)[side]
  const own = played.filter((m) => m.color === side).length
  if (accuracy === null || own < MIN_MOVES) return null

  const times = moveTimes(r)
  const control = timeControl(r.meta.timeControl)
  const count = { mistakes: 0, blunders: 0, rushed: 0, low: 0 }
  let inBook = true
  let opening: string | undefined
  let rival: ReturnType<typeof moveLoss> | undefined
  played.forEach((move, i) => {
    const m = moveLoss(move, r.evals[i], r.evals[i + 1])
    const name = book[bookKey(move.after)]
    inBook &&= name !== undefined
    if (inBook && name) opening = name
    if (move.color === side && !inBook && m.loss >= 10 && new Chess(move.before).moves().length > 1) {
      const missed = !!rival && rival.loss >= 10 && m.after >= 100 - rival.before - 5
      const grade = missed ? 'miss' : m.loss < 20 ? 'mistake' : 'blunder'
      count[grade === 'blunder' ? 'blunders' : 'mistakes']++
      const fault = control && timeFault({ grade }, times?.[i], control)
      if (fault) count[fault]++
    }
    rival = m
  })
  const { white, black, whiteElo, blackElo, result, date, url } = r.meta
  return {
    id: r.id, savedAt: r.savedAt, side, accuracy, opening: opening?.slice(4), timed: !!times, ...count,
    date: date ?? new Date(r.savedAt).toISOString().slice(0, 10).replaceAll('-', '.'),
    opponent: side === 'w' ? black : white,
    outcome: result === '½-½' ? 'draw' : result === '1-0' || result === '0-1' ? ((result === '1-0') === (side === 'w') ? 'win' : 'loss') : undefined,
    speed: speedOf(r.meta.timeControl, url),
    rating: gameRating(accuracy, own, side === 'w' ? whiteElo : blackElo),
  }
}

export const byDate = (a: GameStats, b: GameStats) => a.date.localeCompare(b.date) || a.savedAt - b.savedAt

export function mean(list: (number | null)[]): number | null {
  const known = list.filter((n) => n !== null)
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null
}

/** The latest games against as many before them, at most ten each. Too few games compare nothing. */
export function change(values: (number | null)[]): { by: number; games: number } | null {
  const games = Math.min(10, Math.floor(values.length / 2))
  if (games < 3) return null
  const [now, before] = [mean(values.slice(-games)), mean(values.slice(-2 * games, -games))]
  return now === null || before === null ? null : { by: now - before, games }
}

/** Average of each game and up to four before it, which shows a direction where single games jump about. */
export const smooth = (values: (number | null)[]): (number | null)[] =>
  values.map((_, i) => mean(values.slice(Math.max(0, i - 4), i + 1)))

export interface OpeningStats { name: string; games: number; win: number; draw: number; loss: number; accuracy: number }

/** Results by opening family, most played first. */
export function byOpening(list: GameStats[]): OpeningStats[] {
  const groups = new Map<string, GameStats[]>()
  for (const g of list) {
    const name = g.opening?.split(':')[0] ?? 'Unusual opening'
    groups.set(name, [...(groups.get(name) ?? []), g])
  }
  const of = (games: GameStats[], outcome: Outcome) => games.filter((g) => g.outcome === outcome).length
  return [...groups].map(([name, games]) => ({
    name, games: games.length, win: of(games, 'win'), draw: of(games, 'draw'), loss: of(games, 'loss'),
    accuracy: mean(games.map((g) => g.accuracy))!,
  })).sort((a, b) => b.games - a.games || b.accuracy - a.accuracy)
}

const sum = (list: GameStats[], key: 'mistakes' | 'blunders' | 'rushed' | 'low') => list.reduce((n, g) => n + g[key], 0)

/** Mistakes and blunders in games with clocks, by whether time had something to do with them. */
export function timeShare(list: GameStats[]) {
  const timed = list.filter((g) => g.timed)
  const errors = sum(timed, 'mistakes') + sum(timed, 'blunders')
  const [rushed, low] = [sum(timed, 'rushed'), sum(timed, 'low')]
  return { games: timed.length, errors, rushed, low, other: errors - rushed - low }
}

/** The coach's summary: how things are going, and the one thing most worth working on. */
export function advice(list: GameStats[]): string {
  if (list.length < 6) {
    const more = 6 - list.length
    return `Review ${more} more ${more === 1 ? 'game' : 'games'} and I can tell you how your play is changing.`
  }
  const { by, games } = change(list.map((g) => g.accuracy))!
  const trend = Math.abs(by) < 2
    ? `Your accuracy is steady over your last ${games} games.`
    : `Your accuracy is ${by > 0 ? 'up' : 'down'} ${Math.abs(by).toFixed(0)} points over your last ${games} games.`

  const t = timeShare(list)
  const often = (n: number) => t.errors > 0 && n >= 3 && n / t.errors >= 0.2
  const share = (n: number) => `${Math.round((n / t.errors) * 100)}% of your mistakes`
  if (often(t.rushed) && t.rushed >= t.low) return `${trend} ${share(t.rushed)} are played in a hurry, with plenty of time left. Take a few more seconds on each move.`
  if (often(t.low)) return `${trend} ${share(t.low)} come when time is nearly out. Playing the easy moves faster leaves more for the end.`
  const usual = mean(list.map((g) => g.accuracy))!
  const weak = (['w', 'b'] as const).flatMap((side) => byOpening(list.filter((g) => g.side === side)).map((o) => ({ ...o, side })))
    .filter((o) => o.games >= 3 && o.accuracy <= usual - 5).sort((a, b) => a.accuracy - b.accuracy)[0]
  if (weak) return `${trend} The ${weak.name} as ${weak.side === 'w' ? 'White' : 'Black'} is your weakest opening, at ${weak.accuracy.toFixed(0)}% accuracy. It is worth some study.`
  const blunders = sum(list, 'blunders') / list.length
  return blunders >= 0.5
    ? `${trend} You blunder ${blunders.toFixed(1)} times a game. Before each move, look at every check and capture your opponent has.`
    : `${trend} Blunders are rare in your games. Practising the smaller mistakes is the next step.`
}

import { Chess, type Move } from 'chess.js'
import { exchange, PIECE_NAME, VALUE } from './material'
import type { Side } from './types'

/** What the engine's expected line wins or loses. Every claim is checked move by move on the board. */

export const sideName = (s: Side) => (s === 'w' ? 'White' : 'Black')
/** `me` is the side of the person reading, when that is known: they are "you", and their pieces "yours". */
export const subject = (s: Side, me?: Side) => (s === me ? 'You' : sideName(s))
/** The same in the middle of a sentence. */
export const inside = (s: Side, me?: Side) => (s === me ? 'you' : sideName(s))
export const whose = (owner: Side, me?: Side) => (owner === me ? 'your' : 'the')

export function lineMoves(fen: string, pv: string[]): Move[] {
  const chess = new Chess(fen)
  const out: Move[] = []
  try {
    for (const uci of pv) out.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }))
  } catch { /* a damaged line is as good as a short one */ }
  return out
}

const taken = (m: Move) => (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0)

/**
 * Material `by` is up after each move of the line, counted as if any exchange under way were finished.
 * An exchange that `prior` started counts too, so that taking back is not a win.
 */
function balance(line: Move[], by: Side, prior?: Move): number[] {
  let sum = prior && prior.to === line[0]?.to ? (prior.color === by ? taken(prior) : -taken(prior)) : 0
  return line.map((m) => {
    const sign = m.color === by ? 1 : -1
    sum += sign * taken(m)
    return sum - (m.captured ? sign * exchange(new Chess(m.after), m.to) : 0)
  })
}

export interface Win {
  /** The moves from the first one of the winning side up to the capture that decides it. */
  path: Move[]
  /** What stays won, in pawns. */
  gain: number
}

/**
 * The first capture in the line after which `by` stays ahead to the end of it.
 * `start` is where in the line their first move is. A piece that falls in the `other` line too decides nothing.
 */
function lastingWin(line: Move[], start: number, sums: number[], other: Move[]): Win | null {
  for (let i = start; i < line.length; i += 2) {
    const gain = Math.min(...sums.slice(i))
    if (gain < 1 || !(line[i].captured || line[i].promotion)) continue
    if (other.some((m) => m.color === line[i].color && m.to === line[i].to && m.captured === line[i].captured)) return null
    // Right at the end of the line nobody has looked whether it can be won back.
    return i > start && line.length - i < 3 ? null : { path: line.slice(start, i + 1), gain }
  }
  return null
}

/**
 * Compares the game move and the engine's choice, each with the play the engine expects after it.
 * Only a difference between the two explains anything: a pawn that was lost anyway is no reason.
 */
export function compare(move: Move, reply: string[], best: string[], prior?: Move): { lost: Win | null; missed: Win | null } {
  const rival: Side = move.color === 'w' ? 'b' : 'w'
  const played = [move, ...lineMoves(move.after, reply)]
  const better = lineMoves(move.before, best)
  if (played.length < 2 || !better.length) return { lost: null, missed: null }
  const [theirs, ours] = [balance(played, rival, prior), balance(better, move.color, prior)]
  if (theirs.at(-1)! + ours.at(-1)! < 1) return { lost: null, missed: null }
  return { lost: lastingWin(played, 1, theirs, better), missed: lastingWin(better, 0, ours, played) }
}

/** "a knight", or "material" when part of what is taken was given up for it. */
export function prize({ path, gain }: Win): string {
  const last = path.at(-1)!
  return !last.captured || VALUE[last.captured] > gain ? 'material' : `a ${PIECE_NAME[last.captured]}`
}

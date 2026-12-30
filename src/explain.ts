import { Chess, type Move } from 'chess.js'
import { idea, plan, sentence, tactic } from './ideas'
import { captureGain, PIECE_NAME, VALUE } from './material'
import { playUci, whiteChance, type GradedMove } from './grade'
import type { Eval, Line, Side } from './types'

export const sideName = (s: Side) => (s === 'w' ? 'White' : 'Black')

export function scoreText(e: Eval | undefined): string {
  if (!e) return ''
  if (e.over) return e.over === 'white' ? '1-0' : e.over === 'black' ? '0-1' : '½-½'
  return lineScore(e.lines[0])
}

export function lineScore(line: Line | undefined): string {
  if (!line) return ''
  if (line.mate !== undefined) return `${line.mate < 0 ? '-' : ''}M${Math.abs(line.mate)}`
  const pawns = (line.cp ?? 0) / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(Math.abs(pawns) >= 10 ? 0 : 1)}`
}

export function standing(chance: number): string {
  if (chance >= 80) return 'winning'
  if (chance >= 63) return 'clearly better'
  if (chance > 55) return 'a little better'
  if (chance >= 45) return 'about equal'
  if (chance > 37) return 'a little worse'
  if (chance > 20) return 'clearly worse'
  return 'losing'
}

/** Converts a UCI line to readable moves with move numbers. */
export function lineSan(fen: string, pv: string[], max = 8): string {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, max)) {
    const no = chess.moveNumber()
    const white = chess.turn() === 'w'
    try {
      const { san } = playUci(chess, uci)
      out.push(white ? `${no}. ${san}` : out.length ? san : `${no}... ${san}`)
    } catch {
      break
    }
  }
  return out.join(' ')
}

const mateFor = (line: Line | undefined, s: Side) =>
  line?.mate !== undefined && line.mate !== 0 && line.mate > 0 === (s === 'w')
    ? Math.abs(line.mate) : null

const bestReply = (move: Move, next: Eval) =>
  next.lines[0]?.pv[0] ? playUci(new Chess(move.after), next.lines[0].pv[0]) : null

/** What the opponent can now do about a move: mate, win material, or a fork, pin, skewer or other threat. */
export function consequence(move: Move, next: Eval, now = 'Now'): string | null {
  const reply = bestReply(move, next)
  if (!reply) return null
  const mate = mateFor(next.lines[0], reply.color)
  if (mate) return `Allows a forced mate in ${mate}, starting with ${reply.san}.`
  // Taking back after an exchange is not a win of material.
  const gain = reply.captured ? captureGain(reply) - (move.captured ? VALUE[move.captured] : 0) : 0
  const wins = gain < 1 ? null : `wins ${gain >= VALUE[reply.captured!] ? `the ${PIECE_NAME[reply.captured!]}` : 'material'}`
  // In an even trade the piece is taken back before it can do anything else.
  const hit = !wins && reply.captured && next.lines[0].pv[1]?.slice(2, 4) === reply.to ? null : tactic(reply)
  const does = [wins, wins && !/^(forks|skewers|pins|threatens)/.test(hit ?? '') ? null : hit].filter(Boolean).join(' and ')
  return does ? `${now} ${reply.san} ${does}.` : null
}

/** What a good move does, in a sentence of its own. */
function purpose(g: GradedMove, next: Eval): string {
  const line = next.lines[0]?.pv
  const does = idea(g.move, g.prior, line)
  const later = !does || does === 'gives check' ? plan(g.move, line) : null
  if (does && later?.startsWith('starts bringing')) return `Gives check on the way to ${later.slice(-2)}.`
  return does || later ? sentence([does, later].filter(Boolean).join(' and '))
    : `A quiet move. ${sideName(g.side)} is ${standing(g.after)}.`
}

/**
 * One or two plain sentences on why a move got its grade. `offBoard` is set when the board shows something
 * else than the position after the move, so "now" would point at the wrong thing.
 */
export function explain(g: GradedMove, prev: Eval, next: Eval, offBoard = false): string {
  if (next.over === 'white' || next.over === 'black') return 'Checkmate.'
  switch (g.grade) {
    case 'book':
      return g.opening ? `Book move: ${g.opening.slice(4)}.` : 'Book move.'
    case 'forced':
      return 'The only legal move.'
    case 'brilliant':
      return `Offers the ${PIECE_NAME[g.offer!.piece]} on ${g.offer!.square}, and the engine agrees it works.`
    case 'great':
      return `${purpose(g, next)} Nothing else works as well: the next best, ${g.secondSan}, leaves ${sideName(g.side)} ${standing(g.side === 'w' ? whiteChance(prev.lines[1]) : 100 - whiteChance(prev.lines[1]))}.`
    case 'tricky':
      return `${g.offer ? `Offers the ${PIECE_NAME[g.offer.piece]} on ${g.offer.square}` : sentence(tactic(g.move) ?? 'makes a threat').slice(0, -1)}, and only ${bestReply(g.move, next)?.san} answers it well. ${g.better?.san} was more precise.`
    case 'best':
      return purpose(g, next)
    case 'excellent':
      return `${purpose(g, next)} ${g.better?.san} was just as good.`
    case 'good':
      return `${purpose(g, next)} ${g.better?.san} was slightly more precise.`
  }

  const now = offBoard ? `After ${g.move.san},` : 'Now'
  const better = g.better?.san
  const missedMate = mateFor(prev.lines[0], g.side)
  if (missedMate) return `There was a forced mate in ${missedMate}, starting with ${better}.`

  const good = g.better && idea(g.better, g.prior, prev.lines[0].pv.slice(1))
  const wasBetter = good && good !== 'gives check' ? `was better: it ${good}.` : 'was better.'
  const allows = consequence(g.move, next, now)
  if (allows) return `${allows} ${better} ${allows.startsWith('Allows') ? 'avoided it.' : wasBetter}`
  const reply = bestReply(g.move, next)
  if (g.better?.captured && g.prior?.captured && g.prior.to === g.better.to) {
    return `${better} was the way to take back.`
  }
  if (g.better?.captured && captureGain(g.better) >= 1) {
    return `${better} would have won ${captureGain(g.better) >= VALUE[g.better.captured] ? `the ${PIECE_NAME[g.better.captured]}` : 'material'}.`
  }
  const [was, is] = [standing(g.before), standing(g.after)]
  const shift = was === is
    ? `${sideName(g.side)} is still ${is}, but with less to work with.`
    : `${sideName(g.side)} goes from ${was} to ${is}.`
  return `${shift} ${better} ${wasBetter}${wasBetter.includes(':') || !reply ? '' : ` ${now} ${reply.san} is the strongest reply.`}`
}

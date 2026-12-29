import { Chess, type Move } from 'chess.js'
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

/** What the opponent can now do about a move: a mate or a win of material, if there is one. */
export function consequence(move: Move, next: Eval): string | null {
  const reply = bestReply(move, next)
  if (!reply) return null
  const mate = mateFor(next.lines[0], reply.color)
  if (mate) return `Allows a forced mate in ${mate}, starting with ${reply.san}.`
  if (!reply.captured) return null
  // Taking back after an exchange is not a win of material.
  const gain = captureGain(reply) - (move.captured ? VALUE[move.captured] : 0)
  if (gain < 1) return null
  return `Now ${reply.san} wins ${gain >= VALUE[reply.captured] ? `the ${PIECE_NAME[reply.captured]}` : 'material'}.`
}

/** One or two plain sentences on why a move got its grade. */
export function explain(g: GradedMove, prev: Eval, next: Eval): string {
  if (next.over === 'white' || next.over === 'black') return 'Checkmate.'
  switch (g.grade) {
    case 'book':
      return g.opening ? `Known theory: ${g.opening.slice(4)}.` : 'Known opening theory.'
    case 'forced':
      return 'The only legal move.'
    case 'brilliant':
      return `Offers the ${PIECE_NAME[g.offer!.piece]} on ${g.offer!.square}, and the engine agrees it works.`
    case 'great':
      return `The one move that does the job. The next best, ${g.secondSan}, leaves ${sideName(g.side)} ${standing(g.side === 'w' ? whiteChance(prev.lines[1]) : 100 - whiteChance(prev.lines[1]))}.`
    case 'tricky':
      return `${g.offer ? `Offers the ${PIECE_NAME[g.offer.piece]} on ${g.offer.square}` : 'Makes a threat'}, and only ${bestReply(g.move, next)?.san} answers it well. ${g.better?.san} was more precise.`
    case 'best':
      return `The engine's first choice. ${sideName(g.side)} is ${standing(g.after)}.`
    case 'excellent':
      return `As good as the engine's pick, ${g.better?.san}.`
    case 'good':
      return `Solid. ${g.better?.san} was slightly more precise.`
  }

  const better = g.better?.san
  const missedMate = mateFor(prev.lines[0], g.side)
  if (missedMate) return `There was a forced mate in ${missedMate}, starting with ${better}.`

  const allows = consequence(g.move, next)
  if (allows) return `${allows} ${better} ${allows.startsWith('Allows') ? 'avoided it' : 'was better'}.`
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
  return `${shift} ${better} was better${reply ? `; now ${reply.san} is the strongest reply` : ''}.`
}

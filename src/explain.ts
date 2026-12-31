import { Chess, type Move } from 'chess.js'
import { idea, sentence, tactic } from './ideas'
import { captureGain, PIECE_NAME, VALUE } from './material'
import { playUci, type GradedMove } from './grade'
import { compare, inside, prize, sideName, subject, whose } from './why'
import type { Eval, Line, Side } from './types'

export { sideName }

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

/** The opponent's best answer, told as something the move itself does: "forks the king" becomes "allows a fork of the king". */
const allowed = (hit: string) =>
  hit.startsWith('attacks ') ? `Leaves ${hit.slice(8)} open to attack.`
    : hit.startsWith('opens an attack on ') ? `Leaves ${hit.slice(19).replace(/ by the \w+$/, '')} open to attack.`
      : `Allows ${hit.replace(/^forks/, 'a fork of').replace(/^pins/, 'a pin of').replace(/^skewers/, 'a skewer of')
        .replace(/^threatens checkmate/, 'a threat of checkmate').replace(/^gives /, '')}.`

/** What is wrong with a move at once: it allows mate, loses material, or allows a fork, pin, skewer or other threat. */
export function consequence(move: Move, next: Eval, me?: Side): string | null {
  const { sure, hit } = atOnce(move, next, me)
  return sure ?? hit ?? null
}

/** `sure` is mate or a loss of material, `hit` only a threat. */
function atOnce(move: Move, next: Eval, me?: Side): { sure?: string; hit?: string } {
  const reply = bestReply(move, next)
  if (!reply) return {}
  const mate = mateFor(next.lines[0], reply.color)
  if (mate) return { sure: `Allows a forced mate in ${mate}.` }
  // Taking back after an exchange is not a win of material.
  const gain = reply.captured ? captureGain(reply) - (move.captured ? VALUE[move.captured] : 0) : 0
  if (gain >= 1) {
    return { sure: gain < VALUE[reply.captured!] ? 'Loses material.'
      : `Loses ${whose(move.color, me)} ${PIECE_NAME[reply.captured!]}${reply.isEnPassant() ? '' : ` on ${reply.to}`}.` }
  }
  // In an even trade the piece is taken back before it can do anything else.
  const hit = reply.captured && next.lines[0].pv[1]?.slice(2, 4) === reply.to ? null : tactic(reply, me)
  return hit ? { hit: allowed(hit) } : {}
}

/** "You are a little better", "White is losing". */
export const stands = (side: Side, chance: number, me?: Side) => `${subject(side, me)} ${side === me ? 'are' : 'is'} ${standing(chance)}`

/** What a good move does, in a sentence of its own. `line` is the play the engine expects after it, `chance` the mover's. */
export function purpose(move: Move, prior: Move | undefined, line: string[] | undefined, chance: number, me?: Side): string {
  const does = idea(move, prior, line, me)
  return does ? sentence(does) : `A quiet ${PIECE_NAME[move.piece]} move. ${stands(move.color, chance, me)}.`
}

/**
 * One or two short sentences on why a move got its grade. They are about this move only: no other move is
 * named, neither the better one nor what may come next. `me` is the side of the person reading.
 */
export function explain(g: GradedMove, prev: Eval, next: Eval, { me }: { me?: Side } = {}): string {
  if (next.over === 'white' || next.over === 'black') return 'Checkmate.'
  const does = () => purpose(g.move, g.prior, next.lines[0]?.pv, g.after, me)
  switch (g.grade) {
    case 'book':
      return g.opening ? `Book move: ${g.opening.slice(4)}.` : 'Book move.'
    case 'forced':
      return 'The only legal move.'
    case 'brilliant':
      return `Offers the ${PIECE_NAME[g.offer!.piece]} on ${g.offer!.square}, and the engine agrees it works.`
    case 'great':
      return `${does()} Nothing else works as well.`
    case 'tricky':
      return `${g.offer ? `Offers the ${PIECE_NAME[g.offer.piece]} on ${g.offer.square}` : sentence(tactic(g.move, me) ?? 'makes a threat').slice(0, -1)}, and only one reply answers it well.`
    case 'best':
    case 'excellent':
    case 'good':
      return does()
  }

  const missedMate = mateFor(prev.lines[0], g.side)
  if (missedMate) return `Misses a forced mate in ${missedMate}.`
  const { sure, hit } = atOnce(g.move, next, me)
  if (sure) return sure
  const { lost, missed } = compare(g.move, next.lines[0]?.pv ?? [], prev.lines[0]?.pv ?? [], g.prior)
  if (lost) return `Loses ${prize(lost)}.`
  if (g.better?.captured && g.prior?.captured && g.prior.to === g.better.to) return `Doesn't take back on ${g.better.to}.`
  if (g.move.captured && g.better?.to === g.move.to && g.better.piece !== g.move.piece) return `Takes the ${PIECE_NAME[g.move.captured]} with the wrong piece.`
  if (g.better?.captured && captureGain(g.better) >= 1) {
    const all = captureGain(g.better) >= VALUE[g.better.captured] && !g.better.isEnPassant()
    return `Misses a chance to win ${all ? `${whose(g.side === 'w' ? 'b' : 'w', me)} ${PIECE_NAME[g.better.captured]} on ${g.better.to}` : 'material'}.`
  }
  if (missed) return `Misses a chance to win ${prize(missed)}.`
  if (hit) return hit
  const chance = g.better && /^(fork|pin|skewer)s (.+)/.exec(tactic(g.better, me) ?? '')
  if (chance) return `Misses a chance to ${chance[1]} ${chance[2]}.`
  const [was, is] = [standing(g.before), standing(g.after)]
  return was !== is ? `${subject(g.side, me)} ${g.side === me ? 'go' : 'goes'} from ${was} to ${is}.`
    : is === 'about equal' ? `The game is still about equal, but ${inside(g.side, me)} lost a little ground.`
      : `${stands(g.side, g.after, me)}, ${g.after > 50 ? 'but by less than before' : 'and by more than before'}.`.replace(/ (are|is) /, ' $1 still ')
}

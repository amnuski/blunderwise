import { Chess, type Move } from 'chess.js'
import { idea, plan, sentence, tactic } from './ideas'
import { captureGain, PIECE_NAME, VALUE } from './material'
import { playUci, whiteChance, type GradedMove } from './grade'
import { compare, inside, lossText, missedText, sideName, subject, whose } from './why'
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

/** What a quiet reply does that says something about the move before it. Developing a piece, for one, does not. */
const TELLING = /^(takes space|keeps|pushes a passed|puts the knight|stops the threat)/

/** Who is reading, and how to begin a sentence about the opponent's reply. */
interface Telling { now?: string; me?: Side }

/** What the opponent can now do about a move at once: mate, win material, or a fork, pin, skewer or other threat. */
export function consequence(move: Move, next: Eval, { now = 'Now', me }: Telling = {}): string | null {
  const { sure, hit } = atOnce(move, next, now, me)
  return sure ?? hit ?? null
}

/** `sure` is mate or a win of material, `hit` only a threat. */
function atOnce(move: Move, next: Eval, now: string, me?: Side): { sure?: string; hit?: string } {
  const reply = bestReply(move, next)
  if (!reply) return {}
  const mate = mateFor(next.lines[0], reply.color)
  if (mate) return { sure: `Allows a forced mate in ${mate}, starting with ${reply.san}.` }
  // Taking back after an exchange is not a win of material.
  const gain = reply.captured ? captureGain(reply) - (move.captured ? VALUE[move.captured] : 0) : 0
  const wins = gain < 1 ? null : `wins ${gain >= VALUE[reply.captured!] ? `${whose(move.color, me)} ${PIECE_NAME[reply.captured!]}` : 'material'}`
  // In an even trade the piece is taken back before it can do anything else.
  const hit = !wins && reply.captured && next.lines[0].pv[1]?.slice(2, 4) === reply.to ? null : tactic(reply, me)
  if (wins) return { sure: `${now} ${reply.san} ${[wins, /^(forks|skewers|pins|threatens)/.test(hit ?? '') && hit].filter(Boolean).join(' and ')}.` }
  return hit ? { hit: `${now} ${reply.san} ${hit}.` } : {}
}

/** "You are a little better", "White is losing". */
export const stands = (side: Side, chance: number, me?: Side) => `${subject(side, me)} ${side === me ? 'are' : 'is'} ${standing(chance)}`

/** What a good move does, in a sentence of its own. */
function purpose(g: GradedMove, next: Eval, me?: Side): string {
  const line = next.lines[0]?.pv
  const does = idea(g.move, g.prior, line, me)
  const later = !does || does === 'gives check' ? plan(g.move, line) : null
  if (does && later?.startsWith('starts bringing')) return `Gives check on the way to ${later.slice(-2)}.`
  return does || later ? sentence([does, later].filter(Boolean).join(' and '))
    : `A quiet move. ${stands(g.side, g.after, me)}.`
}

/**
 * One to three plain sentences on why a move got its grade. `me` is the side of the person reading.
 * `offBoard` is set when the board shows something else than the position after the move, so "now"
 * would point at the wrong thing.
 */
export function explain(g: GradedMove, prev: Eval, next: Eval, { me, offBoard = false }: { me?: Side; offBoard?: boolean } = {}): string {
  if (next.over === 'white' || next.over === 'black') return 'Checkmate.'
  switch (g.grade) {
    case 'book':
      return g.opening ? `Book move: ${g.opening.slice(4)}.` : 'Book move.'
    case 'forced':
      return 'The only legal move.'
    case 'brilliant':
      return `Offers the ${PIECE_NAME[g.offer!.piece]} on ${g.offer!.square}, and the engine agrees it works.`
    case 'great': {
      const second = whiteChance(prev.lines[1])
      return `${purpose(g, next, me)} Nothing else works as well: the next best, ${g.secondSan}, leaves ${inside(g.side, me)} ${standing(g.side === 'w' ? second : 100 - second)}.`
    }
    case 'tricky':
      return `${g.offer ? `Offers the ${PIECE_NAME[g.offer.piece]} on ${g.offer.square}` : sentence(tactic(g.move, me) ?? 'makes a threat').slice(0, -1)}, and only ${bestReply(g.move, next)?.san} answers it well. ${g.better?.san} was more precise.`
    case 'best':
      return purpose(g, next, me)
    case 'excellent':
      return `${purpose(g, next, me)} ${g.better?.san} was just as good.`
    case 'good':
      return `${purpose(g, next, me)} ${g.better?.san} was slightly more precise.`
  }

  const now = offBoard ? `After ${g.move.san},` : 'Now'
  const better = g.better?.san
  const missedMate = mateFor(prev.lines[0], g.side)
  if (missedMate) return `There was a forced mate in ${missedMate}, starting with ${better}.`

  const [reply, best] = [next.lines[0]?.pv ?? [], prev.lines[0]?.pv ?? []]
  const { sure, hit } = atOnce(g.move, next, now, me)
  if (sure?.startsWith('Allows')) return `${sure} ${better} avoided it.`
  const { lost, missed } = compare(g.move, reply, best, g.prior)
  const good = g.better && idea(g.better, g.prior, best.slice(1), me)
  const costs = sure ?? (lost && lost.path.length > 1 ? lossText(lost, now, me) : null)
  // The same square can be the best one for both sides.
  const instead = `${better === bestReply(g.move, next)?.san ? `Playing ${better} first` : better} was better`
  const wasBetter = missed && missed.path.length > 1 ? `${instead}: ${missedText(missed, !!costs, me)}.`
    : good && good !== 'gives check' ? `${instead}: it ${good}.` : `${instead}.`

  if (costs) return `${costs} ${wasBetter}`
  if (g.better?.captured && g.prior?.captured && g.prior.to === g.better.to) {
    return `${better} was the way to take back.`
  }
  if (g.better?.captured && captureGain(g.better) >= 1) {
    return `${better} would have won ${captureGain(g.better) >= VALUE[g.better.captured] ? `${whose(g.side === 'w' ? 'b' : 'w', me)} ${PIECE_NAME[g.better.captured]}` : 'material'}.`
  }
  if (hit) return `${hit} ${wasBetter}`
  const [was, is] = [standing(g.before), standing(g.after)]
  const shift = was !== is ? `${subject(g.side, me)} ${g.side === me ? 'go' : 'goes'} from ${was} to ${is}.`
    : is === 'about equal' ? `The game is still about equal, but ${inside(g.side, me)} lost a little ground.`
      : `${stands(g.side, g.after, me)}, ${g.after > 50 ? 'but by less than before' : 'and by more than before'}.`.replace(/ (are|is) /, ' $1 still ')
  const answer = bestReply(g.move, next)
  const aim = answer && idea(answer, g.move, reply.slice(1), me)
  if (aim && TELLING.test(aim)) return `${shift} ${now} ${answer.san} ${aim.replace(', now ', ', ')}. ${wasBetter}`
  return `${shift} ${wasBetter}${wasBetter.includes(':') || !answer ? '' : ` ${now} ${answer.san} is the strongest reply.`}`
}

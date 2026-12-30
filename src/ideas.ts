import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import { captureGain, capturesOn, exchange, PIECE_NAME, VALUE } from './material'

/** Everything here is worked out from the board, so each sentence states something that is really there. */

interface Target { type: PieceSymbol; square: Square }

const FILES = 'abcdefgh'
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
const squareAt = (file: number, rank: number) =>
  file >= 0 && file < 8 && rank >= 1 && rank <= 8 ? (`${FILES[file]}${rank}` as Square) : undefined
const place = (s: Square) => [FILES.indexOf(s[0]), Number(s[1])] as const
/** Pieces belong to someone: `the` is "your" when they are the reader's. */
const named = (t: Target, the = 'the') => `${the} ${PIECE_NAME[t.type]} on ${t.square}`
/** Rank as the player sees it: 1 is their own back rank. */
const ownRank = (s: Square, c: Color) => (c === 'w' ? Number(s[1]) : 9 - Number(s[1]))

/** The same board with the given side to move, to see what it would do next. */
function asIf(fen: string, side: Color): Chess | null {
  const [board, , castling] = fen.split(' ')
  const chess = new Chess(`${board} ${side} ${castling} - 0 1`, { skipValidation: true })
  // With the other king in check this would be an impossible position.
  const [king] = chess.findPiece({ type: 'k', color: other(side) })
  return king && !chess.isAttacked(king, side) ? chess : null
}

/** Whether every capture of the piece on this square loses material, for the side to move. */
const holds = (chess: Chess, square: Square) =>
  capturesOn(chess, square).every((m) => captureGain(m) < 0)

const DIRECTIONS: Partial<Record<PieceSymbol, number[][]>> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
}
DIRECTIONS.q = [...DIRECTIONS.b!, ...DIRECTIONS.r!]

/** Pairs of enemy pieces standing one behind the other, as seen from a bishop, rook or queen. */
function linedUp(chess: Chess, from: Square, type: PieceSymbol, color: Color): [Target, Target][] {
  const pairs: [Target, Target][] = []
  for (const [df, dr] of DIRECTIONS[type] ?? []) {
    const seen: Target[] = []
    let [f, r] = place(from)
    for (;;) {
      const square = squareAt((f += df), (r += dr))
      if (!square) break
      const piece = chess.get(square)
      if (!piece) continue
      if (piece.color === color) break
      seen.push({ type: piece.type, square })
      if (seen.length === 2) { pairs.push([seen[0], seen[1]]); break }
    }
  }
  return pairs
}

const both = (list: Target[], the: string) => {
  const [a, b] = list
  return list.length === 2 && a.type === b.type ? `both ${the === 'the' ? '' : `${the} `}${PIECE_NAME[a.type]}s`
    : list.map((t) => `${the} ${PIECE_NAME[t.type]}`).join(list.length > 2 ? ', ' : ' and ').replace(/, (?=[^,]*$)/, ' and ')
}

/**
 * A fork, skewer, pin, uncovered attack or threat made by this move, as "forks the king and rook".
 * `me` is the side of the person reading, whose pieces are "yours".
 */
export function tactic(move: Move, me?: Color): string | null {
  const us = move.color
  const them = other(us)
  const the = them === me ? 'your' : 'the'
  const after = new Chess(move.after)
  const type = move.promotion ?? move.piece
  const check = after.isCheck()
  const again = asIf(move.after, us)
  const before = new Chess(move.before)
  const worth = VALUE[type]
  const guarded = (t: Target) => after.attackers(t.square, them).length > 0

  if (type !== 'k' && holds(after, move.to)) {
    // Fork: two pieces that this one could really win, the king counting when it is in check.
    const targets: Target[] = []
    for (const row of after.board()) for (const p of row) {
      if (!p || p.color !== them || !after.attackers(p.square, us).includes(move.to)) continue
      if (p.type === 'k' || (p.type !== 'p' && (VALUE[p.type] > worth || !guarded(p)))) targets.push(p)
    }
    if (targets.length > 1) {
      targets.sort((a, b) => (b.type === 'k' ? 99 : VALUE[b.type]) - (a.type === 'k' ? 99 : VALUE[a.type]))
      return `forks ${both(targets, the)}`
    }
    const old = linedUp(before, move.from, type, us).map((pair) => pair.map((t) => t.square).join())
    for (const [front, back] of linedUp(after, move.to, type, us)) {
      if (old.includes([front.square, back.square].join())) continue
      const [f, b] = [front, back].map((t) => (t.type === 'k' ? 99 : VALUE[t.type]))
      const wins = (t: Target) => t.type === 'k' || VALUE[t.type] > worth || !guarded(t)
      if (f < b && f >= 3 && wins(back)) return `pins ${named(front, the)} to ${the} ${PIECE_NAME[back.type]}`
      // After the front piece steps aside, the one behind must really fall.
      if (f > b && b >= 3 && (front.type === 'k' || f > worth) && (b > worth || !guarded(back)) && !near(front, back)) {
        return `skewers ${the} ${PIECE_NAME[front.type]} and the ${PIECE_NAME[back.type]} behind it`
      }
    }
  }

  if (check) {
    const [king] = after.findPiece({ type: 'k', color: them })
    return after.attackers(king, us).includes(move.to) ? null : 'gives a discovered check'
  }
  if (!again) return null
  // A piece that can simply be taken threatens nothing itself.
  const hangs = exchange(after, move.to) > 0
  const next = again.moves({ verbose: true }).filter((m) => !hangs || m.from !== move.to)
  const mate = next.find((m) => m.san.endsWith('#'))
  if (mate && !before.moves().some((san) => san.endsWith('#'))) return `threatens checkmate with ${mate.san.replace('#', '')}`

  let best: { gain: number; text: string } | undefined
  for (const m of next) {
    if (!m.captured) continue
    const gain = captureGain(m)
    if (gain < 1 || gain <= (best?.gain ?? 0)) continue
    if (exchange(before, m.to) >= gain) continue // that was already on the board
    const target = { type: m.captured, square: m.to }
    if (m.from === move.to) best = { gain, text: `attacks ${named(target, the)}` }
    else if (!before.attackers(m.to, us).includes(m.from)) best = { gain, text: `opens an attack on ${named(target, the)} by the ${PIECE_NAME[m.piece]}` }
  }
  return best?.text ?? null
}

/** A king can often step aside and still protect what stood behind it. */
const near = (front: Target, back: Target) => {
  const [[a, b], [c, d]] = [place(front.square), place(back.square)]
  return front.type === 'k' && Math.max(Math.abs(a - c), Math.abs(b - d)) <= 2
}

function capture(move: Move, prior: Move | undefined, reply: string | undefined, me?: Color): string | null {
  if (!move.captured) return null
  const target = named({ type: move.captured, square: move.to }, other(move.color) === me ? 'your' : 'the')
  if (new Chess(move.before).isCheck() && move.piece !== 'k' && !/x/.test(prior?.san ?? '')) return `takes ${target}, the piece giving check`
  if (prior?.captured && prior.to === move.to) return `takes back on ${move.to}`
  const gain = captureGain(move)
  if (gain >= VALUE[move.captured]) return `takes ${target} for free`
  if (gain >= 1) return `wins material by taking ${target}`
  if (gain === 0 && reply?.slice(2, 4) === move.to) {
    return move.piece === move.captured ? `trades ${PIECE_NAME[move.piece]}s` : `trades the ${PIECE_NAME[move.piece]} for the ${PIECE_NAME[move.captured]}`
  }
  return `takes ${target}`
}

/** What the move does for the player's own pieces: answers a check, a mate threat or an attack. */
function safety(move: Move): string | null {
  const us = move.color
  const before = new Chess(move.before)
  const after = new Chess(move.after)
  if (before.isCheck()) return move.captured ? null : move.piece === 'k' ? 'steps out of check' : `blocks the check with the ${PIECE_NAME[move.piece]}`
  const danger = asIf(move.before, other(us))
  if (!danger) return null
  const mate = danger.moves({ verbose: true }).find((m) => m.san.endsWith('#'))
  if (mate && !after.isCheck() && !after.moves().some((san) => san.endsWith('#'))) return `stops the threat of checkmate on ${mate.to}`
  if (after.isCheck() || move.captured) return null
  if (move.piece !== 'k' && move.piece !== 'p' && exchange(danger, move.from) >= 2 && exchange(after, move.to) === 0) {
    return `moves the ${PIECE_NAME[move.piece]} out of danger`
  }
  let saved: Target | undefined
  for (const row of after.board()) for (const p of row) {
    if (!p || p.color !== us || p.type === 'k' || p.square === move.to) continue
    if (!after.attackers(p.square, us).includes(move.to)) continue
    if (exchange(danger, p.square) >= 1 && exchange(after, p.square) === 0 && VALUE[p.type] > (saved ? VALUE[saved.type] : 0)) saved = p
  }
  return saved ? `protects ${named(saved)}` : null
}

/** Where the move puts the piece, and what that is good for. */
function position(move: Move, me?: Color): string | null {
  const { piece, color: us, to, from } = move
  const them = other(us)
  const after = new Chess(move.after)
  const early = Number(move.before.split(' ')[5]) <= 15
  const pieces = after.board().flat().filter((p) => p !== null)
  const pawns = (color: Color, file: string) => pieces.some((p) => p.type === 'p' && p.color === color && p.square[0] === file)
  const [file, rank] = place(to)
  const forward = us === 'w' ? 1 : -1

  if (move.promotion) return `promotes to a ${PIECE_NAME[move.promotion]}`
  if (move.isKingsideCastle() || move.isQueensideCastle()) return 'castles, which makes the king safer and brings the rook into play'

  if (piece === 'p') {
    const blocked = pieces.some((p) => p.type === 'p' && p.color === them &&
      Math.abs(place(p.square)[0] - file) <= 1 && (place(p.square)[1] - rank) * forward > 0)
    const left = 8 - ownRank(to, us)
    if (!blocked && left <= 4) return `pushes a passed pawn, now ${left} ${left === 1 ? 'step' : 'steps'} from promoting`
    const hits = [file - 1, file + 1].map((f) => squareAt(f, rank + forward)).filter((s) => s !== undefined)
    if (early && 'cf'.includes(to[0]) && ownRank(to, us) === 4 && ownRank(from, us) === 2 && !hits.some((s) => after.get(s))) return 'gains space'
    if (early && 'de'.includes(to[0]) && ownRank(to, us) === 4) {
      return ownRank(from, us) === 2 ? 'takes space in the center and opens lines for the pieces behind it' : 'takes space in the center'
    }
    const rival = hits.find((s) => after.get(s)?.type === 'p' && after.get(s)?.color === them)
    if (rival) return `challenges the pawn on ${rival}`
    // Is a knight or bishop kept off a square it could otherwise use?
    const visitor = asIf(move.before, them)?.moves({ verbose: true }).find((m) => 'nb'.includes(m.piece) && hits.includes(m.to) && ownRank(m.to, us) >= 4)
    if (visitor) return `keeps ${them === me ? 'your' : them === 'w' ? "White's" : "Black's"} ${PIECE_NAME[visitor.piece]} off ${visitor.to}`
    return null
  }

  const heavy = pieces.filter((p) => 'qrbn'.includes(p.type)).reduce((sum, p) => sum + VALUE[p.type], 0)
  if (piece === 'k') {
    const middle = (s: Square) => { const [f, r] = place(s); return Math.abs(f - 3.5) + Math.abs(r - 4.5) }
    return heavy <= 20 && middle(to) < middle(from) ? 'brings the king toward the center, where it is strong in an endgame' : null
  }
  if ('nb'.includes(piece) && ownRank(from, us) === 1 && early) {
    const home = us === 'w' ? 1 : 8
    const rights = after.getCastlingRights(us)
    const clear = (files: string) => [...files].every((f) => !after.get(`${f}${home}` as Square))
    const ready = (rights.k && 'fg'.includes(from[0]) && clear('fg')) || (rights.q && 'bcd'.includes(from[0]) && clear('bcd'))
    return `develops the ${PIECE_NAME[piece]}${ready ? ' and clears the way to castle' : ''}`
  }
  if (piece === 'n' && ownRank(to, us) >= 4 && ownRank(to, us) <= 6 &&
    after.attackers(to, us).some((s) => after.get(s)?.type === 'p') &&
    !pieces.some((p) => p.type === 'p' && p.color === them && Math.abs(place(p.square)[0] - file) === 1 && (place(p.square)[1] - rank) * forward > 0)) {
    return `puts the knight on ${to}, where no pawn can chase it away`
  }
  if (piece === 'r' && from[0] !== to[0] && !pawns(us, to[0])) {
    return `puts the rook on the ${pawns(them, to[0]) ? 'half-open' : 'open'} ${to[0]}-file`
  }
  if (piece === 'r' && ownRank(to, us) === 7 && ownRank(from, us) !== 7) return "brings the rook to the seventh rank, behind the opponent's lines"
  const twin = pieces.find((p) => p.type === piece && p.color === them && after.attackers(p.square, us).includes(to) &&
    !new Chess(move.before).attackers(p.square, us).includes(from))
  if (twin && after.attackers(to, us).length && after.attackers(twin.square, them).length && exchange(after, to) === 0) {
    return `offers to trade ${PIECE_NAME[piece]}s`
  }
  // More squares to go to than before, by a clear margin.
  const reach = (fen: string, s: Square) => (asIf(fen, us) ?? new Chess(fen)).moves({ square: s, verbose: true }).length
  if (!after.isCheck()) {
    const [was, is] = [reach(move.before, from), reach(move.after, to)]
    if (is >= was + 3) return `gives the ${PIECE_NAME[piece]} more room: ${is} squares to go to instead of ${was}`
  }
  return null
}

/**
 * What a move does, as "develops the knight and attacks the pawn on e5".
 * `line` is how the engine expects play to go on after it.
 */
export function idea(move: Move, prior?: Move, line: string[] = [], me?: Color): string | null {
  const retaken = !!move.captured && line[0]?.slice(2, 4) === move.to
  const took = capture(move, prior, line[0], me)
  const saved = safety(move)
  // What a piece attacks means little when it is about to be taken back.
  const hit = retaken ? null : tactic(move, me)
  const check = !hit && move.san.endsWith('+') ? 'gives check' : null
  let spot = took && !move.promotion ? null : position(move, me)
  if ((spot?.startsWith('challenges') && hit?.startsWith('attacks')) || ((saved || hit) && spot?.includes('more room'))) spot = null
  const parts = [took, spot, saved, hit ?? check].filter((p) => p !== null)
  // Two ideas are plenty, and a long one stands alone.
  if (parts.length > 2 || (parts.length > 1 && spot && / and |, /.test(spot) && !move.isKingsideCastle() && !move.isQueensideCastle())) {
    parts.splice(parts.indexOf(spot ?? saved ?? took!), 1)
  }
  return parts.length ? parts.slice(0, 2).join(' and ') : null
}

/** For a quiet move: what the engine means to do next. */
export function plan(move: Move, line: string[] = []): string | null {
  if (line.length < 2) return null
  const chess = new Chess(move.after)
  try {
    const [reply, next] = line.slice(0, 2).map((uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }))
    if (next.captured && next.to === reply.to) return `is ready to answer ${reply.san} with ${next.san}`
    if (next.isKingsideCastle() || next.isQueensideCastle()) return 'prepares to castle'
    if (next.from === move.to) return next.captured ? `prepares ${next.san}` : `starts bringing the ${PIECE_NAME[move.piece]} to ${next.to}`
    return `prepares ${next.san}`
  } catch {
    return null // a cut-off line
  }
}

export const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}.`

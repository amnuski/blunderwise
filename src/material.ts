import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const PIECE_NAME: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
}

const taken = (m: Move) =>
  (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0)

/** The pieces a side has taken, smallest first, the way they stand beside its name. */
export const takenBy = (moves: Move[], side: Color): PieceSymbol[] =>
  moves.flatMap((m) => (m.color === side && m.captured ? [m.captured] : [])).sort((a, b) => 'pnbrq'.indexOf(a) - 'pnbrq'.indexOf(b))

/** How many points White's pieces on the board are worth more than Black's. */
export function whiteLead(fen: string): number {
  let lead = 0
  for (const c of fen.split(' ')[0]) {
    const value = VALUE[c.toLowerCase() as PieceSymbol] ?? 0
    lead += c === c.toLowerCase() ? -value : value
  }
  return lead
}

/** Legal captures on one square. Asking only the pieces that reach it is many times faster. */
export const capturesOn = (chess: Chess, square: Square): Move[] =>
  chess.attackers(square, chess.turn())
    .flatMap((from) => chess.moves({ square: from, verbose: true }))
    .filter((m) => m.to === square && m.captured)

/**
 * Static exchange evaluation: what the side to move nets by starting a capture
 * sequence on one square, with both sides free to stop. Uses legal moves, so
 * pins and checks are respected.
 */
export function exchange(chess: Chess, square: Square): number {
  const captures = capturesOn(chess, square)
  if (!captures.length) return 0
  const cheapest = captures.reduce((a, b) => (VALUE[b.piece] < VALUE[a.piece] ? b : a))
  chess.move(cheapest)
  const net = taken(cheapest) - exchange(chess, square)
  chess.undo()
  return Math.max(0, net)
}

/** Net material a capture wins once the opponent has recaptured. */
export function captureGain(move: Move): number {
  if (!move.captured) return 0
  return taken(move) - exchange(new Chess(move.after), move.to)
}

function bestExchange(chess: Chess): number {
  const targets = new Set(
    chess.moves({ verbose: true }).filter((m) => m.captured).map((m) => m.to),
  )
  return Math.max(0, ...[...targets].map((sq) => exchange(chess, sq)))
}

/** The most the side to move could win at once, with mate counting as everything. */
function pressure(chess: Chess): number {
  return chess.moves().some((san) => san.endsWith('#')) ? Infinity : bestExchange(chess)
}

/** Does this move threaten something new: mate, or winning at least a piece for a pawn? */
export function threatens(move: Move): boolean {
  if (/[+#]$/.test(move.san)) return false // a check has to be answered anyway
  const [board, , castling] = move.after.split(' ')
  const again = pressure(new Chess(`${board} ${move.color} ${castling} - 0 1`))
  return again >= 2 && again - pressure(new Chess(move.before)) >= 2
}

export interface Offer { piece: PieceSymbol; square: Square }

/**
 * Does this move leave a piece to be taken for real? Compares what the opponent
 * can grab with what the mover already took and can win back straight away.
 */
export function sacrifice(move: Move): Offer | null {
  const chess = new Chess(move.after)
  let worst = 0
  let offer: Offer | null = null
  for (const reply of chess.moves({ verbose: true })) {
    if (!reply.captured || reply.captured === 'p') continue
    chess.move(reply)
    const loss = taken(reply) - bestExchange(chess)
    chess.undo()
    if (loss > worst) {
      worst = loss
      offer = { piece: reply.captured, square: reply.to }
    }
  }
  return worst - taken(move) >= 2 ? offer : null
}

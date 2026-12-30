/**
 * A bare list of how the pieces can move, for share links only: hundreds of times faster than the
 * full rules. It doesn't look at checks, so a few of its moves aren't legal; every legal one is there.
 *
 * Share links count on the exact order of this list. Never change it.
 */
export interface Position {
  /** a1, b1 … h8. A piece as in a FEN, or '' for an empty square. */
  cells: string[]
  white: boolean
  /** The square a pawn has just jumped over, or -1. */
  passed: number
}

const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]
const STEPS: Record<string, number[][]> = {
  r: STRAIGHT, b: DIAGONAL, q: [...STRAIGHT, ...DIAGONAL], k: [...STRAIGHT, ...DIAGONAL], n: JUMPS,
}
const name = (square: number) => 'abcdefgh'[square % 8] + (Math.floor(square / 8) + 1)
const index = (square: string) => square.charCodeAt(0) - 97 + (Number(square[1]) - 1) * 8
const isWhite = (piece: string) => piece < 'a'

export function position(fen: string): Position {
  const [board, turn, , passed] = fen.split(' ')
  const ranks = board.split('/').map((rank) => [...rank].flatMap((c) => (/\d/.test(c) ? Array<string>(Number(c)).fill('') : [c])))
  return { cells: ranks.reverse().flat(), white: turn === 'w', passed: /^[a-h]/.test(passed ?? '') ? index(passed) : -1 }
}

export const copy = (p: Position): Position => ({ ...p, cells: p.cells.slice() })

export function quickMoves({ cells, white, passed }: Position): string[] {
  const out: string[] = []
  for (let from = 0; from < 64; from++) {
    const piece = cells[from]
    if (!piece || isWhite(piece) !== white) continue
    const kind = piece.toLowerCase(), file = from % 8, rank = Math.floor(from / 8)
    const add = (to: number, extra = '') => { out.push(name(from) + name(to) + extra) }
    if (kind === 'p') {
      const up = white ? 1 : -1
      const step = (to: number) => {
        if (rank + up === 0 || rank + up === 7) for (const extra of 'qrbn') add(to, extra)
        else add(to)
      }
      const ahead = from + 8 * up
      if (cells[ahead] === '') {
        step(ahead)
        if (rank === (white ? 1 : 6) && !cells[ahead + 8 * up]) add(ahead + 8 * up)
      }
      for (const side of [-1, 1]) {
        if (file + side < 0 || file + side > 7) continue
        const to = ahead + side
        if (to === passed || (cells[to] && isWhite(cells[to]) !== white)) step(to)
      }
      continue
    }
    for (const [dx, dy] of STEPS[kind]) {
      for (let x = file + dx, y = rank + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) {
        const to = y * 8 + x
        if (!cells[to] || isWhite(cells[to]) !== white) add(to)
        if (cells[to] || kind === 'k' || kind === 'n') break
      }
    }
    if (kind === 'k' && from === (white ? 4 : 60)) {
      const rook = white ? 'R' : 'r'
      if (cells[from + 3] === rook && !cells[from + 1] && !cells[from + 2]) add(from + 2)
      if (cells[from - 4] === rook && !cells[from - 1] && !cells[from - 2] && !cells[from - 3]) add(from - 2)
    }
  }
  return out
}

export function quickPlay(p: Position, move: string) {
  const { cells } = p
  const from = index(move), to = index(move.slice(2))
  const piece = cells[from], kind = piece.toLowerCase()
  if (kind === 'p' && to === p.passed) cells[to + (p.white ? -8 : 8)] = ''
  if (kind === 'k' && Math.abs(to - from) === 2) {
    const corner = to > from ? from + 3 : from - 4
    cells[(from + to) / 2] = cells[corner]
    cells[corner] = ''
  }
  cells[to] = move[4] ? (p.white ? move[4].toUpperCase() : move[4]) : piece
  cells[from] = ''
  p.passed = kind === 'p' && Math.abs(to - from) === 16 ? (from + to) / 2 : -1
  p.white = !p.white
}

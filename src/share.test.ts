import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { copy, position, quickMoves, quickPlay } from './quickmoves'
import { pack, unpack } from './share'
import type { SavedReview } from './types'

const START = new Chess().fen()
/** A real link, kept to prove that links already sent keep working. Never replace it. */
const FIRST = '11KPmaVf9wcwmHSbJl2VIJ5vS38C3tIGSHszP4EbcvDGQujy7BuwUQ730gO8Hoy92AbEcUG5TADW'
/** The same "random" numbers every time. */
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

/** A made-up review of a random game, with everything a real one can contain. */
function made(seed: number, plies: number, startFen = START): SavedReview {
  const roll = dice(seed), any = (n: number) => Math.floor(roll() * n)
  const chess = new Chess(startFen)
  const line = (from: string, first: string | undefined, length: number) => {
    const board = new Chess(from), pv: string[] = []
    while (pv.length < length && !board.isGameOver()) {
      const all = board.moves()
      pv.push(board.move(pv.length || !first ? all[any(all.length)] : first).lan)
    }
    return { ...(any(8) ? { cp: any(3000) - 1500 } : { mate: any(20) - 10 || 1 }), pv }
  }
  const evals: SavedReview['evals'] = [], moves: string[] = []
  for (;;) {
    const all = chess.moves()
    if (!all.length || chess.isInsufficientMaterial()) {
      evals.push({ depth: 0, lines: [], over: chess.isCheckmate() ? (chess.turn() === 'w' ? 'black' : 'white') : 'draw' })
      break
    }
    const next = all[any(all.length)]
    evals.push({ depth: 15, lines: [line(chess.fen(), any(2) ? next : undefined, 8), ...(all.length > 1 ? [line(chess.fen(), undefined, 3)] : [])] })
    if (moves.length === plies) break
    moves.push(chess.move(next).lan)
  }
  return {
    id: `id${seed}`, startFen, moves, evals, depth: 15, savedAt: 1, me: ([undefined, 'w', 'b'] as const)[seed % 3],
    clocks: moves.map((_, i) => (seed % 4 === 0 || i === 5 ? undefined : seed % 4 === 1 ? '1:02:03' : `0${any(9)}:${10 + any(49)}`)),
    meta: {
      white: 'Zoë “Queen” 王', black: 'b_l-ack', result: '½-½', whiteElo: '1871', blackElo: undefined, date: '2026.12.30', timeControl: '180+2',
      url: [undefined, 'https://www.chess.com/game/live/123456789', 'https://lichess.org/abcdEFGH', 'https://example.com/a?b=1'][seed % 4],
    },
  }
}
const plain = (r: SavedReview | null) => r && JSON.parse(JSON.stringify({ ...r, savedAt: 0 }))
const same = (r: SavedReview) => expect(plain(unpack(pack(r)))).toEqual(plain(r))

describe('share links', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('brings back everything in review %i', (seed) => same(made(seed, 24)), 20_000)
  it('copes with promotions, taking en passant, castling and unusual starts', () => {
    same(made(3, 30, 'r3k2r/1P4P1/8/3pP3/8/8/1p4p1/R3K2R w KQkq d6 0 1'))
    same(made(5, 30, 'r3k2r/8/8/8/3pP3/8/1p4p1/R3K2R b KQkq e3 0 1'))
    same(made(7, 40, '8/8/8/4k3/8/8/4R3/4K3 w - - 0 1'))
  }, 20_000)
  it('uses only letters and digits', () => expect(pack(made(2, 40))).toMatch(/^[0-9A-Za-z]+$/))
  it('still opens a link made with the first version', () => {
    const r = unpack(FIRST)!
    expect([r.moves.join(' '), r.meta.white, r.meta.black, r.depth, r.me, r.clocks[1], r.evals[4].over, r.evals[1].lines[0]])
      .toEqual(['f2f3 e7e5 g2g4 d8h4', 'Ann', 'Bo', 15, 'b', '09:55', 'black', { cp: -20, pv: ['e7e5', 'd2d4'] }])
  })
  it('refuses links that are cut short, changed or made up', () => {
    const link = pack(made(4, 40))
    for (const bad of ['', '1', '1abc', 'hello', link.slice(0, -1), link.slice(0, 500), link.slice(1), link + 'a', `2${link.slice(1)}`, link.replace(/.$/, '-'), '%E0%A4%A'])
      expect(unpack(bad)).toBeNull()
  })
})

describe('quick moves', () => {
  it('lists every legal move, once, and plays it like the full rules', () => {
    for (let seed = 20; seed < 28; seed++) {
      const roll = dice(seed)
      const chess = new Chess(seed % 2 ? START : 'r3k2r/pPppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPpP/R3K2R w KQkq - 0 1')
      const quick = position(chess.fen())
      for (let i = 0; i < 60 && !chess.isGameOver(); i++) {
        const legal = chess.moves({ verbose: true }), list = quickMoves(quick)
        expect(new Set(list).size).toBe(list.length)
        expect(legal.filter((m) => !list.includes(m.lan))).toEqual([])
        const { lan } = chess.move(legal[Math.floor(roll() * legal.length)])
        const before = JSON.stringify(quick)
        quickPlay(copy(quick), lan)
        expect(JSON.stringify(quick)).toBe(before)
        quickPlay(quick, lan)
        expect(quick.cells).toEqual(position(chess.fen()).cells)
      }
    }
  }, 30_000)
})

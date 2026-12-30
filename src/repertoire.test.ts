import { Chess } from 'chess.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { goodReplies, learn, memories, nextIn, positions, repertoire, route, wantedToday } from './repertoire'
import { dayNumber } from './trainer'
import type { Eval, SavedReview, Side } from './types'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k),
})
const book = vi.hoisted(() => ({} as Record<string, string>))
vi.mock('./book', () => ({ openings: async () => book }))
const name = (moves: string, opening: string) => {
  const chess = new Chess()
  moves.split(' ').forEach((san, i, all) => { chess.move(san); book[chess.fen().split(' ').slice(0, 3).join(' ')] ??= i === all.length - 1 ? opening : '' })
}
name('e4 e5 Nf3 Nc6', 'C44 King\'s Knight Opening: Normal Variation')
name('e4 c5', 'B20 Sicilian Defense')

/** A game with level scores, except after the moves marked with "?", which cost the mover five pawns. */
function game(id: string, sans: string, me: Side = 'w', depth = 15): SavedReview {
  const chess = new Chess()
  const moves: string[] = []
  const evals: Eval[] = []
  let cp = 0
  const look = () => evals.push({ depth, lines: [{ cp, pv: [chess.moves({ verbose: true }).at(-1)!.lan] }] })
  look()
  for (const san of sans.split(' ')) {
    const move = chess.move(san.replace('?', ''))
    if (san.endsWith('?')) cp += move.color === 'w' ? -500 : 500
    moves.push(move.lan)
    look()
  }
  return { id, me, savedAt: 1, depth, startFen: new Chess().fen(), moves, evals, clocks: [], meta: { white: 'W', black: 'B', result: '*' } }
}
const save = (...list: SavedReview[]) => kept.set('blunderwise:reviews', JSON.stringify(list))
const sans = (list: { move: { san: string } }[]) => list.map((r) => r.move.san)

beforeEach(() => kept.clear())

describe('the opening tree', () => {
  it('groups games by colour and opening, with all games first', async () => {
    save(game('a', 'e4 e5 Nf3 Nc6 Bc4'), game('b', 'e4 e5 Nf3 Nc6 Bb5'), game('c', 'e4 c5 Nf3'), game('d', 'e4 c5 Nf3 d6', 'b'))
    const { openings } = await repertoire()
    expect(openings.map((o) => [o.side, o.name, o.games])).toEqual([
      ['w', undefined, 3], ['w', "King's Knight Opening", 2], ['w', 'Sicilian Defense', 1], ['b', 'Sicilian Defense', 1],
    ])
  })
  it('ends a line at the first move that goes wrong, and never teaches it', async () => {
    save(game('a', 'd4 d5 g4? Bxg4 Nc3 Nf6'), game('b', 'd4 d5 g4? e5 Nc3'), game('c', 'd4 Nf6 c4 e6 Nc3'))
    const [all] = (await repertoire()).openings
    // First move, after 1...d5, after 1...Nf6 and after 2...e6. What came after 2. g4 can't be reached.
    expect(positions(all.root, 'w').size).toBe(4)
    const afterD5 = all.root.replies.get('d2d4')!.to.replies.get('d7d5')!.to
    expect(goodReplies(afterD5)).toEqual([])
    expect(afterD5.replies.get('g2g4')!.games).toBe(2)
  })
  it('accepts opening theory even when the engine is not fond of it', async () => {
    save(game('a', 'e4? e5 Nf3'))
    expect(sans(goodReplies((await repertoire()).openings[0].root))).toEqual(['e4'])
  })
  it('goes where most is left to train, and otherwise where most games went', async () => {
    save(game('a', 'd4 d5 c4 e6 Nc3 Nf6 Bg5'), game('b', 'd4 Nf6 c4'), game('c', 'd4 Nf6 c4'))
    const { root } = (await repertoire()).openings[0]
    const reply = root.replies.get('d2d4')!.to
    expect(route(reply, 'w', () => true)!.move.san).toBe('d5')
    expect(route(reply, 'w', () => false)!.move.san).toBe('Nf6')
  })
  it('trusts the deepest look at a position', async () => {
    save(game('a', 'd4 d5 c4', 'w', 12), game('b', 'd4 d5 c4', 'w', 18), game('c', 'd4 d5 c4', 'w', 15))
    expect((await repertoire()).openings[0].root.replies.get('d2d4')!.to.eval.depth).toBe(18)
  })
  it('only looks at the first ten moves', async () => {
    const shuffle = Array.from({ length: 15 }, (_, i) => (i % 2 ? 'Ng1 Ng8' : 'Nf3 Nf6')).join(' ')
    save(game('a', shuffle))
    let depth = 0
    for (let n = (await repertoire()).openings[0].root; n.replies.size; depth++) n = [...n.replies.values()][0].to
    expect(depth).toBe(20)
  })
  it('leaves out unknown players, set-up positions and damaged reviews', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    save({ ...game('a', 'd4 d5'), me: undefined, meta: { white: 'X', black: 'Y', result: '*' } }, { ...game('b', 'd4 d5'), startFen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1' }, { ...game('c', 'd4 d5'), moves: ['e2e5'] })
    expect(await repertoire()).toEqual({ games: 3, openings: [] })
  })
})

describe('what is known', () => {
  it('asks new and due positions, and says when the first comes back', async () => {
    save(game('a', 'd4 d5 c4 e6'))
    const [o] = (await repertoire()).openings
    const keys = [...positions(o.root, 'w')]
    expect(keys).toHaveLength(2)
    learn(keys[0], true)
    expect(keys.map(wantedToday())).toEqual([false, true])
    learn(keys[1], false)
    expect(positions(o.root, 'w', wantedToday()).size).toBe(0)
    expect(nextIn(o)).toBe(1)
    expect(keys.map(wantedToday(memories(), dayNumber() + 1))).toEqual([false, true])
    expect(keys.map(wantedToday(memories(), dayNumber() + 3))).toEqual([true, true])
  })
  it('works when what was stored is damaged', () => {
    kept.set('blunderwise:openings', '{oops')
    expect(wantedToday()('x')).toBe(true)
  })
})

import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { explain } from './explain'
import { gradeGame } from './grade'
import { attemptText } from './practice'
import type { Eval, Line, Side } from './types'
import { compare } from './why'

const at = (...lines: Line[]): Eval => ({ depth: 15, lines })
const play = (fen: string, san: string) => new Chess(fen).move(san)

/** Grades one move. The first line is the engine's choice, the second how play goes on after the move. */
function told(fen: string, uci: string, best: Line, reply: Line, me?: Side) {
  const evals = [at(best), at(reply)]
  return explain(gradeGame({ startFen: fen, moves: [uci] }, evals, {}).moves[0], evals[0], evals[1], { me })
}

// From a real game: 7... Bf7 loses the pawn on c4, 7... dxe4 keeps the balance.
const pawn = 'r2qkbnr/pp2p1pp/2n1bp2/3p4/2pPPP2/2P2N2/PP1N2PP/R1BQKB1R b KQkq - 0 7'
const best: Line = { cp: 90, pv: ['d5e4', 'd2e4', 'e6d5', 'e4d2', 'b7b5', 'a2a4', 'a7a6'] }
const reply: Line = { cp: 320, pv: ['e4d5', 'f7d5', 'f1c4', 'e7e6', 'e1g1', 'a8c8', 'd1e2'] }

describe('why a move was bad', () => {
  it('follows the line to the pawn that falls, and tells only that', () => {
    expect(told(pawn, 'e6f7', best, reply, 'b')).toBe('Loses a pawn.')
  })
  it('says nothing about material that the better move loses too', () => {
    const same: Line = { cp: 90, pv: ['e7e6', 'e4d5', 'e6d5', 'f1c4', 'd5c4', 'd2c4', 'a7a6'] }
    expect(compare(play(pawn, 'Bf7'), reply.pv, same.pv).lost).toBeNull()
  })
  it('does not count a pawn that is won back, or one taken as the line ends', () => {
    expect(compare(play(pawn, 'Bf7'), reply.pv.slice(0, 3), best.pv).lost).toBeNull()
    // Each side takes a pawn, unless White has none to take.
    const rooks = (white: string) => compare(play(`2r3k1/3p4/8/8/8/8/${white}/3R2K1 b - - 0 30`, 'Kh8'),
      ['g1h1', 'h8g8', 'd1d7', 'c8c2', 'd7d1', 'c2c8'], ['c8d8', 'g1h1', 'g8h8', 'h1g1'])
    expect(rooks('2P5').lost).toBeNull()
    expect(rooks('8').lost?.gain).toBe(1)
  })
  it('counts an exchange the last move was part of', () => {
    // White has just taken a knight; taking back is not winning a bishop.
    const fen = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4'
    const prior = play(fen, 'Bxc6')
    expect(compare(play(prior.after, 'a6'), ['c6a4', 'b7b5', 'a4b3'], ['d7c6', 'e1g1', 'f8d6'], prior).lost).toBeNull()
    expect(compare(play(prior.after, 'dxc6'), ['f3e5', 'd8d4', 'e5f3', 'd4e4'], ['b7c6', 'f3e5'], prior).lost).toBeNull()
  })
  it('survives a line that cannot be played', () => {
    expect(compare(play(pawn, 'Bf7'), ['a1a8'], best.pv)).toEqual({ lost: null, missed: null })
    expect(compare(play(pawn, 'Bf7'), [], [])).toEqual({ lost: null, missed: null })
  })
  it('speaks to the player in every kind of sentence', () => {
    expect(told(pawn, 'a7a6', best, { cp: 320, pv: ['a2a3'] }, 'b')).toBe('You go from a little worse to clearly worse.')
    expect(told(pawn, 'a7a6', best, { cp: 320, pv: ['a2a3'] }, 'w')).toMatch(/^Black goes from/)
    const knight = '4k3/8/8/2b5/8/8/8/2B1K3 w - - 0 1'
    expect(told(knight, 'c1a3', { cp: 0, pv: ['c1d2'] }, { cp: -500, pv: ['c5a3'] }, 'w')).toBe('Loses your bishop on a3.')
    expect(told(knight, 'c1a3', { cp: 0, pv: ['c1d2'] }, { cp: -500, pv: ['c5a3'] }, 'b')).toBe('Loses the bishop on a3.')
  })
  it('says what a move allows without naming the reply', () => {
    // 1... Kd7 lets the knight fork, 1... Nf6 lets the bishop pin.
    expect(told('r3k3/8/8/3N4/8/8/8/4K3 b - - 0 1', 'a8b8', { cp: 0, pv: ['a8a1'] }, { cp: 300, pv: ['d5c7', 'e8d7'] }, 'b')).not.toMatch(/Nc7|Ra1/)
    expect(told('3qk3/8/8/3n4/8/8/8/2B1K3 b - - 0 1', 'd5f6', { cp: -600, pv: ['d5c3'] }, { cp: -200, pv: ['c1g5', 'e8e7'] }, 'b'))
      .toBe('Allows a pin of your knight on f6 to your queen.')
  })
  it('says when a piece was taken with the wrong one', () => {
    // Both the pawn and the rook can take the queen on f4.
    expect(told('4k3/8/8/8/5q2/6P1/8/4KR2 w - - 0 1', 'f1f4', { cp: 900, pv: ['g3f4', 'e8d7'] }, { cp: 500, pv: ['e8d7', 'e1e2'] }, 'w'))
      .toBe('Takes the queen with the wrong piece.')
  })
  it('explains a wrong answer in practice without giving the right one away', () => {
    const evals = [at(best), at(reply)]
    const [g] = gradeGame({ startFen: pawn, moves: ['a7a6'] }, evals, {}).moves
    const text = attemptText({ stage: 'wrong', attempt: play(pawn, 'Bf7'), after: at(reply) }, g, evals[0], evals[1], 'b')
    expect(text).toBe('Loses a pawn.')
    expect(attemptText({ stage: 'ask' }, g, evals[0], evals[1], 'b')).toMatch(/^You played a6 here/)
    expect(attemptText({ stage: 'ask' }, g, evals[0], evals[1])).toMatch(/^Black played a6 here/)
  })
})

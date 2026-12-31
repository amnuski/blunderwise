import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { silentDelay } from './autoplay'
import { engineCount, goCommand, parseInfo } from './engine'
import { consequence, explain, lineSan, lineScore } from './explain'
import { accuracyOf, bookKey, gradeGame, moveAccuracy, whiteChance } from './grade'
import { iconOf } from './grades'
import { idea, tactic } from './ideas'
import { captureGain, sacrifice, takenBy, whiteLead } from './material'
import { gameRating } from './rating'
import { gameUrl, lichessGameId, parseGame } from './sources'
import { exercise, judge, practiceMoves, resultText, unaided } from './practice'
import { cueOf, soundOf } from './sound'
import { faultText, lowTime, moveTimes, rushTime, shortTime, timeAdvice, timeControl, timeFault } from './time'
import { spoken } from './voice'
import type { Eval, Line } from './types'

const START = new Chess().fen()
const at = (...lines: Line[]): Eval => ({ depth: 15, lines })
const play = (fen: string, san: string) => new Chess(fen).move(san)

describe('material', () => {
  it('sees through defended and undefended captures', () => {
    // Queen takes a pawn guarded by a pawn: +1 -9.
    expect(captureGain(play('4k3/8/2p5/3p4/8/8/3Q4/4K3 w - - 0 1', 'Qxd5'))).toBe(-8)
    expect(captureGain(play('4k3/8/8/3n4/8/8/3Q4/4K3 w - - 0 1', 'Qxd5'))).toBe(3)
  })
  it("recognises Morphy's queen sacrifice", () => {
    const m = play('4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16', 'Qb8+')
    expect(sacrifice(m)).toEqual({ piece: 'q', square: 'b8' })
  })
  it('does not call an even trade a sacrifice', () => {
    const m = play('r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'Bxc6')
    expect(sacrifice(m)).toBeNull()
  })
})

describe('taken pieces', () => {
  const after = (sans: string, fen = START) => {
    const chess = new Chess(fen)
    for (const san of sans.split(' ')) chess.move(san)
    return { moves: chess.history({ verbose: true }), lead: whiteLead(chess.fen()) }
  }
  it('lists what each side took, smallest first, and who is ahead', () => {
    const { moves, lead } = after('e4 d5 exd5 Qxd5 Nc3 Qxg2 Bxg2')
    expect(takenBy(moves, 'w')).toEqual(['p', 'q'])
    expect(takenBy(moves, 'b')).toEqual(['p', 'p'])
    expect(lead).toBe(8)
    expect(whiteLead(START)).toBe(0)
  })
  it('counts a pawn taken in passing, and a new queen as a queen', () => {
    const passing = after('e4 a6 e5 d5 exd6')
    expect(takenBy(passing.moves, 'w')).toEqual(['p'])
    expect(passing.lead).toBe(1)
    const queen = after('a8=Q', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1')
    expect(takenBy(queen.moves, 'w')).toEqual([])
    expect(queen.lead).toBe(9)
  })
})

describe('scores', () => {
  it('maps evaluations to win chances', () => {
    expect(whiteChance({ cp: 0, pv: [] })).toBe(50)
    expect(whiteChance({ mate: -3, pv: [] })).toBe(0)
    expect(whiteChance({ cp: 100, pv: [] })).toBeCloseTo(59.1, 1)
    expect(moveAccuracy(0)).toBeCloseTo(100, 1)
  })
  it('reads engine output from White’s side and skips bounds', () => {
    expect(parseInfo('info depth 12 seldepth 17 multipv 2 score cp 30 nodes 9 nps 1 time 3 pv e7e5 g1f3', -1))
      .toEqual({ rank: 1, depth: 12, line: { cp: -30, pv: ['e7e5', 'g1f3'] } })
    expect(parseInfo('info depth 12 seldepth 17 multipv 1 score cp 30 lowerbound nodes 9 pv e7e5', 1)).toBeNull()
  })
  it('formats scores and lines', () => {
    expect(lineScore({ cp: -154, pv: [] })).toBe('-1.5')
    expect(lineScore({ mate: -2, pv: [] })).toBe('-M2')
    expect(lineSan(START, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3')
  })
})

describe('grading', () => {
  // 1. f3 e5 2. g4 Qh4#
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4']
  const evals: Eval[] = [
    at({ cp: 30, pv: ['e2e4'] }, { cp: 28, pv: ['d2d4'] }),
    at({ cp: -60, pv: ['e7e5'] }, { cp: -50, pv: ['d7d5'] }),
    at({ cp: -70, pv: ['e2e4'] }, { cp: -80, pv: ['b1c3'] }),
    at({ mate: -1, pv: ['d8h4'] }, { cp: -150, pv: ['d7d5'] }),
    { depth: 0, lines: [], over: 'black' },
  ]
  it("grades fool's mate", () => {
    const r = gradeGame({ startFen: START, moves }, evals, {})
    expect(r.moves.map((m) => m.grade)).toEqual(['inaccuracy', 'best', 'blunder', 'best'])
    expect(explain(r.moves[2], evals[2], evals[3])).toBe('Allows a forced mate in 1.')
    expect(r.accuracy.b!).toBeGreaterThan(99)
    expect(r.accuracy.w!).toBeLessThan(60)
    expect(accuracyOf({ startFen: START, moves }, evals)).toEqual(r.accuracy)
  })
  it('does not describe a recapture as winning a piece', () => {
    // 1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3
    const line = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'd2d4', 'c8g4', 'd4e5', 'g4f3']
    const e = [...line.map((m) => at({ cp: 90, pv: [m] })), at({ cp: 190, pv: ['d1f3'] })]
    e[7] = at({ cp: 90, pv: ['b8d7'] }, { cp: 120, pv: ['d8d7'] })
    const r = gradeGame({ startFen: START, moves: line }, e, {})
    expect(r.moves[7].grade).toBe('inaccuracy')
    expect(explain(r.moves[7], e[7], e[8])).not.toMatch(/wins|Loses/)
  })
  it('labels theory until the game leaves it', () => {
    const f3 = play(START, 'f3').after
    const r = gradeGame({ startFen: START, moves }, evals, { [bookKey(f3)]: 'A00 Barnes Opening' })
    expect(r.moves[0].grade).toBe('book')
    expect(r.moves[1].grade).toBe('best')
    expect(r.opening).toBe('A00 Barnes Opening')
  })
})

describe('tricky moves', () => {
  // Grades one move that costs about 4%, answered best by `reply`, with a runner-up worth `other`.
  const grade = (fen: string, uci: string, reply: string, other: number, cost = 45) => {
    const evals = [
      at({ cp: 40, pv: ['a2a3'] }, { cp: 30, pv: ['h2h3'] }),
      at({ cp: 40 - cost, pv: [reply] }, { cp: other, pv: ['a7a6'] }),
    ]
    const [g] = gradeGame({ startFen: fen, moves: [uci] }, evals, {}).moves
    return { grade: g.grade, text: explain(g, evals[0], evals[1]) }
  }
  const mate = 'r1bqkbnr/pppp1ppp/2n5/8/2B1P3/2p2N2/PP3PPP/RNBQK2R w KQkq - 0 6' // Qd5 threatens Qxf7#
  const liver = 'r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6' // Nxf7 offers the knight

  it('rewards a threat or a sacrifice that only one reply answers', () => {
    expect(grade(mate, 'd1d5', 'g8h6', 300)).toEqual({ grade: 'tricky', text: 'Threatens checkmate on f7, and only one reply answers it well.' })
    expect(grade(liver, 'g5f7', 'd8f6', 300)).toEqual({ grade: 'tricky', text: 'Offers the knight on f7, and only one reply answers it well.' })
  })
  it('needs a real problem for the opponent', () => {
    expect(grade(mate, 'd1d5', 'g8h6', 10).grade).toBe('good') // other replies are fine too
    expect(grade(liver, 'g5f7', 'e8f7', 300).grade).toBe('good') // taking the piece is the answer
    expect(grade(mate, 'b1a3', 'g8h6', 300).grade).toBe('good') // no threat
    expect(grade(mate, 'd1d5', 'g8h6', 500, 250).grade).toBe('blunder') // costs too much
  })
})

describe('icons', () => {
  it('gives checkmate its own icon, but not check or a brilliant mate', () => {
    expect(iconOf('best', 'Rd8#')).toBe('checkmate')
    expect(iconOf('best', 'Rd8+')).toBe('best')
    expect(iconOf('brilliant', 'Qg7#')).toBe('brilliant')
  })
})

describe('sound and voice', () => {
  it('picks a sound for each kind of move', () => {
    expect(soundOf(play(START, 'e4'), 'w')).toBe('move')
    expect(soundOf(play(START, 'e4'), 'b')).toBe('opponent')
    expect(soundOf(play('4k3/8/8/3n4/8/8/3Q4/4K3 w - - 0 1', 'Qxd5'), 'w')).toBe('capture')
    expect(soundOf(play('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'O-O'), 'w')).toBe('castle')
    expect(soundOf(play('4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1', 'Qe2+'), 'w')).toBe('check')
  })
  it('gives only brilliant, great and blunder moves their own cue', () => {
    expect((['brilliant', 'great', 'tricky', 'blunder'] as const).map(cueOf)).toEqual(['brilliant', 'great', 'tricky', 'blunder'])
    expect((['best', 'book', 'mistake', 'miss', undefined] as const).map(cueOf)).toEqual(Array(5).fill(undefined))
  })
  it('reads notation as words', () => {
    expect(spoken('Nxb5+. Great move.')).toBe('knight takes B5 check. Great move.')
    expect(spoken('Nbd7')).toBe('knight B to D7')
    expect(spoken('R1xe2')).toBe('rook 1 takes E2')
    expect(spoken('cxb5')).toBe('C takes B5')
    expect(spoken('O-O-O')).toBe('castles queenside')
    expect(spoken('e8=Q#')).toBe('E8 promoting to a queen checkmate')
    expect(spoken('Offers the queen on b8, and the engine agrees it works.')).toBe('Offers the queen on B8, and the engine agrees it works.')
    expect(spoken('Allows a forced mate in 3.')).toBe('Allows a forced mate in 3.')
  })
})

describe('game rating', () => {
  it('matches the calibration data for typical games', () => {
    expect(gameRating(76.5, 40, '1700')).toBe(1700)
    expect(gameRating(59, 40, '700')).toBe(700)
  })
  it('rises with accuracy and stays in range', () => {
    const all = Array.from({ length: 101 }, (_, a) => gameRating(a, 40, '1500')!)
    expect(all.every((r, i) => !i || r >= all[i - 1])).toBe(true)
    expect([all[0], all[100]]).toEqual([800, 2350])
  })
  it('tells apart two players who performed almost equally', () => {
    expect(gameRating(57, 40, '1812')).toBe(1220)
    expect(gameRating(53.1, 40, '1862')).toBe(1180)
  })
  it('gives nothing for very short games', () => {
    expect(gameRating(95, 6, '1500')).toBeNull()
    expect(gameRating(null, 40)).toBeNull()
  })
})

describe('auto-play', () => {
  it('lingers on moves worth reading about, within limits', () => {
    expect(silentDelay('book', 'x'.repeat(200), 1)).toBe(1500)
    expect(silentDelay('blunder', 'x'.repeat(80), 1)).toBe(5200)
    expect(['x'.repeat(10), 'x'.repeat(50), 'x'.repeat(300)].map((t) => silentDelay('best', t, 1))).toEqual([1800, 2700, 4500])
    expect(silentDelay('blunder', 'Checkmate.', 1)).toBe(3000)
    expect(silentDelay('mistake', 'x'.repeat(900), 1)).toBe(8000)
    expect(silentDelay('blunder', 'x'.repeat(80), 2)).toBe(2600)
  })
})

describe('practice', () => {
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4']
  const evals: Eval[] = [
    at({ cp: 30, pv: ['e2e4'] }, { cp: 28, pv: ['d2d4'] }),
    at({ cp: -60, pv: ['e7e5'] }, { cp: -50, pv: ['d7d5'] }),
    at({ cp: -70, pv: ['e2e4'] }, { cp: -80, pv: ['b1c3'] }),
    at({ mate: -1, pv: ['d8h4'] }, { cp: -150, pv: ['d7d5'] }),
    { depth: 0, lines: [], over: 'black' },
  ]
  const report = gradeGame({ startFen: START, moves }, evals, {})
  const before = report.moves[2].move.before

  it('picks the serious mistakes of one side', () => {
    expect(practiceMoves(report, 'w').map((g) => g.move.san)).toEqual(['g4'])
    expect(practiceMoves(report, 'b')).toEqual([])
  })
  it('accepts any good move and refuses poor ones', () => {
    expect(judge(play(before, 'e4'), evals[2], at({ cp: -200, pv: ['d8h4'] }))).toEqual({ grade: 'best', solved: true })
    expect(judge(play(before, 'Nh3'), evals[2], at({ cp: -100, pv: ['d7d5'] }))).toEqual({ grade: 'good', solved: true })
    expect(judge(play(before, 'h3'), evals[2], at({ cp: -170, pv: ['d7d5'] })).solved).toBe(false)
    expect(judge(play(before, 'g4'), evals[2], evals[3])).toEqual({ grade: 'blunder', solved: false })
  })
  it('explains a wrong try without giving the answer', () => {
    expect(consequence(play(before, 'g4'), evals[3])).toBe('Allows a forced mate in 1.')
    expect(consequence(play(before, 'h3'), at({ cp: -170, pv: ['d7d5'] }))).toBeNull()
  })
  it('counts only unaided answers', () => {
    const e = exercise(report.moves[2])
    expect([resultText(e), unaided(e)]).toEqual(['', false])
    expect(resultText({ ...e, tries: 2, result: 'solved' })).toBe('Solved in 2 tries')
    expect(unaided({ ...e, tries: 2, result: 'solved' })).toBe(true)
    expect(unaided({ ...e, hinted: true, result: 'solved' })).toBe(false)
  })
})

describe('import', () => {
  it('finds the address of a game, which saved reviews are matched by', () => {
    const chessCom = '[Event "Live Chess"]\n[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/a1-b2"]\n\n1. e4 *'
    expect(gameUrl(chessCom)).toBe('https://www.chess.com/game/live/a1-b2')
    expect(parseGame(chessCom).meta.url).toBe('https://www.chess.com/game/live/a1-b2')
    expect(gameUrl('[Site "https://lichess.org/abcd1234"]\n\n1. e4 *')).toBe('https://lichess.org/abcd1234')
    expect(gameUrl('1. e4 e5')).toBeUndefined()
  })
  it('reads a chess.com PGN with clocks', () => {
    const g = parseGame('[White "a"]\n[Black "b"]\n[Result "0-1"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:58.3]} 0-1')
    expect(g.moves).toEqual(['e2e4', 'e7e5'])
    expect(g.clocks).toEqual(['03:00', '02:58'])
    expect(g.meta.result).toBe('0-1')
  })
  it('rejects text that is not a game', () => {
    expect(() => parseGame('hello there')).toThrow()
    expect(() => parseGame('')).toThrow()
  })
  it('finds Lichess game ids but not user names', () => {
    expect(lichessGameId('https://lichess.org/q7ZvsdUF/black#12')).toBe('q7ZvsdUF')
    expect(lichessGameId('https://lichess.org/q7ZvsdUFabcd')).toBe('q7ZvsdUF')
    expect(lichessGameId('thibault')).toBeUndefined()
  })
})

describe('speed', () => {
  it('limits runaway positions, with more room at deeper levels', () => {
    expect([13, 15, 18].map(goCommand)).toEqual(['go depth 13 nodes 444444', 'go depth 15 nodes 1000000', 'go depth 18 nodes 3375000'])
  })
  it('uses one engine per real core, never none and never more than there are positions', () => {
    expect([1, 2, 8, 12, 32].map((threads) => engineCount(threads, 80))).toEqual([1, 1, 4, 6, 6])
    expect(engineCount(8, 2)).toBe(2)
  })
})

describe('time per move', () => {
  const game = (timeControl: string | undefined, clocks: (string | undefined)[], url?: string) =>
    ({ clocks, meta: { white: 'a', black: 'b', result: '', timeControl, url } })
  const spent = (...args: Parameters<typeof game>) => moveTimes(game(...args))?.map((t) => t?.spent)

  it('works out the time from the clocks, with and without added time', () => {
    expect(spent('600', ['09:58', '09:50', '09:30', '09:50'])).toEqual([2, 10, 28, 0])
    expect(spent('180+2', ['03:00', '02:57', '02:50', '02:59'])).toEqual([2, 5, 12, 0])
    expect(spent('5400+30', ['1:30:20', '1:29:00', '58:50', '1:29:30'])).toEqual([10, 90, 1920, 0])
  })
  it('never invents a time', () => {
    expect(spent('600', ['09:58', '09:50', undefined, '09:40', '09:00', '09:39'])).toEqual([2, 10, undefined, 10, undefined, 1])
    expect(spent('600', ['09:50', '09:50', '10:04', '09:50'])).toEqual([10, 10, 0, 0]) // the opponent gave extra time
    expect(spent('600', [undefined, undefined])).toBeUndefined()
    expect(spent('600', ['09:50'])).toBeUndefined()
    for (const control of [undefined, '1/86400', '40/7200:3600', '-', '0']) expect(spent(control, ['1:00', '1:00'])).toBeUndefined()
  })
  it('knows berserk on Lichess: half the clock and no added time', () => {
    expect(spent('180+2', ['01:30', '03:00', '01:25', '02:52'], 'https://lichess.org/abcd1234')).toEqual([0, 2, 5, 10])
  })
  it('blames the clock only for mistakes, and never calls bullet rushed', () => {
    const rapid = timeControl('600')!
    expect([lowTime(rapid), rushTime(rapid)]).toEqual([60, 3])
    const fault = (grade: 'blunder' | 'best', s: number, before: number, control = rapid) => timeFault({ grade }, { spent: s, before, after: before - s }, control)
    expect(fault('blunder', 2, 400)).toBe('rushed')
    expect(fault('blunder', 4, 400)).toBeUndefined()
    expect(fault('blunder', 2, 120)).toBeUndefined()
    expect(fault('blunder', 9, 50)).toBe('low')
    expect(fault('best', 1, 400)).toBeUndefined()
    expect(fault('blunder', 1, 50, timeControl('60')!)).toBeUndefined()
    expect(fault('blunder', 1, 8, timeControl('60')!)).toBe('low')
  })
  it('puts it into words', () => {
    expect([0.4, 59.6, 72, 3725].map(shortTime)).toEqual(['0 s', '1:00', '1:12', '1:02:05'])
    expect(faultText('rushed', { spent: 2, before: 482, after: 480 })).toBe('It was played in 2 seconds, with 8 minutes left to think.')
    expect(faultText('rushed', { spent: 1, before: 593, after: 592 })).toBe('It was played almost at once, with 9 minutes left to think.')
    expect(faultText('low', { spent: 3, before: 1, after: 0 })).toBe('Time was short: 1 second left.')
    expect(timeAdvice(0, 0, 0)).toBe('')
    expect(timeAdvice(1, 0, 0)).toBe("Time wasn't the problem: your one mistake wasn't rushed or made in time trouble.")
    expect(timeAdvice(5, 0, 0)).toBe("Time wasn't the problem: none of your 5 mistakes were rushed or made in time trouble.")
    expect(timeAdvice(5, 2, 1)).toMatch(/^2 of your 5 mistakes were played in a hurry/)
    expect(timeAdvice(1, 0, 1)).toMatch(/^Your one mistake was made when time was nearly out/)
  })
})

describe('what a move does', () => {
  const does = (fen: string, san: string, line?: string[]) => idea(play(fen, san), undefined, line)
  const hits = (fen: string, san: string) => tactic(play(fen, san))

  it('sees forks, but not when the forking piece just gets taken', () => {
    expect(hits('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+')).toBe('forks the king and the rook')
    expect(hits('r2qk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+')).toBeNull() // the queen takes it
    expect(hits('4k3/8/8/2r1r3/8/8/3P4/6K1 w - - 0 1', 'd4')).toBe('forks both rooks')
    expect(hits('4k3/4p3/1n1n4/8/8/8/2R5/4K3 w - - 0 1', 'Rc6')).toBe('attacks the knight on b6') // d6 is guarded
  })
  it('sees pins and skewers', () => {
    expect(hits('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'Bb5')).toBe('pins the knight on c6 to the king')
    expect(hits('4k3/8/p1n5/8/8/8/8/4KB2 w - - 0 1', 'Bb5')).toBeNull() // the pawn takes it
    expect(hits('r7/8/8/3k4/8/8/8/4KB2 w - - 0 1', 'Bg2+')).toBe('skewers the king and the rook behind it')
    expect(hits('3qk3/8/5n2/8/8/8/8/2B1K3 w - - 0 1', 'Bg5')).toBe('pins the knight on f6 to the queen')
  })
  it('sees other threats', () => {
    expect(hits('6k1/5ppp/8/8/8/8/8/K6R w - - 0 1', 'Re1')).toBe('threatens checkmate on e8')
    expect(hits('4k3/8/8/8/8/4N3/8/K3R3 w - - 0 1', 'Nc4+')).toBe('gives a discovered check')
    expect(hits('4k3/8/8/4p3/8/8/3P4/2B1K3 w - - 0 1', 'Ke2')).toBeNull()
  })
  it('describes captures by what they really win', () => {
    expect(does('4k3/8/8/3n4/8/8/3Q4/4K3 w - - 0 1', 'Qxd5')).toBe('takes the knight on d5 for free')
    expect(does('4k3/8/2p5/3n4/8/1B6/8/4K3 w - - 0 1', 'Bxd5', ['c6d5'])).toBe('trades the bishop for the knight')
  })
  it('describes safety', () => {
    expect(does('4k3/8/8/8/8/2b5/8/R3K3 w - - 0 1', 'Kf1')).toBe('steps out of check')
    expect(does('4k3/8/8/8/1p6/2N5/8/4K3 w - - 0 1', 'Ne4')).toBe('moves the knight out of danger')
    expect(does('4k3/8/8/8/4P2r/8/3N4/4K3 w - - 0 1', 'Kd1')).toBeNull()
  })
  it('describes the opening', () => {
    expect(does(START, 'e4')).toBe('takes space in the center and opens lines for the pieces behind it')
    expect(does('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'Nf3')).toMatch(/^develops the knight and attacks the pawn on e5$/)
    expect(does('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'Be2')).toBe('develops the bishop and clears the way to castle')
    expect(does('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'O-O')).toMatch(/^castles/)
  })
  it('describes endgames', () => {
    expect(does('4k3/8/8/P7/8/8/8/4K3 w - - 0 1', 'a6')).toBe('pushes a passed pawn, now 2 steps from promoting')
    expect(does('6k1/p7/8/8/8/8/P7/6K1 w - - 0 40', 'Kf2')).toMatch(/^brings the king toward the center/)
  })
  it('explains good moves, and bad ones without naming the better one', () => {
    const fen = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1'
    const explained = (uci: string, reply: string, cp: number) => {
      const e = [at({ cp: 500, pv: ['d5c7', 'e8d7'] }, { cp: 0, pv: ['e1e2'] }), at({ cp, pv: [reply, 'e1e2'] }, { cp, pv: ['e8d8'] })]
      return explain(gradeGame({ startFen: fen, moves: [uci] }, e, {}).moves[0], e[0], e[1])
    }
    expect(explained('d5c7', 'e8d7', 500)).toBe("Forks the king and the rook. Nothing else works as well.")
    expect(explained('e1f1', 'a8a1', 0)).toBe('Misses a chance to fork the king and the rook.')
  })
})

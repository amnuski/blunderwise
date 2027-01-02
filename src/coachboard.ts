import { Chess, type Move, type PieceSymbol } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { movesFrom, playBoard } from './board'
import { h, svg } from './dom'
import { evalBar } from './evalbar'
import { boardBadge, gradeIcon, iconOf } from './grades'
import { owl, type Mood } from './owl'
import { CUE_END } from './sound'
import { prefs, setPrefs } from './store'
import type { Eval, Grade, Side } from './types'
import { hush, say, supported } from './voice'

interface Position {
  fen: string
  side: Side
  /** The move that led here. */
  last?: Move
  /** Whether it's the user's turn to answer. */
  asking: boolean
  /** Grade of the move on the board, when it was the user's answer. */
  grade?: Grade
  /** Square of the piece to look at. */
  clue?: string
  /** Who is winning, for the evaluation bar. */
  score?: Eval
}
interface Words {
  mood: Mood
  title: string
  score?: string
  text: string
  actions: (HTMLElement | '')[]
}

/** A board with the coach beside it, for practising. `below` goes under the coach's words. */
export function coachBoard(below: HTMLElement, onMove: (from: Key, to: Key, promotion?: PieceSymbol) => void) {
  let now: Position | undefined
  const bird = owl()
  const bar = evalBar()
  const board = playBoard({ fen: () => now!.fen, bottom: () => now?.side ?? 'w', onMove, onCancel: () => show(now!) })
  const top = h('div', { className: 'strip' })
  const bottom = h('div', { className: 'strip' })
  const head = h('div', { className: 'coach-head' })
  const text = h('p')
  const actions = h('div', { className: 'row' })
  const toggle = (label: string, key: 'sounds' | 'voice') => {
    const box = h('input', { type: 'checkbox', checked: prefs()[key], onchange: () => { setPrefs({ [key]: box.checked }); if (key === 'voice') hush() } })
    return h('label', {}, box, label)
  }
  const el = h('div', { className: 'review train' },
    h('div', { className: 'table' }, top, h('div', { className: 'board-row' }, bar.el,board.el), bottom),
    h('div', { className: 'panel' },
      h('section', { className: 'coach', 'aria-live': 'polite' },
        h('div', { className: 'coach-owl' }, bird.el), h('div', { className: 'coach-body' }, head, text, actions)),
      below, h('div', { className: 'audio' }, toggle('Sounds', 'sounds'), supported && toggle('Voice', 'voice'))))

  function show(p: Position) {
    now = p
    bar.show(p.score, p.side)
    board.closePicker()
    const chess = new Chess(p.fen)
    const turn = chess.turn() === 'w' ? 'white' : 'black'
    const mark = p.grade && p.last ? { move: p.last, grade: p.grade } : undefined
    const shapes: DrawShape[] = []
    if (mark) {
      const atRightEdge = mark.move.to[0] === (p.side === 'w' ? 'h' : 'a')
      shapes.push({ orig: mark.move.to, customSvg: { html: boardBadge(iconOf(mark.grade, mark.move.san), atRightEdge ? 'left' : 'right'), center: 'orig' } })
    }
    if (p.clue) shapes.push({ orig: p.clue as Key, brush: 'yellow' })
    board.ground.set({
      fen: p.fen, orientation: p.side === 'w' ? 'white' : 'black', turnColor: turn,
      check: chess.isCheck(), lastMove: p.last ? [p.last.from, p.last.to] : undefined,
      movable: { color: p.asking ? turn : undefined, dests: p.asking ? movesFrom(chess) : new Map() },
      highlight: { custom: new Map(mark ? [[mark.move.from, `g-${mark.grade}`], [mark.move.to, `g-${mark.grade}`]] : []) },
    })
    board.ground.setAutoShapes(shapes)
    head.querySelector('.grade-icon')?.remove()
    if (mark) head.prepend(svg(gradeIcon(iconOf(mark.grade, mark.move.san))))
    if (!p.grade || !p.last) return bird.look(-0.4, 0.2)
    const rank = Number(p.last.to[1])
    bird.look(-1, ((p.side === 'w' ? 8 - rank : rank - 1) - 2.5) / 5)
  }
  /** Goes before `show`, which adds the grade to the title. */
  function coach(w: Words) {
    bird.mood(w.mood)
    head.replaceChildren(h('b', {}, w.title), w.score ? h('span', { className: 'score' }, w.score) : '')
    text.textContent = w.text
    actions.replaceChildren(...w.actions)
  }

  return {
    el, top, bottom, show, coach,
    note: (words: string) => { text.textContent = words },
    /** Reads the words out, after the sound of a found move when `cue` is set. */
    speak: (words: string, cue = false) => {
      const { voice, voiceName, speed, sounds } = prefs()
      if (voice) say(words, { voiceName, rate: speed, pause: cue && sounds ? CUE_END.great : undefined })
    },
    /** Keeps keyboard users in place when the buttons change. */
    focus: () => actions.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }),
    destroy: board.destroy,
  }
}

export const coachButton = (label: string, onclick: () => void, quiet = false) =>
  h('button', { type: 'button', className: `button${quiet ? ' quiet' : ''}`, onclick }, label)
/** A strip above or below the board: whose side it is. */
export const sideMark = (side: Side) => h('i', { className: `side ${side}` })

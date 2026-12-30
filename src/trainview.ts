import { Chess, type PieceSymbol, type Square } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { movesFrom, playBoard } from './board'
import { h, svg } from './dom'
import { Engine } from './engine'
import { boardBadge, gradeIcon, iconOf } from './grades'
import type { View } from './main'
import { owl } from './owl'
import { attemptText, exercise, judge, knownResult, resultText, unaided, type Attempt, type Exercise } from './practice'
import { CUE_END, playCue, playMove } from './sound'
import { prefs, setPrefs } from './store'
import { pickRound, remember, type Round, type Task } from './trainer'
import type { Eval, Side } from './types'
import { hush, say, supported } from './voice'

/** `again` is set when going over a position a second time: that doesn't change when it comes back. */
interface Item extends Task { e: Exercise; again?: boolean; backIn?: number }

const inDays = (days: number) => (days === 1 ? 'tomorrow' : `in ${days} days`)

export function trainView(): View {
  let items: Item[] = []
  let at = 0
  let now: Attempt = { stage: 'ask' }
  let more = false
  let gone = false
  let engine: Engine | undefined

  const bird = owl()
  const board = playBoard({ fen: () => fen(), bottom: () => items[at]?.side ?? 'w', onMove: attempt, onCancel: () => render() })
  const top = h('div', { className: 'strip' })
  const bottom = h('div', { className: 'strip' })
  const head = h('div', { className: 'coach-head' })
  const text = h('p')
  const actions = h('div', { className: 'row' })
  const list = h('section', { className: 'drill', 'aria-label': 'This round' })
  const toggle = (label: string, key: 'sounds' | 'voice') => {
    const box = h('input', { type: 'checkbox', checked: prefs()[key], onchange: () => { setPrefs({ [key]: box.checked }); if (key === 'voice') hush() } })
    return h('label', {}, box, label)
  }
  const table = h('div', { className: 'review train' },
    h('div', { className: 'table' }, top, h('div', { className: 'board-row' }, board.el), bottom),
    h('div', { className: 'panel' },
      h('section', { className: 'coach', 'aria-live': 'polite' },
        h('div', { className: 'coach-owl' }, bird.el), h('div', { className: 'coach-body' }, head, text, actions)),
      list, h('div', { className: 'audio' }, toggle('Sounds', 'sounds'), supported && toggle('Voice', 'voice'))))

  // Shown while looking for positions, and when there are none.
  const greeter = owl()
  greeter.mood('calm')
  const words = h('p', { role: 'status' })
  const links = h('div', { className: 'row' })
  const intro = h('article', { className: 'progress-page' },
    h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, greeter.el),
      h('div', {}, h('h1', {}, 'Practise your mistakes'), words)), links)
  const el = h('div', {}, intro)

  // ---- Rounds ------------------------------------------------------------
  async function newRound() {
    hush()
    words.textContent = 'Looking through your games…'
    links.replaceChildren()
    el.replaceChildren(intro)
    let pause = performance.now()
    const round = await pickRound(async () => {
      if (performance.now() - pause < 40) return
      await new Promise((next) => setTimeout(next)) // keeps the page alive on a long list
      pause = performance.now()
    })
    if (gone) return
    if (!round.tasks.length) return nothing(round)
    more = round.more
    start(round.tasks.map((t) => ({ ...t, e: exercise(t.g) })))
  }
  function nothing({ games, nextIn }: Round) {
    greeter.mood(nextIn ? 'pleased' : 'calm')
    words.textContent = nextIn
      ? `You have practised everything for now. The next position comes back ${inDays(nextIn)}. New reviews add new positions.`
      : games ? "No mistakes of yours to practise yet. Pasted games only count when I can tell which player you are."
        : 'Review a few of your games first. The moves that went wrong come here, for you to find something better.'
    links.replaceChildren(h('a', { href: '#/', className: 'button' }, 'Review a game'))
  }
  function start(next: Item[]) {
    items = next
    el.replaceChildren(table)
    open(0)
  }
  function open(i: number) {
    hush()
    at = i
    now = { stage: 'ask' }
    render()
    focusAction()
  }
  function next() {
    const order = items.map((_, i) => (at + 1 + i) % items.length)
    const open_ = order.find((i) => !items[i].e.result && i !== at)
    if (open_ !== undefined) return open(open_)
    hush()
    now = { stage: 'done' }
    render()
    speak()
    focusAction()
  }

  // ---- One position ------------------------------------------------------
  const before = (t: Task) => t.review.evals[t.g.ply - 1]
  const after = (t: Task) => t.review.evals[t.g.ply]
  const shown = () => now.attempt ?? items[at]?.g.prior
  const fen = () => now.attempt?.after ?? items[at].g.move.before

  function finish(item: Item, result: Exercise['result']) {
    if (item.e.result) return
    item.e.result = result
    if (!item.again) item.backIn = remember(item, item.e)
  }
  function hint() {
    const { e } = items[at]
    if (!e.result) e.hinted = true
    now = { stage: 'ask', hint: true }
    render()
    speak()
    focusAction()
  }
  function answer() {
    const item = items[at]
    finish(item, 'shown')
    now = { stage: 'shown', attempt: item.g.better, grade: 'best' }
    render()
    if (prefs().sounds) void playMove(item.g.better!, item.side)
    speak()
    focusAction()
  }
  function attempt(from: Key, to: Key, promotion?: PieceSymbol) {
    if (now.stage !== 'ask') return
    const item = items[at]
    const asked = now
    const move = new Chess(fen()).move({ from: from as Square, to: to as Square, promotion })
    const checking: Attempt = { ...now, stage: 'checking', attempt: move }
    now = checking
    if (!item.e.result) item.e.tries++
    hush()
    render()
    if (prefs().sounds) void playMove(move, item.side)

    const settle = (result: Eval) => {
      if (now !== checking || gone) return
      const { grade, solved } = judge(move, before(item), result)
      if (solved) finish(item, 'solved')
      now = { ...checking, stage: solved ? 'right' : 'wrong', after: result, grade }
      render()
      if (solved && prefs().sounds) void playCue('great')
      speak(solved)
      focusAction()
    }
    const known = knownResult(move, item.g, before(item), after(item))
    if (known) return settle(known)
    engine ??= new Engine()
    engine.stop()
    const { startFen, moves, depth } = item.review
    engine.analyse(startFen, [...moves.slice(0, item.g.ply - 1), move.lan], depth).then(settle, (e) => {
      console.error(e)
      if (now !== checking || gone) return
      now = asked
      render()
      text.textContent = e.message
    })
  }

  // ---- Words -------------------------------------------------------------
  function speech(): string {
    if (now.stage !== 'done') return attemptText(now, items[at].g, before(items[at]), after(items[at]), 'You')
    const found = items.filter(({ e }) => unaided(e)).length
    const all = found === items.length
    return [
      all ? (found === 1 ? 'You found the better move yourself.' : `You found all ${found} better moves yourself.`)
        : `You found ${found} of ${items.length} by yourself.`,
      items.some((i) => i.backIn === 1) && 'The ones that were hard come back tomorrow.',
      all && items.every((i) => (i.backIn ?? 0) > 1) && 'They come back later, to make sure they stick.',
    ].filter(Boolean).join(' ')
  }
  function speak(cue = false) {
    const { voice, voiceName, speed, sounds } = prefs()
    if (voice) say(speech(), { voiceName, rate: speed, pause: cue && sounds ? CUE_END.great : undefined })
  }
  function focusAction() {
    actions.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }

  // ---- Drawing -----------------------------------------------------------
  function render() {
    board.closePicker()
    renderBoard()
    const { review, side } = items[at]
    const strip = (box: HTMLElement, s: Side) => {
      const [name, elo] = s === 'w' ? [review.meta.white, review.meta.whiteElo] : [review.meta.black, review.meta.blackElo]
      box.replaceChildren(h('i', { className: `side ${s}` }), h('b', {}, name), elo ? h('span', { className: 'muted' }, elo) : '',
        s === side && now.stage === 'ask' ? h('span', { className: 'strip-end' }, `${s === 'w' ? 'White' : 'Black'} to move`) : '')
    }
    strip(top, side === 'w' ? 'b' : 'w')
    strip(bottom, side)
    renderCoach()
    renderList()
  }
  function renderBoard() {
    const { side, g } = items[at]
    const chess = new Chess(fen())
    const last = shown()
    const turn = chess.turn() === 'w' ? 'white' : 'black'
    const mark = now.attempt && now.grade ? { move: now.attempt, grade: now.grade } : undefined
    const shapes: DrawShape[] = []
    if (mark) {
      const atRightEdge = mark.move.to[0] === (side === 'w' ? 'h' : 'a')
      shapes.push({ orig: mark.move.to, customSvg: { html: boardBadge(iconOf(mark.grade, mark.move.san), atRightEdge ? 'left' : 'right'), center: 'orig' } })
    }
    if (now.stage === 'ask' && now.hint) shapes.push({ orig: g.better!.from, brush: 'yellow' })
    const asking = now.stage === 'ask'
    board.ground.set({
      fen: chess.fen(), orientation: side === 'w' ? 'white' : 'black', turnColor: turn,
      check: chess.isCheck(), lastMove: last ? [last.from, last.to] : undefined,
      movable: { color: asking ? turn : undefined, dests: asking ? movesFrom(chess) : new Map() },
      highlight: { custom: new Map(mark ? [[mark.move.from, `g-${mark.grade}`], [mark.move.to, `g-${mark.grade}`]] : []) },
    })
    board.ground.setAutoShapes(shapes)
  }
  function renderCoach() {
    const { g, review, side } = items[at]
    const { stage, attempt: tried, grade } = now
    const button = (label: string, onclick: () => void, quiet = false) =>
      h('button', { type: 'button', className: `button${quiet ? ' quiet' : ''}`, onclick }, label)
    const left = items.some(({ e }, i) => !e.result && i !== at)
    const onward = () => [button(left ? 'Next position' : 'See how you did', next),
      h('a', { href: `#/review/${review.id}`, className: 'button quiet' }, 'Open the game')]
    const redo = items.filter(({ e }) => !unaided(e))

    bird.mood(stage === 'right' || stage === 'done' ? 'pleased' : stage === 'wrong' ? 'doubtful' : 'calm')
    const square = tried?.to
    if (square) bird.look(-1, ((side === 'w' ? 8 - Number(square[1]) : Number(square[1]) - 1) - 2.5) / 5)
    else bird.look(-0.4, 0.2)
    head.replaceChildren(
      grade && tried ? svg(gradeIcon(iconOf(grade, tried.san))) : '',
      h('b', {}, {
        ask: 'Find a better move', checking: `Trying ${tried?.san}`, wrong: `${tried?.san}: not this one`,
        right: `${tried?.san}: well done`, shown: `The answer: ${g.better!.san}`, done: 'Round finished',
      }[stage]),
      stage === 'done' ? '' : h('span', { className: 'score' }, `${at + 1} of ${items.length}`))
    text.textContent = speech()
    actions.replaceChildren(...{
      ask: () => [
        now.hint ? button('Show the answer', answer, true) : button('Hint', hint, true),
        left ? button('Skip', next, true) : '',
      ],
      checking: () => [],
      wrong: () => [button('Try again', () => { now = { stage: 'ask', hint: now.hint }; render() }), button('Show the answer', answer, true)],
      right: onward,
      shown: onward,
      done: () => [
        more ? button('Practise more', () => void newRound()) : '',
        redo.length ? button('Go over the hard ones again', () => start(redo.map((i) => ({ ...i, e: exercise(i.g), again: true }))), more) : '',
        h('a', { href: '#/', className: `button${more || redo.length ? ' quiet' : ''}` }, 'Back to the home page'),
      ],
    }[stage]())
  }
  function renderList() {
    list.replaceChildren(
      h('h2', {}, 'This round'),
      h('ol', {}, ...items.map(({ g, side, review, e, backIn }, i) => h('li', {}, h('button', {
        type: 'button', 'aria-current': now.stage !== 'done' && i === at && 'true', disabled: now.stage === 'checking', onclick: () => open(i),
      }, svg(gradeIcon(g.grade)),
        h('b', {}, `${g.move.before.split(' ')[5]}${side === 'w' ? '.' : '...'} ${g.move.san}`),
        h('span', { className: 'muted' }, e.result
          ? [resultText(e), backIn && `back ${inDays(backIn)}`].filter(Boolean).join(' · ')
          : `vs ${side === 'w' ? review.meta.black : review.meta.white}`))))))
  }

  void newRound()
  return {
    el,
    title: 'Practise your mistakes | Blunderwise',
    destroy() {
      gone = true
      hush()
      engine?.quit()
      board.destroy()
    },
  }
}

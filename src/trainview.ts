import { Chess, type PieceSymbol, type Square } from 'chess.js'
import type { Key } from '@lichess-org/chessground/types'
import { coachBoard, coachButton as button, sideMark } from './coachboard'
import { h, svg } from './dom'
import { Engine } from './engine'
import { gradeIcon } from './grades'
import type { View } from './main'
import { owl } from './owl'
import { attemptText, exercise, judge, knownResult, resultText, topResult, unaided, type Attempt, type Exercise } from './practice'
import { playCue, playMove } from './sound'
import { prefs } from './store'
import { pickRound, remember, type Round, type Task } from './trainer'
import type { Eval, Side } from './types'
import { hush } from './voice'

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

  const list = h('section', { className: 'drill', 'aria-label': 'This round' })
  const table = coachBoard(list, attempt)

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
    el.replaceChildren(table.el)
    open(0)
  }
  function open(i: number) {
    hush()
    at = i
    now = { stage: 'ask' }
    render()
    table.focus()
  }
  function next() {
    const order = items.map((_, i) => (at + 1 + i) % items.length)
    const open_ = order.find((i) => !items[i].e.result && i !== at)
    if (open_ !== undefined) return open(open_)
    hush()
    now = { stage: 'done' }
    render()
    speak()
    table.focus()
  }

  // ---- One position ------------------------------------------------------
  const before = (t: Task) => t.review.evals[t.g.ply - 1]
  const after = (t: Task) => t.review.evals[t.g.ply]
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
    table.focus()
  }
  function answer() {
    const item = items[at]
    finish(item, 'shown')
    now = { stage: 'shown', attempt: item.g.better, grade: 'best' }
    render()
    if (prefs().sounds) void playMove(item.g.better!, item.side)
    speak()
    table.focus()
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
      table.focus()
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
      table.note(e.message)
    })
  }

  // ---- Words -------------------------------------------------------------
  function speech(): string {
    if (now.stage !== 'done') return attemptText(now, items[at].g, before(items[at]), after(items[at]), items[at].g.side)
    const found = items.filter(({ e }) => unaided(e)).length
    const all = found === items.length
    return [
      all ? (found === 1 ? 'You found the better move yourself.' : `You found all ${found} better moves yourself.`)
        : `You found ${found} of ${items.length} by yourself.`,
      items.some((i) => i.backIn === 1) && 'The ones that were hard come back tomorrow.',
      all && items.every((i) => (i.backIn ?? 0) > 1) && 'They come back later, to make sure they stick.',
    ].filter(Boolean).join(' ')
  }
  const speak = (cue = false) => table.speak(speech(), cue)

  // ---- Drawing -----------------------------------------------------------
  function render() {
    const { review, side, g } = items[at]
    const { stage, attempt: tried, grade } = now
    const strip = (box: HTMLElement, s: Side) => {
      const [name, elo] = s === 'w' ? [review.meta.white, review.meta.whiteElo] : [review.meta.black, review.meta.blackElo]
      box.replaceChildren(sideMark(s), h('b', {}, name), elo ? h('span', { className: 'muted' }, elo) : '',
        s === side && stage === 'ask' ? h('span', { className: 'strip-end' }, `${s === 'w' ? 'White' : 'Black'} to move`) : '')
    }
    strip(table.top, side === 'w' ? 'b' : 'w')
    strip(table.bottom, side)

    const left = items.some(({ e }, i) => !e.result && i !== at)
    const onward = () => [button(left ? 'Next position' : 'See how you did', next),
      h('a', { href: `#/review/${review.id}`, className: 'button quiet' }, 'Open the game')]
    const redo = items.filter(({ e }) => !unaided(e))
    table.coach({
      mood: stage === 'right' || stage === 'done' ? 'pleased' : stage === 'wrong' ? 'doubtful' : 'calm',
      title: {
        ask: 'Find a better move', checking: `Trying ${tried?.san}`, wrong: `${tried?.san}: not this one`,
        right: `${tried?.san}: well done`, shown: `The answer: ${g.better!.san}`, done: 'Round finished',
      }[stage],
      score: stage === 'done' ? undefined : `${at + 1} of ${items.length}`,
      text: speech(),
      actions: {
        ask: () => [
          now.hint ? button('Show the answer', answer, true) : button('Hint', hint, true),
          left ? button('Skip', next, true) : '' as const,
        ],
        checking: () => [],
        wrong: () => [button('Try again', () => { now = { stage: 'ask', hint: now.hint }; render() }), button('Show the answer', answer, true)],
        right: onward,
        shown: onward,
        done: () => [
          more ? button('Practise more', () => void newRound()) : '' as const,
          redo.length ? button('Go over the hard ones again', () => start(redo.map((i) => ({ ...i, e: exercise(i.g), again: true }))), more) : '' as const,
          h('a', { href: '#/', className: `button${more || redo.length ? ' quiet' : ''}` }, 'Back to the home page'),
        ],
      }[stage](),
    })
    table.show({
      fen: fen(), side, last: tried ?? g.prior, asking: stage === 'ask', grade: tried && grade,
      clue: stage === 'ask' && now.hint ? g.better!.from : undefined,
      score: tried ? now.after ?? topResult(tried, before(items[at])) : before(items[at]),
    })
    renderList()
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
      table.destroy()
    },
  }
}

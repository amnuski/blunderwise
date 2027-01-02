import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js'
import type { Key } from '@lichess-org/chessground/types'
import { openings as bookNames } from './book'
import { coachBoard, coachButton as button, sideMark } from './coachboard'
import { h } from './dom'
import { Engine } from './engine'
import { consequence, lineSan, sideName, standing } from './explain'
import { bookKey, evalChance, playUci } from './grade'
import type { View } from './main'
import { PIECE_NAME } from './material'
import { owl } from './owl'
import { judge, topResult } from './practice'
import { goodReplies, learn, memories, nextIn, positions, repertoire, route, wantedToday, type Node, type Opening, type Reply } from './repertoire'
import { playCue, playMove } from './sound'
import { prefs } from './store'
import type { Eval, Grade, Side } from './types'
import { hush } from './voice'

type Stage = 'play' | 'ask' | 'checking' | 'wrong' | 'other' | 'fixed' | 'shown' | 'end'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const inDays = (days: number) => (days === 1 ? 'tomorrow' : `in ${days} days`)
const other = (side: Side): Side => (side === 'w' ? 'b' : 'w')
const titleOf = (o: Opening) => o.name ?? `All my games as ${sideName(o.side)}`
/** Long enough to see each move land. */
const PACE = 650

export function openingView(): View {
  let gone = false
  let engine: Engine | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  // ---- The list ----------------------------------------------------------
  const bird = owl()
  bird.mood('calm')
  const words = h('p', { role: 'status' }, 'Looking through your games…')
  const body = h('div', { className: 'progress-body' })
  const menu = h('article', { className: 'progress-page' },
    h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, bird.el), h('div', {}, h('h1', {}, 'Opening trainer'), words)),
    body)
  const el = h('div', {}, menu)
  let all: Opening[] = []

  async function load() {
    let pause = performance.now()
    const found = await repertoire(async () => {
      if (performance.now() - pause < 40) return
      await new Promise((next) => setTimeout(next)) // keeps the page alive on a long list
      pause = performance.now()
    })
    if (gone) return
    all = found.openings.filter((o) => positions(o.root, o.side).size)
    if (all.length) return showMenu()
    words.textContent = found.games
      ? "None of your saved games can be used yet. Pasted games only count when I can tell which player you are."
      : 'Review a few of your games first. Your openings come here, for you to practise from the first move.'
    body.replaceChildren(h('p', {}, h('a', { href: '#/', className: 'button' }, 'Review a game')))
  }
  function showMenu() {
    clearTimeout(timer)
    hush()
    words.textContent = 'Play the first ten moves again, against the replies you met in your own games.'
    const known = memories()
    const row = (o: Opening) => {
      const todo = positions(o.root, o.side, wantedToday(known)).size
      return h('li', {}, h('button', { type: 'button', onclick: () => start(o) },
        h('span', {}, h('b', {}, titleOf(o)), h('span', { className: 'muted' }, plural(o.games, 'game'))),
        h('span', { className: todo ? 'todo' : 'muted' }, todo ? `${plural(todo, 'position')} to train` : `Back ${inDays(nextIn(o, known))}`)))
    }
    const column = (side: Side) => {
      const mine = all.filter((o) => o.side === side)
      const list = h('ul', { className: 'opening-list' }, ...mine.slice(0, 8).map(row))
      const more = mine.length > 8 && h('button', { type: 'button', className: 'text-button', onclick: () => {
        list.append(...mine.slice(8).map(row))
        ;(more as HTMLElement).remove()
      } }, `Show ${mine.length - 8} more`)
      return h('div', {}, h('h3', {}, sideMark(side), `As ${sideName(side)}`),
        mine.length ? list : h('p', { className: 'muted' }, `No games as ${sideName(side)} yet.`), more)
    }
    body.replaceChildren(h('div', { className: 'opening-tables' }, column('w'), column('b')))
    el.replaceChildren(menu)
    scrollTo(0, 0)
  }

  // ---- One line ----------------------------------------------------------
  let opening: Opening
  let at: Node
  let line: Move[] = []
  let stage: Stage = 'play'
  let tried: Move | undefined
  let triedEval: Eval | undefined
  let grade: Grade | undefined
  let hinted = false
  let failed = false
  /** Positions already answered since this opening was chosen. */
  let answered = new Set<string>()
  /** Set when going over an opening that isn't due: everything is asked once. */
  let anyway = false
  let asked = 0
  let found = 0

  const info = h('section', { className: 'drill', 'aria-label': 'This line' })
  const table = coachBoard(info, attempt)
  /** Tells which positions still have to be asked. */
  const wanted = () => {
    const today = wantedToday()
    return (key: string) => !answered.has(key) && (anyway || today(key))
  }

  function start(o: Opening) {
    opening = o
    answered = new Set()
    anyway = !positions(o.root, o.side, wantedToday()).size
    el.replaceChildren(table.el)
    scrollTo(0, 0)
    newLine()
  }
  function newLine() {
    hush()
    clearTimeout(timer)
    at = opening.root
    line = []
    asked = found = 0
    go()
  }
  /** Plays on by itself until there is something to ask, or nothing left on this line. */
  function go() {
    clearTimeout(timer)
    tried = triedEval = grade = undefined
    hinted = failed = false
    const myTurn = at.fen.split(' ')[1] === opening.side
    const want = wanted()
    if (myTurn && at.replies.size && want(at.key)) {
      stage = 'ask'
      render()
      return table.focus()
    }
    const next = positions(at, opening.side, want).size ? route(at, opening.side, want) : undefined
    if (!next) return end()
    stage = 'play'
    render()
    timer = setTimeout(() => follow(next), line.length ? PACE : PACE / 2)
  }
  function follow(r: Reply) {
    line.push(r.move)
    at = r.to
    if (prefs().sounds) void playMove(r.move, opening.side)
    go()
  }
  function end() {
    stage = 'end'
    render()
    table.speak(speech())
    table.focus()
  }

  // ---- One answer --------------------------------------------------------
  /** The move to learn here: the user's own when it's good, or else the engine's. */
  const right = (): Move => goodReplies(at)[0]?.move ?? playUci(new Chess(at.fen), at.eval.lines[0].pv[0])
  /** What the user plays here most. */
  const usual = (): Reply => [...at.replies.values()].sort((a, b) => b.games - a.games)[0]
  const depth = () => at.eval.depth || 15

  function settle(known: boolean) {
    if (answered.has(at.key)) return
    answered.add(at.key)
    asked++
    if (known) found++
    if (!anyway || !known) learn(at.key, known) // going over it early doesn't put it off for longer
  }
  function attempt(from: Key, to: Key, promotion?: PieceSymbol) {
    if (stage !== 'ask') return
    const here = at
    const move = new Chess(at.fen).move({ from: from as Square, to: to as Square, promotion })
    tried = move
    hush()
    if (prefs().sounds) void playMove(move, opening.side)
    const own = goodReplies(at).find((r) => r.move.lan === move.lan)
    if (own) {
      settle(!failed && !hinted)
      line.push(move)
      at = own.to
      return go()
    }
    stage = 'checking'
    render()
    const finish = async (after: Eval) => {
      const names = await bookNames()
      if (gone || at !== here || tried !== move || stage !== 'checking') return
      const result = judge(move, at.eval, after)
      const good = result.solved || names[bookKey(move.after)] !== undefined
      triedEval = after
      if (!good) {
        failed = true
        stage = 'wrong'
        grade = result.grade
      } else if (goodReplies(at).length) {
        stage = 'other' // nothing wrong with it, but it leaves the opening being trained
      } else {
        settle(!failed && !hinted)
        stage = 'fixed'
        grade = result.solved ? result.grade : 'book'
        if (prefs().sounds) void playCue('great')
      }
      render()
      table.speak(speech(), stage === 'fixed')
      table.focus()
    }
    const known = at.replies.get(move.lan)?.to.eval ?? topResult(move, at.eval)
    if (known) return void finish(known)
    engine ??= new Engine()
    engine.stop()
    engine.analyse(opening.root.fen, [...line, move].map((m) => m.lan), depth()).then(finish, (e) => {
      console.error(e)
      if (gone || at !== here || stage !== 'checking') return
      retry()
      table.note(e.message)
    })
  }
  function retry() {
    stage = 'ask'
    tried = triedEval = grade = undefined
    render()
  }
  function hint() {
    hinted = true
    render()
    table.speak(speech())
    table.focus()
  }
  function answer() {
    settle(false)
    tried = right()
    triedEval = undefined
    grade = 'best'
    stage = 'shown'
    if (prefs().sounds) void playMove(tried, opening.side)
    render()
    table.speak(speech())
    table.focus()
  }
  /** Goes on after an answer: along the user's own move, or to the end of the line where there is none. */
  function goOn() {
    hush()
    const own = goodReplies(at)[0]
    if (own) return follow(own)
    line.push(tried!)
    end()
  }

  // ---- Words -------------------------------------------------------------
  const played = (r: Reply) => `which you played in ${plural(r.games, 'game')}`
  function speech(): string {
    const { side } = opening
    switch (stage) {
      case 'play':
        return line.length ? '' : `You play ${sideName(side)}.`
      case 'ask': {
        if (hinted) return `Hint: look at the ${PIECE_NAME[right().piece]} on ${right().from}.`
        const last = line.at(-1)
        return last ? `${sideName(last.color)} played ${last.san}. What do you play?` : 'You play White. Make your first move.'
      }
      case 'checking':
        return 'Checking your move…'
      case 'wrong': {
        const own = at.replies.get(tried!.lan)
        const chance = evalChance(triedEval!)
        const why = consequence(tried!, triedEval!, side)
          ?? `It leaves you ${standing(side === 'w' ? chance : 100 - chance)}. There is a better move.`
        return own ? `${why} You played this in ${plural(own.games, 'game')}.` : why
      }
      case 'other':
        return `${tried!.san} is possible too, but in your games you play something else here. Which move is it?`
      case 'fixed':
      case 'shown': {
        const habit = usual()
        const start = goodReplies(at).length ? `${tried!.san} is your usual move here, and it's good.`
          : `${tried!.san} is better than ${habit.move.san}, ${played(habit)}.`
        if (goodReplies(at).length) return start
        const why = consequence(habit.move, habit.to.eval, side)
        return why ? `${start} ${habit.move.san} ${why[0].toLowerCase()}${why.slice(1)}` : start
      }
      case 'end': {
        const score = !asked ? '' : found === asked ? (asked === 1 ? 'You knew the move.' : `You knew all ${asked} moves.`) : `You knew ${found} of ${plural(asked, 'move')}.`
        const left = positions(opening.root, side, wanted()).size
        const rest = left ? `${plural(left, 'position')} left in this opening.`
          : `That was everything for now. The first position comes back ${inDays(nextIn(opening))}.`
        return [score, rest].filter(Boolean).join(' ')
      }
    }
  }

  // ---- Drawing -----------------------------------------------------------
  function render() {
    const { side } = opening
    const asking = stage === 'ask'
    table.top.replaceChildren(sideMark(other(side)), h('b', {}, 'Your opponents'))
    table.bottom.replaceChildren(sideMark(side), h('b', {}, 'You'), asking ? h('span', { className: 'strip-end' }, 'Your move') : '')
    const more = stage === 'end' && positions(opening.root, side, wanted()).size > 0
    const onward = [button('Go on', goOn)]
    table.coach({
      mood: stage === 'wrong' ? 'doubtful' : stage === 'fixed' || stage === 'end' ? 'pleased' : 'calm',
      title: {
        play: titleOf(opening), ask: 'Your move', checking: `Trying ${tried?.san}`, wrong: `${tried?.san}: not this one`,
        other: `${tried?.san}: another way`, fixed: `${tried?.san}: well done`, shown: `The answer: ${tried?.san}`, end: 'Line finished',
      }[stage],
      text: speech(),
      actions: {
        play: [], checking: [], fixed: onward, shown: onward,
        ask: [hinted || failed ? button('Show the answer', answer, true) : button('Hint', hint, true)],
        wrong: [button('Try again', retry), button('Show the answer', answer, true)],
        other: [button('Try again', retry), button('Show the answer', answer, true)],
        end: [more ? button('Next line', newLine) : '' as const, button('Choose another opening', showMenu, more)],
      }[stage],
    })
    table.show({
      fen: tried?.after ?? line.at(-1)?.after ?? at.fen, side, last: tried ?? line.at(-1), asking,
      grade: tried && grade, clue: asking && hinted ? right().from : undefined,
      score: tried ? triedEval ?? at.replies.get(tried.lan)?.to.eval ?? topResult(tried, at.eval) : at.eval,
    })
    const total = positions(opening.root, side).size
    const left = positions(opening.root, side, wanted()).size
    const best = stage === 'fixed' || stage === 'shown' ? at.eval.lines[0]?.pv ?? [] : []
    info.replaceChildren(
      h('h2', {}, titleOf(opening)),
      h('p', { className: 'muted' }, `${total - left} of ${plural(total, 'position')} done for now`),
      h('progress', { max: total, value: total - left, 'aria-label': 'Positions done' }),
      line.length ? h('p', { className: 'line-so-far' }, lineSan(opening.root.fen, line.map((m) => m.lan), line.length)) : '',
      best[0] === tried?.lan && best.length > 2 ? h('p', { className: 'muted' }, `It could go on like this: ${lineSan(at.fen, best, 6)}`) : '',
      stage === 'end' ? '' : h('div', { className: 'row' }, button('Choose another opening', showMenu, true)))
  }

  void load()
  return {
    el,
    title: 'Opening trainer | Blunderwise',
    destroy() {
      gone = true
      clearTimeout(timer)
      hush()
      engine?.quit()
      table.destroy()
    },
  }
}

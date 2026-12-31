import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { BREATH, keepAwake, silentDelay, SPEEDS } from './autoplay'
import { movesFrom, playBoard } from './board'
import { bookReport } from './book'
import { showCard } from './cardview'
import { chart } from './chart'
import { h, svg } from './dom'
import { analyseGame, Engine } from './engine'
import { explain, lineSan, lineScore, scoreText, sideName, standing, stands } from './explain'
import { evalChance, playUci, replay, type GradedMove, type Report } from './grade'
import { boardBadge, GRADE_ORDER, gradeIcon, GRADES, type Icon, iconLabel, iconOf, KEY_GRADES } from './grades'
import { icon } from './home'
import { PIECE_NAME, takenBy, whiteLead } from './material'
import { owl, type Mood } from './owl'
import { dayOf } from './progressview'
import { gameRating, MIN_MOVES } from './rating'
import { shareLink } from './share'
import { attemptText, exercise, judge, knownResult, practiceMoves, resultText, unaided, type Attempt, type Exercise } from './practice'
import { CUE_END, cueOf, playCue, playMove } from './sound'
import { faultText, lowTime, moveTimes, shortTime, timeAdvice, timeControl, timeFault } from './time'
import { timeChart } from './timechart'
import { deleteOldest, keepSafe, prefs, reviews, saveReview, setPrefs } from './store'
import type { Eval, Game, Grade, SavedReview, Side } from './types'
import { hush, isFemale, say, supported, voices } from './voice'
import type { View } from './main'

const MOOD: Partial<Record<Grade, Mood>> = {
  brilliant: 'pleased', great: 'pleased', tricky: 'pleased', best: 'pleased',
  inaccuracy: 'doubtful', mistake: 'doubtful', miss: 'doubtful', blunder: 'alarmed',
}
const LIVE_DEPTH = 18
const DEEP = 18

/** Moves being explored away from the game, starting after game move `base`. */
interface Detour { base: number; moves: Move[]; at: number }

/** Practising mistakes: one exercise at a time, starting from the position before the mistake. */
interface Drill extends Attempt {
  side: Side
  items: Exercise[]
  at: number
}

/** `guest` is set for a review someone else shared; it's shown from the side they saw it from. */
export function reviewView(game: Game, saved?: SavedReview, guest?: { bottom: Side }): View {
  const played = replay(game.startFen, game.moves)
  const total = played.length
  const times = moveTimes(game)
  const pace = timeControl(game.meta.timeControl)
  let evals: (Eval | undefined)[] = saved?.evals ?? []
  let report: Report | undefined
  let ply = 0
  let detour: Detour | null = null
  let drill: Drill | null = null
  let playing = false
  let playTimer: ReturnType<typeof setTimeout> | undefined
  let letSleep: (() => void) | undefined
  let lastRead = ''
  /** Explanations already worked out: each is both shown and read aloud. */
  const words = new WeakMap<GradedMove, string>()
  let depthUsed = saved?.depth ?? prefs().depth
  let live: Eval | undefined
  let liveEngine: Engine | undefined
  let liveRun = 0
  let bottom: Side = guest?.bottom ?? game.me ?? 'w'
  let tab: 'summary' | 'moves' = 'summary'
  let analysing: AbortController | undefined
  let gone = false

  // ---- Board -------------------------------------------------------------
  const board = playBoard({ fen: () => fen(), bottom: () => bottom, onMove: userMove, onAsk: stopPlaying, onCancel: render })
  const { ground } = board
  const barFill = h('div', { className: 'bar-fill' })
  const barText = h('span', { className: 'bar-text' })
  const bar = h('div', { className: 'bar', role: 'img' }, barFill, barText)
  const topStrip = h('div', { className: 'strip' })
  const bottomStrip = h('div', { className: 'strip' })
  const control = (label: string, d: string, onclick: () => void) =>
    h('button', { type: 'button', className: 'icon-button', title: label, 'aria-label': label, onclick }, icon(d))
  const playButton = control('Play', '', () => (playing ? stopPlaying() : startPlaying()))
  playButton.classList.add('play')
  const controls = h('div', { className: 'controls' },
    control('First move (Up arrow)', 'M18 6l-6 6 6 6M7 6v12', () => goTo(0)),
    control('Previous move (Left arrow)', 'M15 6l-6 6 6 6', back),
    playButton,
    control('Next move (Right arrow)', 'M9 6l6 6-6 6', forward),
    control('Last move (Down arrow)', 'M6 6l6 6-6 6M17 6v12', () => goTo(total)),
    h('button', { type: 'button', className: 'button quiet key-next', onclick: nextKey }, 'Next key moment'),
    control('Flip the board (F)', 'M7 4v15M4 7l3-3 3 3M17 20V5M14 17l3 3 3-3', flip))

  // ---- Panel -------------------------------------------------------------
  const bird = owl()
  const coachHead = h('div', { className: 'coach-head' })
  const coachText = h('p')
  const coachActions = h('div', { className: 'row' })
  const coach = h('section', { className: 'coach', 'aria-live': 'polite' },
    h('div', { className: 'coach-owl' }, bird.el), h('div', { className: 'coach-body' }, coachHead, coachText, coachActions))
  const unsaved = h('div', { className: 'unsaved', role: 'alert', hidden: true })
  const graph = chart(total, (p) => goTo(p))
  const tabNames = [['summary', 'Summary'], ['moves', 'Moves']] as const
  const tabButtons = tabNames.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', onclick: () => { if (id === 'summary') stopPlaying(); tab = id; render() },
  }, label))
  const tabs = h('div', { className: 'tabs', role: 'tablist', 'aria-label': 'Review' }, ...tabButtons)
  const summary = h('div', { className: 'summary', role: 'tabpanel' })
  const lines = h('div', { className: 'lines' })
  const moveList = h('ol', { className: 'moves' })
  const movesPanel = h('div', { className: 'moves-panel', role: 'tabpanel' }, lines, moveList)
  const drillPanel = h('section', { className: 'drill', 'aria-label': 'Practice' })

  // ---- Sound and voice ---------------------------------------------------
  const voicePicker = h('select', {
    'aria-label': 'Voice', onchange: () => { setPrefs({ voiceName: voicePicker.value }); announce() },
  })
  const fillVoices = () => {
    const all = voices()
    voicePicker.replaceChildren(...all.map((v) => h('option', { value: v.name }, v.name.replace(/^Microsoft | - English.*$/g, ''))))
    const chosen = all.find((v) => v.name === prefs().voiceName) ?? all[0]
    if (chosen) voicePicker.value = chosen.name
    voicePicker.hidden = !all.length || !prefs().voice
    voicePicker.title = all.some(isFemale) ? '' : 'This device has no female English voice installed.'
  }
  const toggle = (label: string, key: 'sounds' | 'voice', onchange: () => void) => {
    const box = h('input', { type: 'checkbox', checked: prefs()[key], onchange: () => { setPrefs({ [key]: box.checked }); onchange() } })
    return h('label', {}, box, label)
  }
  const speedPicker = h('select', {
    className: 'speed-picker', 'aria-label': 'Speed', title: 'Speed of the voice and of Play',
    onchange: () => { setPrefs({ speed: Number(speedPicker.value) }); if (playing) announce() },
  }, ...SPEEDS.map((s) => h('option', { value: String(s) }, `${s}×`)))
  speedPicker.value = String(prefs().speed)
  const audio = h('div', { className: 'audio' },
    toggle('Sounds', 'sounds', () => { if (!detour && !drill && ply) playCurrent() }),
    supported && toggle('Voice', 'voice', () => { fillVoices(); announce() }),
    supported && voicePicker, speedPicker)
  fillVoices()
  if (supported) speechSynthesis.addEventListener('voiceschanged', fillVoices)

  /** Why the move got its grade, and whether the clock had something to do with it. */
  function coachWords(g: GradedMove): string {
    const known = words.get(g)
    if (known) return known
    const fault = faultOf(g)
    const text = explain(g, evals[g.ply - 1]!, evals[g.ply]!, { me: game.me }) + (fault ? ` ${faultText(fault, times![g.ply - 1]!)}` : '')
    words.set(g, text)
    return text
  }
  const faultOf = (g: GradedMove) => (times && pace ? timeFault(g, times[g.ply - 1], pace) : undefined)

  function playCurrent() {
    const last = line().at(-1)
    if (last && prefs().sounds) void playMove(last, bottom, detour ? undefined : report?.moves[ply - 1]?.grade)
  }
  /** Reads out the explanation of the move on the board, without its name and grade. */
  function announce() {
    hush()
    clearTimeout(playTimer)
    if (drill) return
    const g = !detour && report?.moves[ply - 1]
    if (!g) return
    const { voice, voiceName, sounds, speed } = prefs()
    const text = coachWords(g)
    const silent = () => advanceIn(silentDelay(g.grade, text, speed))
    // Several opening moves in a row share a sentence; hearing it once is enough.
    const repeated = playing && text === lastRead
    lastRead = text
    if (!voice || repeated) return silent()
    const cue = sounds ? cueOf(g.grade) : undefined
    say(text, {
      voiceName, rate: speed, pause: cue && CUE_END[cue],
      onDone: (spoken) => (spoken ? advanceIn(BREATH / speed) : silent()),
    })
  }

  // ---- Auto-play ---------------------------------------------------------
  function advanceIn(ms: number) {
    if (!playing) return
    clearTimeout(playTimer)
    playTimer = setTimeout(() => (ply < total ? goTo(ply + 1, true) : stopPlaying()), ms)
  }
  function showPlaying() {
    const label = playing ? 'Pause (Space)' : 'Play (Space)'
    playButton.title = label
    playButton.setAttribute('aria-label', label)
    playButton.replaceChildren(icon(playing ? 'M9 6v12M15 6v12' : 'M8 5.5l10 6.5-10 6.5z'))
  }
  function startPlaying() {
    if (!report || drill) return
    playing = true
    lastRead = ''
    letSleep = keepAwake()
    showPlaying()
    const from = detour?.base ?? ply
    goTo(from >= total ? 1 : from + 1, true)
  }
  function stopPlaying() {
    if (!playing) return
    playing = false
    clearTimeout(playTimer)
    letSleep?.()
    hush()
    showPlaying()
  }
  showPlaying()

  const el = h('div', { className: 'review' },
    h('div', { className: 'table' }, topStrip, h('div', { className: 'board-row' }, bar, board.el), bottomStrip, controls),
    h('div', { className: 'panel' }, coach, unsaved, graph.el, tabs, summary, movesPanel, drillPanel, audio))

  // ---- Position ----------------------------------------------------------
  const line = (): Move[] => drill?.attempt ? [...played.slice(0, ply), drill.attempt] : detour ? [...played.slice(0, detour.base), ...detour.moves.slice(0, detour.at)] : played.slice(0, ply)
  const fen = () => line().at(-1)?.after ?? game.startFen
  const currentEval = () => (drill?.attempt ? drill.after : detour ? live : evals[ply])

  /** `auto` is set when auto-play makes the step; any other step pauses it. */
  function goTo(p: number, auto = false) {
    if (analysing) return
    if (!auto) stopPlaying()
    detour = drill = null
    ply = Math.min(total, Math.max(0, p))
    if (ply > 0) tab = 'moves'
    render()
    playCurrent()
    announce()
  }
  function back() {
    if (detour && detour.at > 1) { detour.at--; explore() }
    else if (detour) goTo(detour.base)
    else goTo(ply - 1)
  }
  function forward() {
    if (!detour) goTo(ply + 1)
    else if (detour.at < detour.moves.length) { detour.at++; explore() }
  }
  function nextKey() {
    if (!report) return
    const from = detour?.base ?? ply
    const next = report.moves.find((m) => m.ply > from && isKey(m))
    goTo(next?.ply ?? total)
  }
  function flip() {
    bottom = bottom === 'w' ? 'b' : 'w'
    render()
  }
  const ratingOf = (r: Report, s: Side) =>
    gameRating(r.accuracy[s], r.moves.filter((m) => m.side === s).length, s === 'w' ? game.meta.whiteElo : game.meta.blackElo)
  const isKey = (m: GradedMove) => KEY_GRADES.includes(m.grade) && (!game.me || m.side === game.me || (m.grade !== 'great' && m.grade !== 'tricky'))

  function userMove(from: Key, to: Key, promotion?: PieceSymbol) {
    if (drill) return attempt(from, to, promotion)
    const move = new Chess(fen()).move({ from: from as Square, to: to as Square, promotion })
    if (!detour && played[ply]?.lan === move.lan) return goTo(ply + 1)
    if (detour) {
      detour.moves = [...detour.moves.slice(0, detour.at), move]
      detour.at++
    } else detour = { base: ply, moves: [move], at: 1 }
    explore()
  }

  function showBetter(g: GradedMove) {
    const chess = new Chess(g.move.before)
    const moves = evals[g.ply - 1]!.lines[0].pv.slice(0, 8).map((u) => playUci(chess, u))
    detour = { base: g.ply - 1, moves, at: 1 }
    explore()
  }

  // ---- Practice ----------------------------------------------------------
  function startDrill(side: Side, items: Exercise[]) {
    bottom = side
    openExercise({ side, items, at: 0, stage: 'ask' }, 0)
  }
  function openExercise(d: Drill, at: number) {
    stopPlaying()
    hush()
    detour = null
    drill = at < d.items.length
      ? { side: d.side, items: d.items, at, stage: 'ask' }
      : { side: d.side, items: d.items, at: d.at, stage: 'done' }
    ply = drill.items[drill.at].g.ply - 1
    render()
    focusAction()
  }
  /** The next one still to solve, or the results when there are none left. */
  function nextExercise(d: Drill) {
    const open = (i: number) => !d.items[i].result && i !== d.at
    const order = d.items.map((_, i) => (d.at + 1 + i) % d.items.length)
    openExercise(d, order.find(open) ?? (d.items[d.at].result ? d.items.length : d.at))
  }
  function endDrill() {
    hush()
    drill = null
    ply = 0
    tab = 'summary'
    render()
  }
  function retry(d: Drill) {
    drill = { side: d.side, items: d.items, at: d.at, stage: 'ask', hint: d.hint }
    render()
  }
  function showHint(d: Drill) {
    const item = d.items[d.at]
    // A hint on something already solved doesn't change the result.
    if (!item.result) item.hinted = true
    d.hint = true
    render()
    speakDrill()
    focusAction()
  }
  function showAnswer(d: Drill) {
    const item = d.items[d.at]
    item.result ??= 'shown'
    drill = { ...d, stage: 'shown', attempt: item.g.better, after: undefined, grade: 'best' }
    render()
    if (prefs().sounds) void playMove(item.g.better!, bottom)
    speakDrill()
    focusAction()
  }

  function attempt(from: Key, to: Key, promotion?: PieceSymbol) {
    if (drill?.stage !== 'ask') return
    const d = drill
    const item = d.items[d.at]
    const number = item.g.ply
    const move = new Chess(fen()).move({ from: from as Square, to: to as Square, promotion })
    const checking: Drill = { ...d, stage: 'checking', attempt: move }
    drill = checking
    if (!item.result) item.tries++
    hush()
    render()
    if (prefs().sounds) void playMove(move, bottom)

    const settle = (after: Eval) => {
      if (drill !== checking || gone) return
      const { grade, solved } = judge(move, evals[number - 1]!, after)
      if (solved) item.result ??= 'solved'
      drill = { ...checking, stage: solved ? 'right' : 'wrong', after, grade }
      render()
      if (solved && prefs().sounds) void playCue('great')
      speakDrill(solved)
      focusAction()
    }
    const known = knownResult(move, item.g, evals[number - 1]!, evals[number]!)
    if (known) return settle(known)
    liveEngine ??= new Engine()
    liveEngine.stop()
    liveEngine.analyse(game.startFen, line().map((m) => m.lan), depthUsed).then(settle, (e) => {
      console.error(e)
      if (drill !== checking) return
      retry(checking)
      coachText.textContent = e.message
    })
  }

  function drillText(d: Drill): string {
    if (d.stage !== 'done') {
      const { g } = d.items[d.at]
      return attemptText(d, g, evals[g.ply - 1]!, evals[g.ply]!, game.me)
    }
    const solved = d.items.filter(unaided).length
    if (solved === d.items.length) return solved === 1 ? 'You found the better move yourself.' : `You found all ${solved} better moves yourself.`
    return `You found ${solved} of ${d.items.length} by yourself. Going over the others again helps them stick.`
  }
  function speakDrill(cue = false) {
    if (drill && prefs().voice) {
      const { voiceName, speed, sounds } = prefs()
      say(drillText(drill), { voiceName, rate: speed, pause: cue && sounds ? CUE_END.great : undefined })
    }
  }
  /** Keeps keyboard users in place when the buttons change. */
  function focusAction() {
    coachActions.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }

  function renderDrill(d: Drill) {
    const { g } = d.items[d.at]
    const button = (label: string, onclick: () => void, quiet = false) =>
      h('button', { type: 'button', className: `button${quiet ? ' quiet' : ''}`, onclick }, label)
    const answer = () => button('Show the answer', () => showAnswer(d), true)
    const more = d.items.some((e, i) => !e.result && i !== d.at)
    const next = () => button(more ? 'Next mistake' : 'See how you did', () => nextExercise(d))
    const title = {
      ask: 'Find a better move', checking: `Trying ${d.attempt?.san}`, wrong: `${d.attempt?.san}: not this one`,
      right: `${d.attempt?.san}: well done`, shown: `The answer: ${g.better!.san}`, done: 'Practice finished',
    }[d.stage]

    bird.mood(d.stage === 'right' || d.stage === 'done' ? 'pleased' : d.stage === 'wrong' ? 'doubtful' : 'calm')
    look(d.attempt?.to)
    coachHead.replaceChildren(
      d.grade ? svg(gradeIcon(d.attempt ? iconOf(d.grade, d.attempt.san) : d.grade)) : '', h('b', {}, title),
      d.stage === 'done' ? '' : h('span', { className: 'score' }, `${d.at + 1} of ${d.items.length}`))
    coachText.textContent = drillText(d)
    const redo = d.items.filter((e) => !unaided(e))
    coachActions.replaceChildren(...{
      ask: () => [
        d.hint ? answer() : button('Hint', () => showHint(d), true),
        more ? button('Skip', () => nextExercise(d), true) : '',
      ],
      checking: () => [],
      wrong: () => [button('Try again', () => retry(d)), answer()],
      right: () => [next()],
      shown: () => [next()],
      done: () => [
        redo.length ? button('Practise the others again', () => startDrill(d.side, redo.map((e) => exercise(e.g)))) : '',
        button('Back to the review', endDrill, redo.length > 0),
      ],
    }[d.stage]())

    drillPanel.replaceChildren(
      h('h2', {}, game.me === d.side ? 'Your mistakes' : `${sideName(d.side)}'s mistakes`),
      h('ol', {}, ...d.items.map((e, i) => h('li', {}, h('button', {
        type: 'button', 'aria-current': d.stage !== 'done' && i === d.at && 'true', disabled: d.stage === 'checking',
        onclick: () => openExercise(d, i),
      }, svg(gradeIcon(e.g.grade)),
        h('b', {}, `${e.g.move.before.split(' ')[5]}${d.side === 'w' ? '.' : '...'} ${e.g.move.san}`),
        h('span', { className: 'muted' }, resultText(e)))))),
      d.stage === 'done' ? '' : button('Stop practising', endDrill, true))
  }

  /** Evaluates a position outside the game while the user looks at it. */
  function explore() {
    stopPlaying()
    tab = 'moves'
    hush()
    playCurrent()
    live = undefined
    const run = ++liveRun
    liveEngine ??= new Engine()
    liveEngine.stop()
    const update = (e: Eval) => {
      if (run !== liveRun || !detour || gone) return
      live = e
      renderEval()
      renderCoach()
    }
    liveEngine.analyse(game.startFen, line().map((m) => m.lan), LIVE_DEPTH, update).then(update, (e) => {
      console.error(e)
      if (run === liveRun) coachText.textContent = e.message
    })
    render()
  }

  // ---- Drawing -----------------------------------------------------------
  function render() {
    board.closePicker()
    if (!detour) liveRun++
    if (!detour && !drill) liveEngine?.stop()
    renderBoard()
    renderStrips()
    renderEval()
    renderCoach()
    graph.select(detour?.base ?? ply)
    const ready = !!report
    audio.hidden = !ready
    // The engine's lines and the move list would give the answers away.
    graph.el.hidden = !!drill
    drillPanel.hidden = !drill
    tabs.hidden = !ready || !!drill
    summary.hidden = tabs.hidden || tab !== 'summary'
    movesPanel.hidden = tabs.hidden || tab !== 'moves'
    controls.inert = !ready || !!drill
    tabButtons.forEach((b, i) => b.setAttribute('aria-selected', String(tabNames[i][0] === tab)))
    moveList.querySelector('[aria-current]')?.removeAttribute('aria-current')
    const now = moveList.querySelector<HTMLElement>(`[data-ply="${detour?.base ?? ply}"]`)
    if (now && !movesPanel.hidden) {
      now.setAttribute('aria-current', 'true')
      moveList.scrollTop = now.offsetTop - moveList.clientHeight / 2
    } else if (ply === 0) moveList.scrollTop = 0
  }

  function renderBoard() {
    const chess = new Chess(fen())
    const last = line().at(-1)
    const graded = !detour && !drill && ply > 0 ? report?.moves[ply - 1] : undefined
    const dests = report && (!drill || drill.stage === 'ask') ? movesFrom(chess) : new Map()
    const turn = chess.turn() === 'w' ? 'white' : 'black'
    const shapes: DrawShape[] = []
    if (graded) {
      if (graded.better && graded.grade !== 'book' && graded.loss >= 5) shapes.push({ orig: graded.better.from, dest: graded.better.to, brush: 'green' })
    }
    const mark = graded ? { move: graded.move, grade: graded.grade }
      : drill?.attempt && drill.grade ? { move: drill.attempt, grade: drill.grade } : undefined
    // Checkmate shows on every board, also when the user is trying out moves of their own.
    const badge: Icon | undefined = mark ? iconOf(mark.grade, mark.move.san) : last && chess.isCheckmate() ? 'checkmate' : undefined
    if (last && badge) {
      const atRightEdge = last.to[0] === (bottom === 'w' ? 'h' : 'a')
      shapes.push({ orig: last.to, customSvg: { html: boardBadge(badge, atRightEdge ? 'left' : 'right'), center: 'orig' } })
    }
    const clue = drill?.stage === 'ask' && drill.hint ? drill.items[drill.at].g.better!.from : undefined
    if (clue) shapes.push({ orig: clue, brush: 'yellow' })
    ground.set({
      fen: chess.fen(), orientation: bottom === 'w' ? 'white' : 'black', turnColor: turn,
      check: chess.isCheck(), lastMove: last ? [last.from, last.to] : undefined,
      movable: { color: report ? turn : undefined, dests },
      highlight: { custom: new Map(mark ? [[mark.move.from, `g-${mark.grade}`], [mark.move.to, `g-${mark.grade}`]] : []) },
    })
    ground.setAutoShapes(shapes)
  }

  /** What a side has taken, and by how many points its pieces are ahead. */
  function takenRow(side: Side): HTMLElement {
    const pieces = takenBy(line(), side)
    const lead = whiteLead(fen()) * (side === 'w' ? 1 : -1)
    const row = h('span', { className: `taken cg-wrap${pieces.length > 9 ? ' many' : ''}` })
    if (!pieces.length && lead <= 0) return row
    pieces.forEach((p, i) => {
      const piece = document.createElement('piece')
      piece.className = `${PIECE_NAME[p]} ${side === 'w' ? 'black' : 'white'}${i && pieces[i - 1] !== p ? ' next' : ''}`
      row.append(piece)
    })
    if (lead > 0) row.append(h('span', { className: 'lead' }, `+${lead}`))
    const kinds = [...new Set(pieces)].map((p) => {
      const n = pieces.filter((x) => x === p).length
      return `${n} ${PIECE_NAME[p]}${n > 1 ? 's' : ''}`
    })
    const label = [kinds.length && `Taken: ${kinds.join(', ')}`, lead > 0 && `${lead} ${lead === 1 ? 'point' : 'points'} ahead`].filter(Boolean).join('. ')
    row.title = label
    row.setAttribute('role', 'img')
    row.setAttribute('aria-label', label)
    return row
  }

  function renderStrips() {
    const strip = (el: HTMLElement, side: Side) => {
      const name = side === 'w' ? game.meta.white : game.meta.black
      const elo = side === 'w' ? game.meta.whiteElo : game.meta.blackElo
      const at = detour?.base ?? ply
      let clock: string | undefined
      for (let i = at; i > 0 && !clock; i--) if (played[i - 1].color === side) clock = game.clocks[i - 1] ?? '–'
      const accuracy = report?.accuracy[side]
      const spent = at > 0 && played[at - 1].color === side ? times?.[at - 1]?.spent : undefined
      const left = times?.[at - 1 - Number(at > 0 && played[at - 1].color !== side)]?.after
      const low = left !== undefined && !!pace && left <= lowTime(pace)
      el.classList.toggle('timed', !!times && at > 0)
      el.replaceChildren(
        h('i', { className: `side ${side}` }),
        h('span', { className: 'who' }, h('span', { className: 'who-name' }, h('b', {}, name), elo ? h('span', { className: 'muted elo' }, elo) : ''), takenRow(side)),
        h('span', { className: 'strip-end' },
          accuracy != null && h('span', { className: 'accuracy', title: 'Accuracy' }, `${accuracy.toFixed(1)}%`),
          spent !== undefined && h('span', { className: 'spent', title: 'Time spent on this move' }, `took ${shortTime(spent)}`),
          clock && clock !== '–' && h('span', { className: `clock${low ? ' low' : ''}`, title: low ? 'Low on time' : 'Time left' }, clock)))
    }
    strip(bottomStrip, bottom)
    strip(topStrip, bottom === 'w' ? 'b' : 'w')
  }

  function renderEval() {
    const e = currentEval()
    bar.classList.toggle('flipped', bottom === 'b')
    if (e) {
      const chance = evalChance(e)
      barFill.style.setProperty('--share', String(chance / 100))
      barText.textContent = scoreText(e).replace(/^[+-]/, '')
      barText.className = `bar-text ${chance >= 50 ? 'w' : 'b'}`
      bar.setAttribute('aria-label', `Evaluation ${scoreText(e)}`)
    }
    lines.replaceChildren(...(e?.lines ?? []).map((l) => h('div', { className: 'line' },
      h('b', {}, lineScore(l)), h('span', {}, lineSan(fen(), l.pv)))))
    if (!e) lines.replaceChildren(h('div', { className: 'line muted' }, 'Thinking…'))
    else if (e.over) lines.replaceChildren(h('div', { className: 'line muted' }, 'The game is over here.'))
  }

  function look(square?: string) {
    if (!square) return bird.look(-0.4, 0.2)
    const rank = Number(square[1])
    bird.look(-1, ((bottom === 'w' ? 8 - rank : rank - 1) - 2.5) / 5)
  }

  function renderCoach() {
    if (!report) return
    coachActions.replaceChildren()
    if (drill) return renderDrill(drill)
    if (detour) {
      const last = detour.moves[detour.at - 1]
      bird.mood('calm')
      look(last.to)
      coachHead.replaceChildren(h('b', {}, `Trying ${last.san}`), h('span', { className: 'score' }, live ? scoreText(live) : '…'))
      coachText.textContent = live
        ? `${standingText(live)}${live.depth ? ` Depth ${live.depth}.` : ''}`
        : 'Working it out…'
      coachActions.append(h('button', { type: 'button', className: 'button', onclick: () => goTo(detour!.base) }, 'Back to the game'))
      return
    }
    const g = report.moves[ply - 1]
    if (!g) {
      bird.mood('calm')
      look()
      coachHead.replaceChildren(h('b', {}, report.opening?.slice(4) ?? 'Review ready'))
      const mine = game.me && ratingOf(report, game.me)
      const keys = report.moves.filter(isKey).length
      coachText.textContent = (mine ? `You played at about ${mine} level in this game. ` : '') + (keys
        ? `${keys} key ${keys === 1 ? 'moment' : 'moments'} to look at. You can also move the pieces to try your own ideas.`
        : 'No big swings in this one. You can also move the pieces to try your own ideas.')
      if (keys) coachActions.append(h('button', { type: 'button', className: 'button', onclick: nextKey }, 'Go to the first one'))
      coachActions.append(h('button', { type: 'button', className: 'button quiet', onclick: startPlaying }, 'Play the game'))
      return
    }
    bird.mood(MOOD[g.grade] ?? 'calm')
    look(g.move.to)
    const shown = iconOf(g.grade, g.move.san)
    coachHead.replaceChildren(svg(gradeIcon(shown)),
      h('b', {}, `${g.move.san}: ${iconLabel(shown).toLowerCase()}`),
      h('span', { className: 'score' }, scoreText(evals[ply])))
    coachText.textContent = coachWords(g)
    if (g.better && g.grade !== 'book' && g.loss >= 2) {
      coachActions.append(h('button', { type: 'button', className: 'button', onclick: () => showBetter(g) }, `Show ${g.better.san}`))
    }
  }

  function standingText(e: Eval): string {
    if (e.over) return e.over === 'draw' ? 'This is a draw.' : 'Checkmate.'
    const chance = evalChance(e)
    const side: Side = chance >= 50 ? 'w' : 'b'
    const best = Math.max(chance, 100 - chance)
    return standing(best) === 'about equal' ? 'About equal.' : `${stands(side, best, game.me)}.`
  }

  /** Opens the phone's own share menu, or copies the link on a computer. */
  /** Without knowing who the user is, the card is about the winner. */
  function cardButton(r: Report): HTMLElement {
    const side = game.me ?? (game.meta.result === '0-1' ? 'b' : 'w')
    const make = async () => {
      button.disabled = true
      try {
        await showCard({ game, report: r, evals: evals as Eval[], rating: { w: ratingOf(r, 'w'), b: ratingOf(r, 'b') }, side }, game.meta.date && dayOf(game.meta.date))
      } catch (e) {
        console.error(e)
        coachText.textContent = "The picture couldn't be made. Try again."
      }
      button.disabled = false
    }
    const button = h('button', { type: 'button', className: 'button quiet share-button', onclick: make },
      icon('M4.5 5h15v14h-15zM4.5 16l4.5-4.5 3.5 3.5 2.5-2.5 4.5 4M15 9h.01'), 'Result card')
    return button
  }

  function sharing(review: SavedReview): HTMLElement[] {
    const note = h('div', { className: 'share-note', role: 'status' })
    const showLink = (link: string) => {
      const field = h('input', { value: link, readOnly: true, 'aria-label': 'Link to this review' })
      note.replaceChildren(h('p', {}, 'Copy this link to share the review:'), field)
      field.select()
    }
    const share = async () => {
      const link = shareLink({ ...review, me: review.me ?? guest?.bottom })
      const title = `${game.meta.white} vs ${game.meta.black}, reviewed on Blunderwise`
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try {
          return await navigator.share({ title, url: link })
        } catch (e) {
          if ((e as Error).name === 'AbortError') return // closed the menu
        }
      }
      try {
        await navigator.clipboard.writeText(link)
        note.replaceChildren(h('p', {}, 'Link copied. Anyone who opens it sees this review.'))
      } catch {
        showLink(link)
      }
    }
    return [h('button', { type: 'button', className: 'button quiet share-button', onclick: share },
      icon('M12 15V4M8 7.5L12 3.5l4 4M7 11H5v9h14v-9h-2'), 'Share'), note]
  }

  function buildSummary(r: Report, review: SavedReview) {
    const { depth } = review
    const jump = (side: Side, grade: Grade) => {
      const hits = r.moves.filter((m) => m.side === side && m.grade === grade)
      goTo((hits.find((m) => m.ply > ply) ?? hits[0]).ply)
    }
    const cell = (side: Side, grade: Grade) => {
      const n = r.counts[side][grade] ?? 0
      return h('td', {}, n
        ? h('button', { type: 'button', title: `Show ${sideName(side)}'s moves graded ${GRADES[grade].many.toLowerCase()}`, onclick: () => jump(side, grade) }, n)
        : h('span', { className: 'muted' }, 0))
    }
    const accuracy = (s: Side) => r.accuracy[s] === null ? '–' : r.accuracy[s]!.toFixed(1)
    const practice = (['w', 'b'] as const).filter((s) => !game.me || s === game.me)
      .map((s) => ({ s, list: practiceMoves(r, s) })).filter(({ list }) => list.length)
    const [shareButton, shareNote] = sharing(review)
    summary.replaceChildren(
      h('div', { className: 'row practise' }, ...practice.map(({ s, list }) =>
        h('button', { type: 'button', className: 'button', onclick: () => startDrill(s, list.map(exercise)) },
          `Practise ${game.me ? 'your' : `${sideName(s)}'s`} ${list.length === 1 ? 'mistake' : `${list.length} mistakes`}`)), shareButton, cardButton(r)),
      shareNote,
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, game.meta.white), h('td'), h('th', { scope: 'col' }, game.meta.black))),
        h('tbody', {},
          h('tr', { className: 'accuracy-row' }, h('td', {}, accuracy('w')), h('th', { scope: 'row' }, 'Accuracy'), h('td', {}, accuracy('b'))),
          h('tr', { className: 'accuracy-row' }, h('td', {}, ratingOf(r, 'w') ?? '–'), h('th', { scope: 'row' }, 'Game rating'), h('td', {}, ratingOf(r, 'b') ?? '–')),
          ...GRADE_ORDER.filter((g) => g !== 'forced' || r.counts.w.forced || r.counts.b.forced).map((g) => h('tr', {},
            cell('w', g), h('th', { scope: 'row' }, svg(gradeIcon(g)), GRADES[g].many), cell('b', g))))),
      timeSection(r) ?? '',
      h('p', { className: 'muted footnote' }, total < MIN_MOVES * 2
        ? 'This game is too short to estimate a rating.'
        : game.meta.whiteElo || game.meta.blackElo
          ? 'Game rating is an estimate of how strongly each side played in this one game.'
          : 'Game rating is a rough estimate here, because this game lists no player ratings.'),
      h('p', { className: 'muted footnote' },
        `Stockfish 19 at depth ${depth}. `,
        depth < DEEP && h('button', { type: 'button', className: 'text-button', onclick: () => analyse(DEEP) }, 'Review again, deeper'),
        game.meta.url && h('a', { href: game.meta.url, target: '_blank', rel: 'noopener' }, 'Open the original game')))
  }

  /** How each side used the clock, for games that come with clock times. */
  function timeSection(r: Report): HTMLElement | null {
    if (!times) return null
    const faults = r.moves.map(faultOf)
    const of = (side: Side) => r.moves.filter((m) => m.side === side && times[m.ply - 1])
    const seconds = (m: GradedMove) => times[m.ply - 1]!.spent
    const jump = (moves: GradedMove[], text: string | number, title: string) => h('td', {}, moves.length
      ? h('button', { type: 'button', title, onclick: () => goTo((moves.find((m) => m.ply > ply) ?? moves[0]).ply) }, text)
      : h('span', { className: 'muted' }, 0))
    const row = (label: string, cell: (side: Side) => HTMLElement) =>
      h('tr', {}, cell('w'), h('th', { scope: 'row' }, label), cell('b'))
    const faulty = (kind: 'rushed' | 'low', side: Side) => r.moves.filter((m) => m.side === side && faults[m.ply - 1] === kind)
    const errors = (side: Side) => r.moves.filter((m) => m.side === side && ['mistake', 'miss', 'blunder'].includes(m.grade)).length
    const me = game.me
    const advice = me && timeAdvice(errors(me), faulty('rushed', me).length, faulty('low', me).length)
    return h('section', { className: 'time' },
      h('h2', {}, 'Time spent on each move'),
      advice ? h('p', {}, advice) : '',
      timeChart(r.moves, times, faults, (p) => goTo(p)),
      h('p', { className: 'time-key muted' },
        h('span', {}, h('i', { className: 'w' }), game.meta.white), h('span', {}, h('i', { className: 'b' }), game.meta.black),
        faults.some(Boolean) && h('span', {}, h('i', { className: 'fault' }), 'Rushed or low-time mistake')),
      h('table', {},
        h('thead', { className: 'visually-hidden' }, h('tr', {}, h('th', { scope: 'col' }, game.meta.white), h('td'), h('th', { scope: 'col' }, game.meta.black))),
        h('tbody', {},
          row('Average', (s) => h('td', {}, shortTime(of(s).reduce((a, m) => a + seconds(m), 0) / of(s).length))),
          row('Longest', (s) => {
            const slowest = of(s).reduce((a, m) => (seconds(m) > seconds(a) ? m : a))
            return jump([slowest], shortTime(seconds(slowest)), `Show ${slowest.move.san}`)
          }),
          row('Rushed mistakes', (s) => jump(faulty('rushed', s), faulty('rushed', s).length, `Show ${sideName(s)}'s rushed mistakes`)),
          row('Low-time mistakes', (s) => jump(faulty('low', s), faulty('low', s).length, `Show ${sideName(s)}'s mistakes when low on time`)))))
  }

  function buildMoves(r: Report) {
    const rows: HTMLElement[] = []
    for (const m of r.moves) {
      const no = m.move.before.split(' ')[5]
      if (m.side === 'w' || !rows.length) {
        rows.push(h('li', {}, h('span', { className: 'no' }, `${no}.`), m.side === 'b' && h('span', { className: 'gap' }, '…')))
      }
      const shown = iconOf(m.grade, m.move.san)
      rows.at(-1)!.append(h('button', {
        type: 'button', 'data-ply': m.ply, title: iconLabel(shown) + (times?.[m.ply - 1] ? `, ${shortTime(times[m.ply - 1]!.spent)}` : ''), onclick: () => goTo(m.ply),
      }, svg(gradeIcon(shown)), h('span', { className: 'san' }, m.move.san), h('span', { className: 'muted' }, scoreText(evals[m.ply]))))
    }
    moveList.replaceChildren(...rows)
  }

  // ---- Analysis ----------------------------------------------------------
  async function analyse(depth: number) {
    stopPlaying()
    if (guest) unsaved.hidden = true
    analysing = new AbortController()
    const { signal } = analysing
    hush()
    report = undefined
    detour = null
    evals = []
    const progress = h('progress', { max: total + 1, value: 0, 'aria-label': 'Analysis progress' })
    const cancel = h('button', { type: 'button', className: 'button quiet', onclick: () => { location.hash = '#/' } }, 'Cancel')
    bird.mood('calm')
    coachHead.replaceChildren(h('b', {}, 'Looking through your game'))
    coachText.textContent = 'Starting the engine…'
    coachActions.replaceChildren(progress, cancel)
    render()
    try {
      const result = await analyseGame(game, depth, signal, (partial, done) => {
        evals = partial
        progress.value = done
        coachText.textContent = `${done} of ${total + 1} positions checked.`
        const gap = partial.findIndex((e) => !e)
        ply = Math.max(0, (gap < 0 ? partial.length : gap) - 1)
        graph.draw(partial)
        graph.select(null)
        renderBoard()
        renderStrips()
        renderEval()
        look(played[ply - 1]?.to)
      })
      analysing = undefined
      const review: SavedReview = { ...game, depth, evals: result, savedAt: Date.now() }
      keep(review)
      await show(review)
    } catch (e) {
      if (signal.aborted) return
      analysing = undefined
      console.error(e)
      bird.mood('doubtful')
      coachHead.replaceChildren(h('b', {}, 'The review stopped'))
      coachText.textContent = e instanceof Error ? e.message : 'The engine stopped unexpectedly.'
      coachActions.replaceChildren(h('button', { type: 'button', className: 'button', onclick: () => analyse(depth) }, 'Try again'), cancel)
    }
  }

  /** Shown above a shared review until the visitor keeps it. */
  function offerToKeep(r: SavedReview) {
    unsaved.replaceChildren(
      h('p', {}, 'Someone shared this review with you.'),
      h('div', { className: 'row' },
        h('button', { type: 'button', className: 'button', onclick: () => {
          keep({ ...r, savedAt: Date.now() }, () => {
            unsaved.replaceChildren(h('p', {}, 'Saved. You can find it under Your reviews.'))
            unsaved.hidden = false
          })
        } }, 'Save to my reviews'),
        h('button', { type: 'button', className: 'button quiet', onclick: () => { unsaved.hidden = true } }, 'Not now')))
    unsaved.hidden = false
  }

  /** Saves the review. With no room left, the user decides what goes, if anything. */
  function keep(r: SavedReview, done?: () => void) {
    if (saveReview(r)) {
      unsaved.hidden = true
      keepSafe()
      done?.()
      return
    }
    const oldest = Math.min(5, reviews().length)
    unsaved.replaceChildren(
      h('p', {}, oldest
        ? "This review isn't saved: your saved reviews have used up the space this browser allows."
        : "This review isn't saved: this browser isn't letting the site store anything."),
      oldest ? h('div', { className: 'row' },
        h('button', { type: 'button', className: 'button', onclick: () => { deleteOldest(oldest); keep(r, done) } },
          oldest === 1 ? 'Delete the oldest review and save this one' : `Delete the ${oldest} oldest and save this one`),
        h('button', { type: 'button', className: 'button quiet', onclick: () => { unsaved.hidden = true } }, 'Not now')) : '')
    unsaved.hidden = false
  }

  async function show(r: SavedReview) {
    evals = r.evals
    depthUsed = r.depth
    const next = await bookReport(r)
    if (gone) return
    report = next
    ply = 0
    tab = 'summary'
    graph.draw(evals, report.moves)
    buildSummary(report, r)
    buildMoves(report)
    render()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select')) return
    if (!report || (drill && e.key !== 'f')) return
    // On a focused button or link, Space already means "press this".
    if (e.key === ' ' && (e.target as HTMLElement).closest('button, a')) return
    const act = { ArrowLeft: back, ArrowRight: forward, ArrowUp: () => goTo(0), ArrowDown: () => goTo(total), f: flip, ' ': () => (playing ? stopPlaying() : startPlaying()) }[e.key]
    if (!act) return
    e.preventDefault()
    act()
  }
  addEventListener('keydown', onKey)

  render()
  if (saved && guest) offerToKeep(saved)
  if (saved) show(saved)
  else analyse(prefs().depth)

  return {
    el,
    title: `${game.meta.white} vs ${game.meta.black} | Blunderwise`,
    destroy() {
      gone = true
      stopPlaying()
      hush()
      if (supported) speechSynthesis.removeEventListener('voiceschanged', fillVoices)
      analysing?.abort()
      liveEngine?.quit()
      removeEventListener('keydown', onKey)
      board.destroy()
    },
  }
}

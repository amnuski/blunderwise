import { openings } from './book'
import { h } from './dom'
import type { View } from './main'
import { owl } from './owl'
import {
  advice, byDate, byOpening, change, gameStats, mean, myNames, mySide, smooth, timeShare,
  type GameStats, type OpeningStats, type Speed,
} from './progress'
import { prefs, reviews } from './store'
import type { Side } from './types'

/** Kept while the site is open, so coming back to the page is instant. */
const known = new Map<string, GameStats | null>()

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const dayOf = (date: string) => {
  const [y, m, d] = date.split('.').map(Number)
  return y && m && d ? new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : date.replace(/\.\?\?/g, '')
}
const RESULT = { win: 'Won', draw: 'Drew', loss: 'Lost' }

export function progressView(): View {
  let gone = false
  const bird = owl()
  bird.mood('calm')
  const words = h('p', {}, 'Adding up your games…')
  const body = h('div', { className: 'progress-body' })
  const el = h('article', { className: 'progress-page' },
    h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, bird.el), h('div', {}, h('h1', {}, 'Your progress'), words)),
    body)

  const load = async () => {
    const list = reviews()
    const names = myNames(list, [prefs().chesscom, prefs().lichess])
    const book = await openings()
    const games: GameStats[] = []
    const skipped = { short: 0, unknown: 0 }
    let pause = performance.now()
    for (const [i, r] of list.entries()) {
      if (gone) return
      const side = mySide(r, names)
      if (!side) { skipped.unknown++; continue }
      const key = `${r.id}:${r.savedAt}:${side}`
      if (!known.has(key)) known.set(key, gameStats(r, side, book))
      const stats = known.get(key)
      if (stats) games.push(stats)
      else skipped.short++
      // Let the page breathe, so it never freezes on a long list.
      if (performance.now() - pause > 40) {
        words.textContent = `Adding up your games: ${i + 1} of ${list.length}`
        await new Promise((next) => setTimeout(next))
        pause = performance.now()
      }
    }
    if (!gone) show(games.sort(byDate), skipped)
  }

  const show = (all: GameStats[], skipped: { short: number; unknown: number }) => {
    const left = skippedText(skipped)
    if (!all.length) {
      words.textContent = 'Review a few of your games, and this page shows how you are improving.'
      body.replaceChildren(h('p', {}, h('a', { href: '#/', className: 'button' }, 'Review a game')), left)
      return
    }
    const speeds = [...new Set(all.map((g) => g.speed))]
    const range = h('select', { 'aria-label': 'How many games', onchange: () => draw() },
      ...[10, 30].filter((n) => n < all.length).map((n) => h('option', { value: String(n) }, `Last ${n} games`)),
      h('option', { value: 'all' }, 'All games'))
    range.value = all.length > 30 ? '30' : 'all'
    const speed = h('select', { 'aria-label': 'Speed', onchange: () => draw() },
      h('option', { value: '' }, 'All speeds'), ...speeds.map((s) => h('option', { value: s }, s)))
    const filters = h('div', { className: 'row progress-filters' }, all.length > 10 && range, speeds.length > 1 && speed)
    filters.hidden = !filters.children.length
    const content = h('div')
    const draw = () => {
      const picked = all.filter((g) => !speed.value || g.speed === (speed.value as Speed))
      const games = range.value === 'all' ? picked : picked.slice(-Number(range.value))
      words.textContent = advice(games)
      bird.mood((change(games.map((g) => g.accuracy))?.by ?? 0) >= 2 ? 'pleased' : 'calm')
      content.replaceChildren(...sections(games))
    }
    draw()
    body.replaceChildren(h('p', {}, h('a', { href: '#/practice', className: 'button' }, 'Practise your mistakes')), filters, content, left)
  }

  void load()
  return { el, title: 'Your progress | Blunderwise', destroy: () => { gone = true } }
}

function skippedText({ short, unknown }: { short: number; unknown: number }): HTMLElement | string {
  const parts = [
    short && `${plural(short, 'game')} with fewer than 10 moves`,
    unknown && `${plural(unknown, 'pasted game')} where I can't tell which player you are`,
  ].filter(Boolean)
  return h('p', { className: 'muted progress-note' },
    `This page uses the reviews saved in this browser.${parts.length ? ` Not counted: ${parts.join(', and ')}.` : ''}`)
}

function sections(games: GameStats[]): HTMLElement[] {
  const count = (outcome: GameStats['outcome']) => games.filter((g) => g.outcome === outcome).length
  const accuracy = games.map((g) => g.accuracy)
  const rating = games.map((g) => g.rating)
  const errors = games.map((g) => g.mistakes + g.blunders)
  const none = '–'
  const one = (n: number | null) => n?.toFixed(1) ?? none
  const time = timeShare(games)
  return [
    h('p', { className: 'progress-record' }, h('b', {}, plural(games.length, 'game')),
      `: ${count('win')} won, ${count('draw')} drawn, ${count('loss')} lost`),
    h('div', { className: 'metrics' },
      metric('Accuracy', `${one(mean(accuracy))}%`, difference(accuracy, 1, true),
        lineChart(games, accuracy, (n) => `${n.toFixed(1)}%`, [0, 100])),
      metric('Game rating', mean(rating)?.toFixed(0) ?? none, difference(rating, 0, true),
        lineChart(games, rating, (n) => n.toFixed(0), [0, 3200])),
      metric('Mistakes and blunders per game', one(mean(errors)), difference(errors, 1, false), errorChart(games))),
    h('div', { className: 'progress-key muted' },
      h('span', {}, h('i', { className: 'dot' }), 'One game'), h('span', {}, h('i', { className: 'line' }), 'Average of the last 5'),
      h('span', {}, h('i', { className: 'mistake' }), 'Mistakes'), h('span', {}, h('i', { className: 'blunder' }), 'Blunders')),
    h('section', {}, h('h2', {}, 'Openings'), h('p', {}, h('a', { href: '#/openings' }, 'Train your openings')), h('div', { className: 'opening-tables' }, ...(['w', 'b'] as const).map((s) => openingTable(games, s)))),
    ...(time.games && time.errors ? [timePart(time)] : []),
    gameTable(games),
  ]
}

const metric = (label: string, value: string, delta: HTMLElement | string, chart: HTMLElement) =>
  h('section', { className: 'metric' }, h('h2', {}, label), h('p', { className: 'metric-value' }, h('b', {}, value), ' ', delta), chart)

/** How the latest games compare with those before, marked as good or bad news. */
function difference(values: (number | null)[], digits: number, higherIsBetter: boolean): HTMLElement | string {
  const c = change(values)
  if (!c) return ''
  const size = Math.abs(c.by).toFixed(digits)
  if (Number(size) === 0) return h('span', { className: 'muted' }, `same as the ${c.games} games before`)
  const good = c.by > 0 === higherIsBetter
  return h('span', { className: 'muted' }, h('i', { className: good ? 'good' : 'bad' }, c.by > 0 ? '▲' : '▼'), ` ${size} over your last ${c.games} games`)
}

// ---- Charts ----------------------------------------------------------------

/** Round numbers that cover the values, with at most five lines. */
export function scale(values: number[], [min, max]: [number, number]): number[] {
  const [lo, hi] = [Math.min(...values), Math.max(...values)]
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 4) ?? 1000
  const from = Math.max(min, Math.floor(lo / step) * step)
  let to = Math.min(max, Math.ceil(hi / step) * step)
  if (to === from) to = Math.min(max, from + step)
  const start = to === from ? from - step : from
  return Array.from({ length: Math.round((to - start) / step) + 1 }, (_, i) => start + i * step)
}

/** The frame every chart shares: lines with numbers, first and last day, and a label for the game under the pointer. */
function frame(games: GameStats[], ticks: number[], label: string, read: (g: GameStats, i: number) => string, ...marks: Node[]) {
  const [low, high] = [ticks[0], ticks.at(-1)!]
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100
  const hair = h('div', { className: 'chart-hair', hidden: true })
  const value = h('strong')
  const about = h('span')
  const tip = h('div', { className: 'chart-tip', hidden: true }, value, about)
  const plot = h('div', { className: 'plot' },
    ...ticks.map((t) => { const line = h('div', { className: 'tick' }, h('span', {}, t)); line.style.top = `${y(t)}%`; return line }),
    ...marks, hair, tip)
  const at = (e: MouseEvent) => {
    const box = plot.getBoundingClientRect()
    return Math.min(games.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * games.length)))
  }
  plot.addEventListener('pointermove', (e) => {
    const i = at(e)
    const x = ((i + 0.5) / games.length) * 100
    hair.hidden = tip.hidden = false
    hair.style.left = tip.style.left = `${x}%`
    tip.style.transform = `translateX(-${x}%)`
    value.textContent = read(games[i], i)
    about.textContent = `vs ${games[i].opponent}, ${dayOf(games[i].date)}`
  })
  plot.addEventListener('pointerleave', () => { hair.hidden = tip.hidden = true })
  plot.addEventListener('click', (e) => { location.hash = `#/review/${games[at(e)].id}` })
  const [first, last] = [dayOf(games[0].date), dayOf(games.at(-1)!.date)]
  return h('div', { className: 'trend', role: 'img', 'aria-label': label }, plot,
    h('div', { className: 'trend-days muted' }, h('span', {}, first), first !== last && h('span', {}, last)))
}

function lineChart(games: GameStats[], values: (number | null)[], format: (n: number) => string, limits: [number, number]): HTMLElement {
  const real = values.filter((v) => v !== null)
  if (!real.length) return h('p', { className: 'muted' }, 'Nothing to show yet.')
  const ticks = scale(real, limits)
  const [low, high] = [ticks[0], ticks.at(-1)!]
  const x = (i: number) => ((i + 0.5) / games.length) * 100
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100
  const dots = h('div', { className: `dots${games.length > 60 ? ' small' : ''}` })
  values.forEach((v, i) => {
    if (v === null) return
    const dot = h('i')
    dot.style.left = `${x(i)}%`
    dot.style.top = `${y(v)}%`
    dots.append(dot)
  })
  const average = smooth(values)
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  line.setAttribute('viewBox', '0 0 100 100')
  line.setAttribute('preserveAspectRatio', 'none')
  line.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  const points = average.flatMap((v, i) => (v === null ? [] : `${x(i).toFixed(2)},${y(v).toFixed(2)}`))
  // With only a few games an average line would claim more than it knows.
  path.setAttribute('d', points.length >= 5 ? `M${points.join('L')}` : '')
  line.append(path)
  return frame(games, ticks, `From ${format(real[0])} to ${format(real.at(-1)!)} over ${plural(games.length, 'game')}`,
    (_, i) => (values[i] === null ? 'No rating' : format(values[i]!)), dots, line)
}

function errorChart(games: GameStats[]): HTMLElement {
  const top = Math.max(1, ...games.map((g) => g.mistakes + g.blunders))
  const ticks = scale([0, top], [0, 999])
  const high = ticks.at(-1)!
  const bars = h('div', { className: 'columns' }, ...games.map((g) => {
    const part = (n: number, className: string) => {
      if (!n) return false
      const block = h('i', { className })
      block.style.height = `${(n / high) * 100}%`
      return block
    }
    return h('div', {}, part(g.mistakes, 'mistake'), part(g.blunders, 'blunder'))
  }))
  return frame(games, ticks, `Mistakes and blunders in ${plural(games.length, 'game')}`,
    (g) => `${plural(g.mistakes, 'mistake')}, ${plural(g.blunders, 'blunder')}`, bars)
}

// ---- Tables ----------------------------------------------------------------

function openingTable(games: GameStats[], side: Side): HTMLElement {
  const all = byOpening(games.filter((g) => g.side === side))
  const row = (o: OpeningStats) => h('tr', {}, h('th', { scope: 'row' }, o.name), h('td', {}, o.games),
    h('td', {}, `${o.win}-${o.draw}-${o.loss}`), h('td', {}, `${o.accuracy.toFixed(0)}%`))
  const rows = h('tbody', {}, ...all.slice(0, 6).map(row))
  const more = all.length > 6 && h('button', { type: 'button', className: 'text-button', onclick: () => {
    rows.append(...all.slice(6).map(row))
    ;(more as HTMLElement).remove()
  } }, `Show ${all.length - 6} more`)
  return h('div', {},
    h('h3', {}, h('i', { className: `side ${side}` }), side === 'w' ? 'As White' : 'As Black'),
    all.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Opening'), h('th', { scope: 'col' }, 'Games'),
      h('th', { scope: 'col', title: 'Won, drawn, lost' }, 'W-D-L'), h('th', { scope: 'col' }, 'Accuracy'))), rows)
      : h('p', { className: 'muted' }, `No games as ${side === 'w' ? 'White' : 'Black'} yet.`),
    more)
}

function timePart({ games, errors, rushed, low, other }: ReturnType<typeof timeShare>): HTMLElement {
  const parts = [['rushed', 'Rushed, with time to spare', rushed], ['low', 'Low on time', low], ['other', 'Time was not the problem', other]] as const
  return h('section', {}, h('h2', {}, 'Mistakes and the clock'),
    h('p', { className: 'muted' }, `${plural(errors, 'mistake or blunder', 'mistakes and blunders')} in ${plural(games, 'game')} with clock times.`),
    h('div', { className: 'share', 'aria-hidden': 'true' }, ...parts.filter(([, , n]) => n).map(([id, , n]) => {
      const part = h('i', { className: id })
      part.style.flexGrow = String(n)
      return part
    })),
    h('ul', { className: 'share-key' }, ...parts.map(([id, label, n]) => h('li', {}, h('i', { className: id }), label,
      h('b', {}, n), h('span', { className: 'muted' }, `${Math.round((n / errors) * 100)}%`)))))
}

function gameTable(games: GameStats[]): HTMLElement {
  return h('details', { className: 'all-games' }, h('summary', {}, 'See every game as a table'),
    h('div', { className: 'table-scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ...['Game', 'Played', 'Result', 'Accuracy', 'Rating', 'Mistakes', 'Blunders'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...[...games].reverse().map((g) => h('tr', {},
        h('th', { scope: 'row' }, h('a', { href: `#/review/${g.id}` }, `vs ${g.opponent}`)),
        h('td', {}, dayOf(g.date)), h('td', {}, g.outcome ? RESULT[g.outcome] : '–'), h('td', {}, `${g.accuracy.toFixed(1)}%`),
        h('td', {}, g.rating ?? '–'), h('td', {}, g.mistakes), h('td', {}, g.blunders)))))))
}

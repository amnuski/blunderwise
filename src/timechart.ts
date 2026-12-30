import { h, svg } from './dom'
import type { GradedMove } from './grade'
import { GRADES } from './grades'
import { shortTime, type MoveTime, type TimeFault } from './time'

const H = 100

/** Time spent on each move: White's bars go up from the middle, Black's go down. */
export function timeChart(
  moves: GradedMove[], times: (MoveTime | undefined)[], faults: (TimeFault | undefined)[], onPick: (ply: number) => void,
) {
  const offset = moves[0].side === 'w' ? 0 : 1
  const columns = Math.ceil((moves.length + offset) / 2)
  const column = (i: number) => Math.floor((i + offset) / 2)
  const longest = Math.max(1, ...times.map((t) => t?.spent ?? 0))
  const sizeOf = (t: MoveTime) => Math.max(1.5, (t.spent / longest) * (H / 2 - 4))
  const bars = moves.map((m, i) => {
    const t = times[i]
    if (!t) return ''
    const size = sizeOf(t)
    return `<rect class="${m.side}" x="${column(i) + 0.12}" width="0.76" y="${m.side === 'w' ? H / 2 - 1 - size : H / 2 + 1}" height="${size}"/>`
  })
  const plot = svg(`<svg viewBox="0 0 ${columns} ${H}" preserveAspectRatio="none" aria-hidden="true">${bars.join('')}</svg>`)
  // A rushed move has hardly any bar to colour, so faults get a dot at the end of theirs.
  const dots = h('div', { className: 'chart-dots' })
  moves.forEach((m, i) => {
    if (!faults[i]) return
    const dot = h('i', { className: 'fault' })
    dot.style.left = `${((column(i) + 0.5) / columns) * 100}%`
    dot.style.top = `${H / 2 + (m.side === 'w' ? -1 : 1) * (sizeOf(times[i]!) + 8)}%`
    dots.append(dot)
  })
  const hair = h('div', { className: 'chart-hair', hidden: true })
  const tipValue = h('strong')
  const tipLabel = h('span')
  const tip = h('div', { className: 'chart-tip', hidden: true }, tipValue, tipLabel)
  const el = h('div', { className: 'chart time-chart', role: 'img', 'aria-label': `Time spent on each move. The longest took ${shortTime(longest)}.` }, plot, dots, hair, tip)

  /** The move under the pointer: its column, and White's or Black's half. */
  const at = (e: MouseEvent) => {
    const box = el.getBoundingClientRect()
    const col = Math.min(columns - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * columns)))
    return col * 2 - offset + (e.clientY - box.top < box.height / 2 ? 0 : 1)
  }
  el.addEventListener('pointermove', (e) => {
    const i = at(e)
    const [m, t] = [moves[i], times[i]]
    hair.hidden = tip.hidden = !m || !t
    if (!m || !t) return
    const x = ((column(i) + 0.5) / columns) * 100
    hair.style.left = tip.style.left = `${x}%`
    tip.style.transform = `translateX(-${x}%)`
    tipValue.textContent = shortTime(t.spent)
    tipLabel.textContent = `${m.move.before.split(' ')[5]}${m.side === 'w' ? '.' : '...'} ${m.move.san} \u00b7 ${GRADES[m.grade].label}`
  })
  el.addEventListener('pointerleave', () => { hair.hidden = tip.hidden = true })
  el.addEventListener('click', (e) => { const m = moves[at(e)]; if (m) onPick(m.ply) })
  return el
}

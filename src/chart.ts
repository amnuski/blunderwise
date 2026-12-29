import { h, svg } from './dom'
import { evalChance, type GradedMove } from './grade'
import { scoreText } from './explain'
import { GRADES, KEY_GRADES } from './grades'
import type { Eval } from './types'

const W = 1000
const H = 100

/**
 * Win chance over the game, drawn like the evaluation bar laid on its side:
 * the light area is White's share.
 */
export function chart(total: number, onPick: (ply: number) => void) {
  const plot = svg(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path class="chart-area"/><line class="chart-mid" x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/><path class="chart-line"/></svg>`)
  const area = plot.querySelector('.chart-area')!
  const line = plot.querySelector('.chart-line')!
  const dots = h('div', { className: 'chart-dots' })
  const cursor = h('div', { className: 'chart-cursor' })
  const hair = h('div', { className: 'chart-hair', hidden: true })
  const tipValue = h('strong')
  const tipLabel = h('span')
  const tip = h('div', { className: 'chart-tip', hidden: true }, tipValue, tipLabel)
  const el = h('div', { className: 'chart', role: 'img', 'aria-label': "White's winning chances over the game" }, plot, dots, cursor, hair, tip)

  let evals: (Eval | undefined)[] = []
  let moves: GradedMove[] = []
  const xOf = (ply: number) => (ply / Math.max(1, total)) * 100

  const plyAt = (e: PointerEvent | MouseEvent) => {
    const box = el.getBoundingClientRect()
    return Math.min(total, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * total)))
  }
  el.addEventListener('pointermove', (e) => {
    const ply = plyAt(e)
    const ev = evals[ply]
    hair.hidden = tip.hidden = !ev
    if (!ev) return
    hair.style.left = `${xOf(ply)}%`
    const m = moves[ply - 1]
    tipValue.textContent = scoreText(ev)
    tipLabel.textContent = m
      ? `${m.move.before.split(' ')[5]}${m.side === 'w' ? '.' : '...'} ${m.move.san} · ${GRADES[m.grade].label}`
      : ply === 0 ? 'Start' : `Move ${Math.ceil(ply / 2)}`
    tip.style.left = `${xOf(ply)}%`
    tip.style.transform = `translateX(-${xOf(ply)}%)`
  })
  el.addEventListener('pointerleave', () => { hair.hidden = tip.hidden = true })
  el.addEventListener('click', (e) => { if (evals[plyAt(e)]) onPick(plyAt(e)) })

  return {
    el,
    draw(next: (Eval | undefined)[], graded: GradedMove[] = []) {
      evals = next
      moves = graded
      // While analysing, positions finish slightly out of order: draw the solid part.
      const gap = evals.findIndex((e) => !e)
      const known = (gap < 0 ? evals : evals.slice(0, gap)) as Eval[]
      const pts = known.map((e, i) => `${(xOf(i) * W) / 100},${(H - evalChance(e)).toFixed(1)}`)
      line.setAttribute('d', pts.length ? `M${pts.join('L')}` : '')
      area.setAttribute('d', pts.length ? `M0,${H}L${pts.join('L')}L${(xOf(known.length - 1) * W) / 100},${H}Z` : '')
      dots.replaceChildren(...moves.filter((m) => KEY_GRADES.includes(m.grade)).map((m) => {
        const dot = h('i')
        dot.style.left = `${xOf(m.ply)}%`
        dot.style.top = `${100 - evalChance(evals[m.ply]!)}%`
        dot.style.background = GRADES[m.grade].color
        return dot
      }))
    },
    select(ply: number | null) {
      cursor.hidden = ply === null
      if (ply !== null) cursor.style.left = `${xOf(ply)}%`
    },
  }
}

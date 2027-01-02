import { h } from './dom'
import { scoreText } from './explain'
import { evalChance } from './grade'
import type { Eval, Side } from './types'

/** The bar beside the board that shows who is winning. */
export function evalBar() {
  const fill = h('div', { className: 'bar-fill' })
  const text = h('span', { className: 'bar-text' })
  const el = h('div', { className: 'bar', role: 'img' }, fill, text)
  return {
    el,
    /** Without a score yet, the bar stays where it was. */
    show(e: Eval | undefined, bottom: Side) {
      el.classList.toggle('flipped', bottom === 'b')
      if (!e) return
      const chance = evalChance(e)
      fill.style.setProperty('--share', String(chance / 100))
      text.textContent = scoreText(e).replace(/^[+-]/, '')
      text.className = `bar-text ${chance >= 50 ? 'w' : 'b'}`
      el.setAttribute('aria-label', `Evaluation ${scoreText(e)}`)
    },
  }
}
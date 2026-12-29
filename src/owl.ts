import { svg } from './dom'

export type Mood = 'calm' | 'pleased' | 'alarmed' | 'doubtful'

/** The Blunderwise mascot as the coach: same drawing as the icon, with live eyes. */
export function owl() {
  const el = svg(`
<svg class="owl" viewBox="96 88 320 324" aria-hidden="true">
  <path class="owl-body" d="M120 112q0-12 12-12h44q12 0 12 12v28h40v-28q0-12 12-12h32q12 0 12 12v28h40v-28q0-12 12-12h44q12 0 12 12v142q0 22-22 28l-18 5 14 71h20q14 0 14 14v24q0 14-14 14H126q-14 0-14-14v-24q0-14 14-14h20l14-71-18-5q-22-6-22-28z"/>
  <circle cx="196" cy="210" r="48" fill="#F2A541"/><circle cx="316" cy="210" r="48" fill="#F2A541"/>
  <g class="owl-pupils">
    <g class="owl-pupil"><circle cx="196" cy="210" r="23" fill="#14213D"/><circle cx="204" cy="201" r="7" fill="#F4EBD9"/></g>
    <g class="owl-pupil"><circle cx="316" cy="210" r="23" fill="#14213D"/><circle cx="324" cy="201" r="7" fill="#F4EBD9"/></g>
  </g>
  <g class="owl-lids-low owl-lid"><path d="M146 240q50-34 100 0v24h-100zM266 240q50-34 100 0v24h-100z"/></g>
  <g class="owl-lids-top owl-lid"><path d="M146 160h100v36l-100 0zM266 160h100v36l-100 0z"/></g>
  <path fill="#D9782D" d="M256 280l-20-32q-3-8 6-8h28q9 0 6 8z"/>
</svg>`)
  return {
    el,
    /** x and y from -1 to 1. */
    look(x: number, y: number) {
      const len = Math.max(1, Math.hypot(x, y))
      el.style.setProperty('--look-x', `${(x / len) * 20}px`)
      el.style.setProperty('--look-y', `${(y / len) * 20}px`)
    },
    mood(m: Mood) { el.dataset.mood = m },
  }
}

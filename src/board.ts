import { Chess, type PieceSymbol, type Square } from 'chess.js'
import { Chessground } from '@lichess-org/chessground'
import type { Key } from '@lichess-org/chessground/types'
import { h } from './dom'
import { PIECE_NAME } from './material'
import type { Side } from './types'

interface Options {
  fen: () => string
  bottom: () => Side
  onMove: (from: Key, to: Key, promotion?: PieceSymbol) => void
  /** A pawn reached the last rank, and the choice of piece is about to show. */
  onAsk?: () => void
  /** No piece was chosen: the board has to be drawn again, with the pawn back. */
  onCancel: () => void
}

/** The board people move pieces on, with the choice of piece for a pawn that gets to the end. */
export function playBoard({ fen, bottom, onMove, onAsk, onCancel }: Options) {
  const el = h('div', { className: 'board' })
  /** The choice of piece, while a pawn waits on the last rank. */
  let picker: HTMLElement | undefined

  const ground = Chessground(el, {
    animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 },
    premovable: { enabled: false },
    movable: { free: false, showDests: true, events: { after: (from, to) => {
      const { type, color } = new Chess(fen()).get(from as Square)!
      if (type === 'p' && /[18]$/.test(to)) askPromotion(to, color, (piece) => onMove(from, to, piece))
      else onMove(from, to)
    } } },
    drawable: { brushes: {
      green: { key: 'g', color: '#4B8A32', opacity: 0.9, lineWidth: 11 },
      red: { key: 'r', color: '#C5322C', opacity: 0.9, lineWidth: 10 },
      blue: { key: 'b', color: '#3F74C9', opacity: 0.9, lineWidth: 10 },
      yellow: { key: 'y', color: '#F2A541', opacity: 0.9, lineWidth: 10 },
    } },
  })

  /** Shows the four pieces on the pawn's file. Choosing none takes the move back. */
  function askPromotion(square: Key, side: Side, choose: (piece: PieceSymbol) => void) {
    onAsk?.()
    const file = 'abcdefgh'.indexOf(square[0])
    const buttons = (['q', 'n', 'r', 'b'] as const).map((p) => {
      const piece = document.createElement('piece')
      piece.className = `${PIECE_NAME[p]} ${side === 'w' ? 'white' : 'black'}`
      const label = `Promote to a ${PIECE_NAME[p]}`
      return h('button', { type: 'button', title: label, 'aria-label': label, onclick: () => { closePicker(); choose(p) } }, piece)
    })
    const onkeydown = (e: KeyboardEvent) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
      const letter = 'qnrb'.indexOf(e.key.toLowerCase())
      if (e.key === 'Escape') onCancel()
      else if (step) buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + 4) % 4].focus()
      else if (letter >= 0 && e.key.length === 1) buttons[letter].click()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    // The queen sits on the promotion square, which is at the near edge when the other side's pawn gets there.
    picker = h('div', { className: 'promotion', role: 'dialog', 'aria-label': 'Choose a piece', onkeydown, onclick: (e: Event) => { if (e.target === picker) onCancel() } },
      h('div', { className: side === bottom() ? '' : 'near', style: `left: ${(bottom() === 'w' ? file : 7 - file) * 12.5}%` }, ...buttons))
    showPicker()
    buttons[0].focus({ preventScroll: true })
  }
  /** Goes in the board's own box, which can be a few pixels smaller than the space for it. */
  function showPicker() {
    if (picker) el.querySelector('cg-container')!.append(picker)
  }
  function closePicker() {
    picker?.remove()
    picker = undefined
  }

  const resize = new ResizeObserver(() => {
    if (!el.clientWidth) return
    ground.redrawAll() // empties the board element
    showPicker()
  })
  resize.observe(el)

  return { el, ground, closePicker, destroy: () => { resize.disconnect(); ground.destroy() } }
}

/** Where every piece can go, the way the board wants it. */
export function movesFrom(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>()
  for (const m of chess.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to])
  return dests
}

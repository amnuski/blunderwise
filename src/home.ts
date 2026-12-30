import { h, svg } from './dom'
import { getTheApp } from './install'
import { COPYRIGHT } from './licences'
import { onStatus } from './sync'
import { owl } from './owl'
import {
  chessComGames, gameUrl, lichessGame, lichessGameId, lichessGames, parseGame, UserError,
  type GameListing, type Page,
} from './sources'
import { exportReviews, importReviews, type Imported } from './backup'
import { deleteReview, keepSafe, loadSync, prefs, reviews, saveReview, setPending, setPrefs, spaceUsed, type Prefs } from './store'
import { accuracyOf } from './grade'
import { dueCount } from './trainer'
import type { Game, SavedReview } from './types'
import type { View } from './main'

const TABS: [Prefs['tab'], string][] = [['chesscom', 'Chess.com'], ['lichess', 'Lichess'], ['pgn', 'Paste a game']]
const DEPTHS: [number, string, string][] = [
  [13, 'Quick', 'A few seconds'], [15, 'Standard', 'Best for most games'], [18, 'Deep', 'Slower, more exact'],
]
const BATCH = 25

const day = (t: number) => {
  const d = new Date(t)
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export function homeView(notice?: string): View {
  const bird = owl()
  bird.mood('calm')
  const track = (e: PointerEvent) => {
    const b = bird.el.getBoundingClientRect()
    bird.look((e.clientX - b.left - b.width / 2) / 260, (e.clientY - b.top - b.height / 2) / 260)
  }
  addEventListener('pointermove', track)

  const start = (game: Game) => {
    setPending(game)
    location.hash = `#/review/${game.id}`
  }

  const message = h('p', { className: 'message', role: 'status' }, notice ?? '')
  const results = h('div', { className: 'games' })
  const formSlot = h('div')
  let request = 0
  /** Ticks the listed games that have a saved review; runs again when reviews are deleted or brought back. */
  let mark = () => {}

  const attempt = async (busyText: string, job: (stale: () => boolean) => Promise<void>) => {
    const mine = ++request
    const stale = () => mine !== request
    message.textContent = busyText
    message.classList.remove('error')
    try {
      await job(stale)
      if (!stale()) message.textContent = ''
    } catch (e) {
      if (stale()) return
      if (!(e instanceof UserError)) console.error(e)
      message.textContent = e instanceof UserError ? e.message : 'Something went wrong loading that. Try again.'
      message.classList.add('error')
    }
  }

  const row = (g: GameListing, reviewed: HTMLElement) => h('li', {}, h('button', {
    type: 'button', className: 'game-row',
    onclick: () => attempt('', async () => start(parseGame(g.pgn, g.me))),
  },
    h('span', { className: `outcome ${g.outcome}` }, { win: 'Won', loss: 'Lost', draw: 'Drew' }[g.outcome]),
    h('span', { className: 'versus' },
      h('i', { className: `side ${g.me}`, title: `You played ${g.me === 'w' ? 'White' : 'Black'}` }),
      h('b', {}, g.opponent), g.opponentElo && h('span', { className: 'muted' }, g.opponentElo)),
    reviewed,
    h('span', { className: 'muted speed' }, g.speed),
    h('span', { className: 'muted' }, day(g.playedAt))))

  const showGames = (first: Page) => {
    const list = h('ul')
    const moreButton = h('button', { type: 'button', className: 'button quiet' }, 'Show older games')
    let queue: GameListing[] = []
    let page = first
    const ticks = new Map<GameListing, HTMLElement>()
    mark = () => {
      const saved = new Map(reviews().filter((r) => r.meta.url).map((r) => [r.meta.url, r]))
      for (const [g, el] of ticks) {
        const review = saved.get(gameUrl(g.pgn))
        if (!review) el.replaceChildren()
        else if (!el.firstChild) el.append(...tick(review, g))
      }
    }
    const fill = () => {
      list.append(...queue.splice(0, BATCH).map((g) => {
        const el = h('span', { className: 'reviewed' })
        ticks.set(g, el)
        return row(g, el)
      }))
      moreButton.hidden = !queue.length && !page.more
      mark()
    }
    moreButton.onclick = () => queue.length
      ? fill()
      : attempt('Loading older games…', async (stale) => {
          const next = await page.more!()
          if (stale()) return
          page = next
          queue = [...page.games]
          fill()
        })
    queue = [...page.games]
    fill()
    results.replaceChildren(
      page.games.length ? h('h2', {}, 'Pick a game') : h('p', { className: 'muted' }, 'No standard games found for this player.'),
      list, moreButton)
  }

  const playerForm = (tab: 'chesscom' | 'lichess') => {
    const site = tab === 'chesscom' ? 'Chess.com' : 'Lichess'
    const input = h('input', {
      id: 'player', name: 'player', value: prefs()[tab], required: true, autocomplete: 'off', spellcheck: false, autocapitalize: 'off',
    })
    const submit = () => attempt(`Getting games from ${site}…`, async (stale) => {
      const name = input.value.trim()
      results.replaceChildren()
      const gameId = tab === 'lichess' ? lichessGameId(name) : undefined
      if (gameId) {
        const pgn = await lichessGame(gameId)
        if (!stale()) start(parseGame(pgn))
        return
      }
      const page = await (tab === 'chesscom' ? chessComGames(name) : lichessGames(name))
      if (stale()) return
      setPrefs({ [tab]: name })
      showGames(page)
    })
    const form = h('form', { className: 'import', onsubmit: (e: Event) => { e.preventDefault(); submit() } },
      h('label', { htmlFor: 'player' }, tab === 'chesscom' ? 'Your Chess.com username' : 'Your Lichess username, or a game link'),
      h('div', { className: 'field' }, input, h('button', { className: 'button', type: 'submit' }, 'Find games')))
    if (input.value) queueMicrotask(submit)
    return form
  }

  const pgnForm = () => {
    const input = h('textarea', { id: 'pgn', rows: 9, spellcheck: false, placeholder: '1. e4 e5 2. Nf3 Nc6 …' })
    const file = h('input', {
      type: 'file', accept: '.pgn,.txt', id: 'pgn-file', className: 'visually-hidden',
      onchange: async () => { input.value = (await file.files?.[0]?.text()) ?? input.value },
    })
    return h('form', {
      className: 'import',
      onsubmit: (e: Event) => { e.preventDefault(); attempt('', async () => start(parseGame(input.value))) },
    },
      h('label', { htmlFor: 'pgn' }, 'The game in PGN format'), input,
      h('div', { className: 'row' }, h('button', { className: 'button', type: 'submit' }, 'Review game'), file,
        h('label', { htmlFor: 'pgn-file', className: 'button quiet' }, 'Open a file')))
  }

  const tabButtons = TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': 'import-panel', onclick: () => pick(id),
  }, label))
  const pick = (tab: Prefs['tab']) => {
    request++
    setPrefs({ tab })
    if (message.textContent !== notice) message.textContent = ''
    results.replaceChildren()
    tabButtons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i][0] === tab)))
    formSlot.replaceChildren(tab === 'pgn' ? pgnForm() : playerForm(tab))
  }

  const depth = h('fieldset', { className: 'depth' }, h('legend', {}, 'Analysis'),
    ...DEPTHS.map(([value, label, hint]) => h('label', {},
      h('input', { type: 'radio', name: 'depth', value, checked: prefs().depth === value, onchange: () => setPrefs({ depth: value }) }),
      h('b', {}, label), h('span', { className: 'muted' }, hint))))

  const recent = savedReviews(() => mark())

  const el = h('div', { className: 'home' },
    h('section', { className: 'home-main' },
      h('div', { className: 'home-intro' }, h('div', { className: 'home-owl' }, bird.el),
        h('div', {}, h('h1', {}, 'Review every game you play'),
          h('p', {}, 'Stockfish runs on your own device, so there is no daily limit.'))),
      h('div', { className: 'card' },
        h('div', { className: 'tabs', role: 'tablist', 'aria-label': 'Where is the game?' }, ...tabButtons),
        h('div', { id: 'import-panel', role: 'tabpanel' }, formSlot, depth, message, results))),
    recent.el,
    getTheApp(() => {
      scrollTo({ top: 0 })
      formSlot.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
    }),
    h('footer', { className: 'home-footer muted' }, `${COPYRIGHT}. Free software under the GPL. `, h('a', { href: '#/licences' }, 'Licences'), ' · ', h('a', { href: '#/privacy' }, 'Privacy')))
  pick(prefs().tab)
  return { el, title: 'Blunderwise: free chess game review', destroy: () => { request++; recent.stop(); removeEventListener('pointermove', track) } }
}

/** A tick with the accuracy of the player whose games are listed. */
function tick(r: SavedReview, g: GameListing): (Node | string)[] {
  const accuracy = accuracyOf(r, r.evals)[g.me]
  return [
    icon('M5 12.5l4.5 4.5L19 7.5'),
    h('span', { className: 'visually-hidden' }, accuracy === null ? 'Reviewed' : 'Reviewed, accuracy '),
    accuracy === null ? '' : `${accuracy.toFixed(0)}%`,
  ]
}

/** The list of saved reviews, with a way to delete them and to change your mind. */
function savedReviews(onChange: () => void): { el: HTMLElement; stop: () => void } {
  const count = h('span', { className: 'muted' })
  const note = h('p', { className: 'muted' })
  const list = h('ul')
  const more = h('button', { type: 'button', className: 'button quiet' }, 'Show more')
  let queue = reviews()

  const practiceWords = h('span', { className: 'muted' })
  const practice = h('a', { href: '#/practice', className: 'practice-link' },
    icon('M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01'),
    h('span', {}, h('b', {}, 'Practise your mistakes'), practiceWords), icon('M9 6l6 6-6 6'))

  const train = h('a', { href: '#/openings', className: 'practice-link' },
    icon('M4 5.5h6.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 0-1.5-1.5H4zM20 5.5h-6.5A1.5 1.5 0 0 0 12 7v12a1.5 1.5 0 0 1 1.5-1.5H20z'),
    h('span', {}, h('b', {}, 'Train your openings'), h('span', { className: 'muted' }, 'The first ten moves of your games')), icon('M9 6l6 6-6 6'))

  const summarise = () => {
    const total = reviews().length
    const again = dueCount()
    practice.hidden = train.hidden = !total
    practiceWords.textContent = again ? `${again} ${again === 1 ? 'position' : 'positions'} to repeat today` : 'Positions from all your games'
    count.textContent = total ? String(total) : ''
    const used = spaceUsed()
    note.textContent = !total
      ? 'Games you review are kept here, in this browser, so you can reopen them instantly.'
      : used >= 0.8
        ? `Saved reviews fill about ${Math.round(used * 100)}% of the space this browser allows. Delete some you no longer need to make room.`
        : ''
    note.classList.toggle('warning', used >= 0.8)
    note.hidden = !note.textContent
    exportButton.hidden = !total
  }

  const row = (r: SavedReview): HTMLLIElement => {
    const names = `${r.meta.white} vs ${r.meta.black}`
    const score = h('span', { className: 'recent-score' })
    const item = h('li', {},
      h('a', { href: `#/review/${r.id}` },
        h('span', {}, h('b', {}, r.meta.white), h('span', { className: 'muted' }, ' vs '), h('b', {}, r.meta.black)),
        score, h('span', { className: 'muted recent-meta' }, [r.meta.result, day(r.savedAt)].filter(Boolean).join(' · '))),
      h('button', { type: 'button', className: 'icon-button', title: 'Delete this review', 'aria-label': `Delete the review of ${names}`, onclick: remove },
        icon('M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7')))
    const accuracy = accuracyOf(r, r.evals)
    const show = (n: number | null) => (n === null ? '–' : n.toFixed(0))
    score.textContent = `${show(accuracy.w)} – ${show(accuracy.b)}`
    score.title = 'Accuracy, White – Black'

    function remove() {
      const gone = h('li', { className: 'deleted' })
      const undo = h('button', { type: 'button', className: 'text-button', onclick: () => {
        if (!saveReview(r)) return void (gone.firstChild!.textContent = 'No room to bring it back.')
        const back = row(r)
        gone.replaceWith(back)
        summarise()
        onChange()
        back.querySelector('a')?.focus()
      } }, 'Undo')
      gone.append(h('span', { className: 'muted', role: 'status' }, `Deleted ${names}.`), undo)
      if (!deleteReview(r.id)) return
      item.replaceWith(gone)
      summarise()
      onChange()
      undo.focus()
    }
    return item
  }

  const fill = () => {
    list.append(...queue.splice(0, 12).map(row))
    more.hidden = !queue.length
  }
  more.onclick = fill

  const reload = () => {
    queue = reviews()
    list.replaceChildren()
    fill()
    summarise()
    onChange()
  }

  const status = h('p', { className: 'message', role: 'status' })
  const say = (words: string, error = false) => {
    status.textContent = words
    status.classList.toggle('error', error)
  }
  const exportButton = h('button', { type: 'button', className: 'button quiet', onclick: () => {
    const total = reviews().length
    const now = new Date()
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
    const name = `blunderwise-reviews-${date}.json`
    const href = URL.createObjectURL(new Blob([exportReviews()], { type: 'application/json' }))
    h('a', { href, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(href), 60_000)
    say(`${reviewCount(total)} exported to ${name}. Look in your downloads.`)
  } }, 'Export reviews')
  const file = h('input', {
    type: 'file', accept: '.json,application/json', id: 'reviews-file', className: 'visually-hidden',
    onchange: async () => {
      const chosen = file.files?.[0]
      if (!chosen) return
      say('Importing…')
      try {
        const text = await chosen.text()
        await new Promise((done) => setTimeout(done, 30)) // lets "Importing…" show first
        const result = importReviews(text)
        if (!result) return say("That isn't a Blunderwise reviews file. To review a PGN, use “Paste a game”.", true)
        say(importWords(result), result.noRoom > 0)
        if (!result.added && !result.deeper) return
        keepSafe()
        reload()
      } catch (e) {
        console.error(e)
        say("That file couldn't be read. Try again.", true)
      } finally {
        file.value = '' // so the same file can be chosen again
      }
    },
  })

  fill()
  summarise()

  const syncWords = h('span')
  const syncLink = h('a', { href: '#/sync' })
  const syncLine = h('p', { className: 'muted sync-line' }, syncWords, ' ', syncLink)
  let seen: number | undefined
  const stop = onStatus((s) => {
    syncLink.textContent = loadSync() ? 'Sync settings' : 'Sync your devices'
    syncWords.textContent = !loadSync() ? 'Or sign in and it happens by itself.' : s.kind === 'ok' ? 'Reviews are up to date.' : s.text
    if (seen !== undefined && s.arrived !== seen) reload()
    seen = s.arrived
  })
  const el = h('section', { className: 'recent' }, practice, train, h('h2', {}, 'Your reviews ', count), note, list, more,
    h('div', { className: 'backup' },
      h('p', { className: 'muted' }, 'Export your reviews to keep a backup, or to import them on another device.'),
      h('div', { className: 'row' }, exportButton, file, h('label', { htmlFor: 'reviews-file', className: 'button quiet' }, 'Import reviews')),
      status, syncLine))
  return { el, stop }
}

const reviewCount = (n: number) => `${n} review${n === 1 ? '' : 's'}`

/** What an import did, in words. */
function importWords({ added, deeper, already, noRoom, damaged }: Imported): string {
  return [
    added ? `${reviewCount(added)} added.` : !deeper && !noRoom && !damaged ? 'Nothing new to add.' : '',
    deeper && `${reviewCount(deeper)} replaced by a deeper one.`,
    already && `${reviewCount(already)} already here.`,
    noRoom && `${reviewCount(noRoom)} didn't fit: this browser is out of space. Delete some you no longer need, then import again.`,
    damaged && `${reviewCount(damaged)} left out because the file is damaged.`,
  ].filter(Boolean).join(' ')
}

export const icon = (d: string) =>
  svg(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`)

import { pack, unpack } from './share'
import { loadSync, mergeReviews, removeReviews, reviews, saveSync, watchReviews, type SyncState } from './store'
import type { SavedReview } from './types'

/** One saved review as it is kept online. A deleted one leaves a note, so that other devices delete it too. */
export interface Entry { id: string; depth: number; savedAt: number; packed?: string; deleted?: boolean }

export interface Cloud {
  uid: string
  /** What changed online after `cursor`, or everything without one, oldest first and a few at a time. */
  changes(cursor?: string): AsyncIterable<{ entries: Entry[]; cursor: string }>
  write(entries: Entry[]): Promise<void>
}

/** Looking at everything now and then catches anything the "what changed" list may have missed. */
const FULL = 7 * 24 * 3600_000
const BATCH = 25
/** The same limit as in firestore.rules, which would refuse the whole batch. */
const MAX = 20_000

/** Changes the notes about syncing. They are read again every time, because the user may delete a review meanwhile. */
function note(uid: string, change: (s: SyncState) => void): SyncState {
  const state = loadSync()
  if (state?.uid !== uid) throw new Error('stopped') // signed out while this was running
  change(state)
  if (!saveSync(state)) throw new Error('full')
  return state
}

/** Brings this device and the online copy together. Returns how many reviews had no room here. */
export async function syncWith(cloud: Cloud, progress: (text: string) => void = () => {}, changed = () => {}): Promise<number> {
  const { uid } = cloud
  let state = loadSync()
  if (state?.uid !== uid) {
    state = { uid, known: {}, gone: [], fullAt: 0, syncedAt: 0 }
    if (!saveSync(state)) throw new Error('full')
  }

  // ---- What other devices did
  const full = Date.now() - state.fullAt > FULL
  let cursor = full ? undefined : state.cursor
  let noRoom = 0, fetched = 0
  for await (const page of cloud.changes(cursor)) {
    const { known, gone } = note(uid, () => {})
    const here = new Map(reviews().map((r) => [r.id, r.depth]))
    const remove: string[] = [], incoming: SavedReview[] = []
    for (const e of page.entries) {
      if (gone.includes(e.id)) continue // deleted here; the online copy goes below
      const mine = here.get(e.id)
      if (e.deleted) {
        // A review made again since then stays, and goes back online below.
        if (mine !== undefined && known[e.id] >= mine) remove.push(e.id)
      } else if (mine === undefined || e.depth > mine) {
        const review = e.packed ? unpack(e.packed) : null
        if (review?.id === e.id) incoming.push({ ...review, savedAt: e.savedAt })
      }
    }
    if (remove.length && !removeReviews(remove)) throw new Error('full')
    if (incoming.length) noRoom += mergeReviews(incoming, true).noRoom
    if (remove.length || incoming.length) changed()
    const now = new Set(reviews().map((r) => r.id))
    note(uid, (s) => {
      for (const e of page.entries) {
        if (e.deleted) delete s.known[e.id]
        else if (now.has(e.id) || s.gone.includes(e.id)) s.known[e.id] = e.depth
      }
    })
    cursor = page.cursor
    fetched += page.entries.length
    progress(`Getting reviews: ${fetched}`)
  }

  // ---- What this device did
  const { known, gone } = note(uid, () => {})
  const queue: (SavedReview | string)[] = [...gone, ...reviews().filter((r) => !(known[r.id] >= r.depth))]
  for (let i = 0; i < queue.length; i += BATCH) {
    if (queue.length > BATCH) progress(`Sending reviews: ${i} of ${queue.length}`)
    const entries = queue.slice(i, i + BATCH).flatMap((item): Entry[] => {
      if (typeof item === 'string') return [{ id: item, depth: 0, savedAt: 0, deleted: true }]
      try {
        const packed = pack(item)
        if (packed.length < MAX) return [{ id: item.id, depth: item.depth, savedAt: item.savedAt, packed }]
      } catch (e) {
        console.error(e)
      }
      return [] // far too long to send; it stays on this device
    })
    if (entries.length) await cloud.write(entries)
    note(uid, (s) => {
      const deleted = new Set(entries.filter((e) => e.deleted).map((e) => e.id))
      s.gone = s.gone.filter((id) => !deleted.has(id))
      for (const e of entries) {
        if (e.deleted) delete s.known[e.id]
        else s.known[e.id] = e.depth
      }
    })
  }
  note(uid, (s) => {
    s.syncedAt = Date.now()
    // Reviews without room here are asked for again next time.
    if (noRoom) return
    s.cursor = cursor
    if (full) s.fullAt = Date.now()
  })
  return noRoom
}

// ---- Running it ------------------------------------------------------------

export interface Status {
  kind: 'off' | 'busy' | 'ok' | 'problem'
  text: string
  /** Goes up when another device's changes reach this one. */
  arrived: number
}

let status: Status = { kind: 'off', text: '', arrived: 0 }
let running: Promise<void> | undefined
let again = false
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<(s: Status) => void>()

const tell = (kind: Status['kind'], text: string) => {
  status = { ...status, kind, text }
  listeners.forEach((f) => f(status))
}
/** Calls back now and on every change, until the returned function is called. */
export function onStatus(f: (s: Status) => void): () => void {
  listeners.add(f)
  f(status)
  return () => { listeners.delete(f) }
}

export function problemText(e: unknown): string {
  const code = (e as { code?: string }).code ?? (e as Error).message ?? ''
  if (code === 'signed-out') return 'You were signed out. Sign in again to keep syncing.'
  if (code === 'full') return 'This browser is out of space. Delete some reviews you no longer need.'
  if (/permission-denied/.test(code)) return 'Syncing was refused. Sign out and sign in again.'
  if (/admin-restricted|operation-not-allowed/.test(code)) return 'New accounts are turned off at the moment.'
  if (/user-mismatch/.test(code)) return 'That is a different Google account. Choose the one you are signed in with here.'
  if (/resource-exhausted/.test(code)) return "Today's free limit is used up. Syncing goes on tomorrow."
  if (/popup-blocked/.test(code)) return 'Your browser blocked the sign-in window. Try once more. If it happens again, allow pop-ups for this site.'
  if (!navigator.onLine || /unavailable|network|fetch|import|deadline/i.test(code)) return "Can't reach the internet. Your reviews are safe here and will sync later."
  return 'Something went wrong while syncing. It will try again later.'
}

/** Syncs now. A second call while one is running makes it go round once more. */
export function sync(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  clearTimeout(timer)
  running = (async () => {
    try {
      do {
        again = false
        tell('busy', 'Syncing…')
        const { connect } = await import('./cloud')
        const cloud = await connect()
        if (!cloud) throw new Error('signed-out')
        const noRoom = await syncWith(cloud, (text) => tell('busy', text), () => { status.arrived++ })
        tell(noRoom ? 'problem' : 'ok', noRoom ? `${noRoom} ${noRoom === 1 ? "review doesn't" : "reviews don't"} fit: this browser is out of space.` : 'Synced')
      } while (again)
    } catch (e) {
      if ((e as Error).message === 'stopped') return tell('off', '')
      if (!(e as { code?: string }).code) console.error(e)
      tell('problem', problemText(e))
    } finally {
      running = undefined
    }
  })()
  return running
}

/** Starts syncing on devices that are signed in. Everyone else downloads nothing extra. */
export function startSync() {
  const soon = (ms: number) => {
    if (!loadSync()) return
    clearTimeout(timer)
    timer = setTimeout(sync, ms)
  }
  watchReviews(() => soon(3000))
  addEventListener('online', () => soon(1000))
  document.addEventListener('visibilitychange', () => {
    const state = loadSync()
    if (!document.hidden && state && Date.now() - state.syncedAt > 5 * 60_000) soon(500)
  })
  soon(500)
}

/** Stops syncing on this device, and waits for anything still on its way. Saved reviews stay. */
export async function stopSync() {
  clearTimeout(timer)
  saveSync(null)
  await running
  tell('off', '')
}

/** Forgets the account on this device. */
export async function leave() {
  await stopSync()
  await (await import('./cloud')).leaveAccount()
}

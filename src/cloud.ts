import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence, browserPopupRedirectResolver, deleteUser, getRedirectResult, GoogleAuthProvider,
  indexedDBLocalPersistence, initializeAuth, reauthenticateWithPopup, reauthenticateWithRedirect, signInWithPopup,
  signInWithRedirect, signOut,
} from 'firebase/auth'
import {
  collection, doc, getDocs, getFirestore, limit, orderBy, query, serverTimestamp, startAfter,
  Timestamp, where, writeBatch, type QueryConstraint,
} from 'firebase/firestore/lite'
import type { Cloud, Entry } from './sync'

// Loaded only for people who sign in. These values aren't secret: they say which project to talk to.
// What an account may read and write is decided by the rules in firestore.rules.
/**
 * The live site goes to Google and back in the same tab, because some browsers block a sign-in window even
 * when told not to. That needs Firebase's sign-in pages on our own address (see vercel.json), and that
 * address among the authorised redirect URIs in Google Cloud. Anywhere else, a window is used.
 */
const HOME = 'blunderwise.vercel.app'
const sameTab = location.host === HOME

const app = initializeApp({
  apiKey: 'AIzaSyDzxv5zBTQjBnXJMFq9TXKTUV2MTvzDW18',
  authDomain: sameTab ? HOME : 'blunderwise.firebaseapp.com',
  projectId: 'blunderwise',
  appId: '1:25110207910:web:ec63bbeb54e4a7fe618367',
})
/**
 * Firebase loads a helper page before it can open the sign-in window. Left alone, phones load it on every
 * visit, and computers only after the click, when on a slow connection the browser blocks a window that
 * comes too late. So it's loaded when a button that opens a window is about to show, and never otherwise.
 * `_initialize` and `_shouldInitProactively` aren't official: check signing in after updating Firebase.
 */
class Helper extends (browserPopupRedirectResolver as unknown as new () => { _initialize(a: unknown): Promise<unknown> }) {
  get _shouldInitProactively() { return false }
}
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: Helper as unknown as typeof browserPopupRedirectResolver,
})
export const readyToSignIn = async () => {
  if (!sameTab) await (auth as unknown as { _popupRedirectResolver: Helper })._popupRedirectResolver._initialize(auth)
}
const db = getFirestore(app)

const PAGE = 25

export async function account(): Promise<{ uid: string; email: string } | null> {
  await auth.authStateReady()
  const user = auth.currentUser
  return user && { uid: user.uid, email: user.email ?? 'your Google account' }
}

/** Has to be called straight from a click, or the browser blocks the window. On the live site it leaves the page. */
export const signIn = () => {
  const google = new GoogleAuthProvider()
  google.setCustomParameters({ prompt: 'select_account' })
  return sameTab ? signInWithRedirect(auth, google) : signInWithPopup(auth, google)
}
export const leaveAccount = () => signOut(auth)
/** Throws what went wrong at Google, when just back from there. */
export const checkReturn = () => getRedirectResult(auth)

/** Google wants a recent sign-in, at most five minutes old, before an account can be deleted. */
export async function signedInRecently(): Promise<boolean> {
  const { authTime, issuedAtTime } = await auth.currentUser!.getIdTokenResult(true)
  return Date.parse(issuedAtTime) - Date.parse(authTime) < 4 * 60_000
}
export const signInAgain = () => {
  const user = auth.currentUser!
  const google = new GoogleAuthProvider()
  if (user.email) google.setCustomParameters({ login_hint: user.email })
  return sameTab ? reauthenticateWithRedirect(user, google) : reauthenticateWithPopup(user, google)
}
/** The reviews go first: without the account, nobody could reach them any more. */
export async function deleteAccount() {
  const user = auth.currentUser!
  const list = collection(db, 'users', user.uid, 'reviews')
  for (;;) {
    const { docs } = await getDocs(query(list, limit(200)))
    if (!docs.length) break
    const batch = writeBatch(db)
    docs.forEach((d) => batch.delete(d.ref))
    await batch.commit()
  }
  await deleteUser(user)
}

export async function connect(): Promise<Cloud | null> {
  const user = await account()
  if (!user) return null
  const list = collection(db, 'users', user.uid, 'reviews')
  return {
    uid: user.uid,
    async *changes(cursor) {
      const [seconds, nanos] = cursor?.split('.').map(Number) ?? []
      let from: QueryConstraint[] = cursor ? [where('updated', '>', new Timestamp(seconds, nanos))] : []
      for (;;) {
        const { docs } = await getDocs(query(list, orderBy('updated'), ...from, limit(PAGE)))
        if (!docs.length) return
        const last: Timestamp = docs.at(-1)!.get('updated')
        yield {
          entries: docs.map((d): Entry => {
            const { depth, savedAt, packed, deleted } = d.data()
            return { id: d.id, depth, savedAt, packed, deleted }
          }),
          cursor: `${last.seconds}.${last.nanoseconds}`,
        }
        if (docs.length < PAGE) return
        // Reviews sent together share one time, so the next page starts after the last review, not after its time.
        from = [startAfter(docs.at(-1)!)]
      }
    },
    async write(entries) {
      const batch = writeBatch(db)
      for (const { id, ...rest } of entries) batch.set(doc(list, id), { ...rest, updated: serverTimestamp() })
      await batch.commit()
    },
  }
}

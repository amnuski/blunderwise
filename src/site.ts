/**
 * The live site goes to Google and back in the same tab, because some browsers block a sign-in window even
 * when told not to. That needs Firebase's sign-in pages on our own address (see vercel.json), and that
 * address among the authorised redirect URIs in Google Cloud. Anywhere else, a window is used.
 */
export const HOME = 'blunderwise.vercel.app'
export const sameTab = location.host === HOME

/** Whether an update has taken this version off the site. An app can stay open for days, and then can't load the rest of its code. */
export async function outdated(): Promise<boolean> {
  try {
    // Asking for the header only also goes past the copy that public/sw.js keeps.
    return (await fetch(import.meta.url, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) })).status === 404
  } catch {
    return false // no internet
  }
}

/**
 * The live site goes to Google and back in the same tab, because some browsers block a sign-in window even
 * when told not to. That needs Firebase's sign-in pages on our own address (see vercel.json), and that
 * address among the authorised redirect URIs in Google Cloud. Anywhere else, a window is used.
 */
export const HOME = 'blunderwise.vercel.app'
export const sameTab = location.host === HOME

import {
  BrowserOAuthClient,
  LoginContinuedInParentWindowError,
  type OAuthSession,
  TokenInvalidError,
  TokenRefreshError,
  TokenRevokedError,
} from '@atproto/oauth-client-browser'
import {createRoot, createSignal} from 'solid-js'
import {hasUmbraeScopes} from '#/horizon/umbrae/scopes'
import {BASE_SCOPE, fullScope} from './lib/oauth-scope'
import {signInScope} from '#/horizon/umbrae/sign-in'
import {setBootStage} from './lib/boot-stage'
import {UMBRAE_BUILD} from '#/horizon/umbrae/switch'

/*
 * A sign-in that ended while the app was open: the server refused to renew
 * it, or it was signed out or replaced in another tab. Reactive; the shell
 * shows a banner with a way to sign in again.
 */
const lostState = createRoot(() => {
  const [lost, setLost] = createSignal<{did: string; reason: string}>()
  return {lost, setLost}
})
export const lostSession = lostState.lost
const setLost = lostState.setLost
/* Set once this page's sign-in is in place. */
let started = false

/**
 * `transition:generic` is what the home timeline, threads and profiles need.
 * Narrower scopes can come later.
 */
/* The base permissions and, in an Umbrae build, Umbrae's too: the same list the site's sign-in document declares (lib/oauth-scope.ts). */
const SCOPE = fullScope(UMBRAE_BUILD)
export const CHAT_SCOPE = 'transition:chat.bsky'

const HANDLE_RESOLVER = 'https://bsky.social'

function isLoopback() {
  return location.hostname === '127.0.0.1' || location.hostname === '[::1]'
}

/*
 * On 127.0.0.1 the library builds the client from the loopback client id, so
 * nothing needs hosting. On a real origin the client document is served from
 * /client-metadata.json beside the app.
 */
function clientId() {
  if (isLoopback()) {
    const params = new URLSearchParams({redirect_uri: `${location.origin}/`, scope: SCOPE})
    return `http://localhost?${params}`
  }
  return `${location.origin}/client-metadata.json`
}

let client: BrowserOAuthClient | undefined

/*
 * The library deleting a stored session, here or (broadcast) in another
 * tab. Several things listen: this app's own "signed out" banner, and the
 * system accounts (an account linked to yours whose sign-in ended).
 */
type DeletedListener = (did: string, cause: unknown) => void
const deletedListeners = new Set<DeletedListener>()
export function addOAuthSessionDeletedListener(listener: DeletedListener) {
  deletedListeners.add(listener)
  return () => void deletedListeners.delete(listener)
}

/** A revocation this client asked for (a sign-out, a sign-in replacing an old session). */
export const isOAuthRevocationCause = (cause: unknown) => cause instanceof TokenRevokedError
/**
 * A refresh failure raised in this window. A deletion broadcast from another
 * tab carries a plain copy of its cause, so it never counts: only this
 * window's own evidence says a session died (system accounts
 * design SA-25).
 */
export const isOAuthRefreshFailure = (cause: unknown) => cause instanceof TokenRefreshError || cause instanceof TokenInvalidError

/** The page's OAuth client, once loaded (sign-in always runs first, at start). */
export function loadedOAuthClient(): BrowserOAuthClient {
  if (!client) throw new Error('The sign-in client is not ready')
  return client
}

/*
 * The sign-in library holds a lock across tabs while it renews a sign-in, for
 * as long as the renewal's request runs. A request that never ends would hold
 * it for good and every other tab would wait on it, so each of its requests
 * gives up after a while (the renewal then fails, and the lock is free).
 */
const SIGN_IN_REQUEST_MS = 15_000
function timed(init?: RequestInit): AbortSignal {
  const limit = AbortSignal.timeout(SIGN_IN_REQUEST_MS)
  return init?.signal ? AbortSignal.any([init.signal, limit]) : limit
}

/*
 * The sign-in helper (functions/oauth/relay.ts): Zenith Social signs its
 * sign-in requests as a confidential client, with a key that lives only on
 * the helper, so sessions last far longer than a browser app's two weeks.
 * The requests that need that signature (starting a sign-in, getting and
 * renewing tokens, signing out) are form posts carrying this client's id;
 * they go through the helper, which adds the signature and passes them on.
 * Everything else, posting and reading included, goes straight to the
 * account's server. Only form posts are looked at (never uploads or JSON).
 */
async function viaHelper(input: RequestInfo | URL, init?: RequestInit): Promise<{url: string; body: string; headers: Headers} | undefined> {
  if (isLoopback()) return undefined
  const req = input instanceof Request ? input : undefined
  const method = (init?.method ?? req?.method ?? 'GET').toUpperCase()
  if (method !== 'POST') return undefined
  const headers = new Headers(init?.headers ?? req?.headers)
  if (!(headers.get('content-type') ?? '').startsWith('application/x-www-form-urlencoded')) return undefined
  const body = req && init?.body === undefined ? await req.clone().text() : typeof init?.body === 'string' ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : undefined
  if (body === undefined || new URLSearchParams(body).get('client_id') !== clientId()) return undefined
  const url = req ? req.url : String(input)
  return {url, body, headers}
}

async function signInFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const helped = await viaHelper(input, init)
  if (helped) {
    const headers = new Headers({'content-type': 'application/x-www-form-urlencoded', 'x-zenith-target': helped.url})
    for (const h of ['dpop', 'accept']) {
      const v = helped.headers.get(h)
      if (v) headers.set(h, v)
    }
    return fetch('/oauth/relay', {method: 'POST', headers, body: helped.body, signal: timed(init ?? (input instanceof Request ? {signal: input.signal} : undefined))})
  }
  return fetch(input, {...init, signal: timed(init ?? (input instanceof Request ? {signal: input.signal} : undefined))})
}

/*
 * The client document, as the library is given it. The site's own document
 * says this client signs its requests (private_key_jwt, with the helper's
 * public key); the browser library can't sign (it drops any key, rightly),
 * and would refuse that document, so it gets a copy that says it doesn't
 * (none): it sends only the client id, and the helper adds the signature.
 * The account's server reads the real document and treats the sign-in as a
 * signed one.
 */
async function libraryClientMetadata(): Promise<Record<string, unknown>> {
  const res = await signInFetch(clientId(), {headers: {accept: 'application/json'}})
  if (!res.ok) throw new Error('Couldn’t read Zenith Social’s sign-in document')
  const doc = (await res.json()) as Record<string, unknown>
  const {jwks_uri: _uri, jwks: _jwks, token_endpoint_auth_signing_alg: _alg, ...rest} = doc
  return {...rest, token_endpoint_auth_method: 'none'}
}

async function getClient() {
  if (!client) {
    const options = {
      handleResolver: HANDLE_RESOLVER,
      fetch: signInFetch,
      onSessionDeleted: (sub: string, cause: unknown) => deletedListeners.forEach((l) => l(sub, cause)),
      /* Renewed or replaced (here or in another tab): signed in after all. */
      onSessionUpdated: (sub: string) => {
        if (lostState.lost()?.did === sub) setLost(undefined)
      },
    }
    client = isLoopback()
      ? await BrowserOAuthClient.load({clientId: clientId(), ...options} as never)
      : new BrowserOAuthClient({clientMetadata: await libraryClientMetadata(), ...options} as never)
  }
  return client
}

/*
 * The "signed out" banner: a sign-in removed after start-up (its renewal
 * refused, signed out in another tab…), for an account in the switcher.
 * Accounts linked as system accounts aren't the switcher's, so their sign-in
 * ending never shows it. Signing in replaces an account's old session,
 * which removes it first, so the banner waits to see whether a session is
 * still there.
 */
addOAuthSessionDeletedListener((sub, cause) => {
  if (!started || !knownAccounts().some((a) => a.did === sub)) return
  setTimeout(() => {
    void client
      ?.restore(sub, false)
      .then(() => lostState.lost()?.did === sub && setLost(undefined))
      .catch(() => setLost({did: sub, reason: cause instanceof Error ? cause.message : String(cause)}))
  }, 1500)
})

/*
 * Several accounts, with an account switcher: every signed-in
 * account's OAuth session stays in the browser's store, and this list
 * remembers which accounts there are and which one is open.
 */
/** `pdsUrl`: the account's server, once known (the system accounts read it; it's never guessed). */
export type KnownAccount = {did: string; handle?: string; avatar?: string; pdsUrl?: string}
const ACCOUNTS_KEY = 'zenith:accounts'
const CURRENT_KEY = 'zenith:current'

export function knownAccounts(): KnownAccount[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? '[]') as KnownAccount[]
    return Array.isArray(parsed) ? parsed.filter((a) => typeof a?.did === 'string') : []
  } catch {
    return []
  }
}

function saveAccounts(list: KnownAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list))
  } catch {
    /* Storage blocked: switching shows only the open account. */
  }
}

/** Remember an account (or update its handle and avatar), keeping what's known of it. */
export function rememberAccount(a: KnownAccount) {
  const had = knownAccounts().find((x) => x.did === a.did)
  const list = knownAccounts().filter((x) => x.did !== a.did)
  saveAccounts([{...had, ...a, pdsUrl: a.pdsUrl ?? had?.pdsUrl}, ...list])
}

/** Note an account's server, where it's in the switcher, keeping its place in the list. */
export function notePdsUrl(did: string, pdsUrl: string) {
  const list = knownAccounts()
  if (!list.some((a) => a.did === did && a.pdsUrl !== pdsUrl)) return
  saveAccounts(list.map((a) => (a.did === did ? {...a, pdsUrl} : a)))
}

/** The open account, as the switcher remembers it. */
export function currentAccountDid(): string | undefined {
  try {
    return localStorage.getItem(CURRENT_KEY) ?? undefined
  } catch {
    return undefined
  }
}

function setCurrent(did: string | undefined) {
  try {
    if (did) localStorage.setItem(CURRENT_KEY, did)
    else localStorage.removeItem(CURRENT_KEY)
  } catch {
    /* Storage blocked. */
  }
}

/**
 * Restores the open account's session, or finishes a sign-in when the page
 * loads from the OAuth redirect (that account becomes the open one).
 * Resolves to undefined when nobody is signed in.
 *
 * Never the library's own `init()`: that restores whichever account it last
 * restored, which can be a system account (theirs live in the same store),
 * and would open the app as them. The open account is always this app's
 * own choice. A sign-in popup (adding a system account) finishes here too:
 * it hands its result to the window that opened it and closes, and the
 * app doesn't start in it (`PopupDone`).
 */
export class PopupDone extends Error {}

/*
 * A page to come back to after signing in (a community link someone opened
 * signed out): kept for this tab only, used once, and only a path on this site.
 */
const AFTER_SIGN_IN_KEY = 'zenith:after-sign-in'

/**
 * Come back to `path` (a page of this site, like `/community/demo`) once the
 * sign-in (or sign-up) about to start finishes. In the deck the address bar
 * stays at `/`, so the page names itself.
 */
export function returnHereAfterSignIn(path: string) {
  try {
    sessionStorage.setItem(AFTER_SIGN_IN_KEY, path)
  } catch {
    /* Storage blocked: the sign-in opens Home, as usual. */
  }
}

function takeReturnPath(): string | undefined {
  try {
    const path = sessionStorage.getItem(AFTER_SIGN_IN_KEY)
    sessionStorage.removeItem(AFTER_SIGN_IN_KEY)
    return path && path.startsWith('/') && !path.startsWith('//') ? path : undefined
  } catch {
    return undefined
  }
}

export async function initSession(): Promise<OAuthSession | undefined> {
  setBootStage('setting up sign-in')
  const c = await getClient()
  const params = c.readCallbackParams()
  let session: OAuthSession | undefined
  if (params) {
    try {
      setBootStage('finishing sign-in')
      session = (await c.initCallback(params)).session
      /* Back to the page the sign-in started from, when it asked to be. */
      const back = takeReturnPath()
      if (back) history.replaceState(null, '', back)
    } catch (e) {
      if (e instanceof LoginContinuedInParentWindowError) throw new PopupDone()
      throw e
    }
  } else {
    let wanted: string | null = null
    try {
      wanted = localStorage.getItem(CURRENT_KEY)
    } catch {
      wanted = null
    }
    /* The open account, else the others in the switcher in turn. */
    const order = [...new Set([...(wanted ? [wanted] : []), ...knownAccounts().map((a) => a.did)])]
    for (const did of order) {
      try {
        setBootStage('restoring your sign-in')
        session = await c.restore(did)
        break
      } catch {
        /* The open account's session is gone: forget it (as before), and try the next. */
        if (did === wanted) saveAccounts(knownAccounts().filter((a) => a.did !== did))
      }
    }
  }
  started = true
  if (session) {
    setCurrent(session.sub)
    if (!knownAccounts().some((a) => a.did === session!.sub)) rememberAccount({did: session.sub})
  }
  return session
}

/** Open another signed-in account: the page reloads as that account. */
export function switchAccount(did: string) {
  setCurrent(did)
  location.replace('/')
}

/** Sends the browser to the account's sign-in page. Does not return. */
export async function signIn(handle: string): Promise<never> {
  const c = await getClient()
  /*
   * Umbrae's permissions only where the account's server supports them and
   * this client's document declares them; otherwise
   * the plain scope.
   */
  const scope = UMBRAE_BUILD ? await signInScope(handle).catch(() => BASE_SCOPE) : BASE_SCOPE
  return c.signInRedirect(handle, {scope})
}

/**
 * Turn on hidden posts (Umbrae) for the signed-in account
 * requestUmbraeConsent: a fresh sign-in that also asks for Umbrae's
 * permissions. Nothing is forced: the session keeps working until the user
 * agrees. By DID, so a handle that doesn't resolve can't read as "no
 * Umbrae". Throws when the account's server doesn't support it.
 */
export async function requestUmbraePermissions(did: string): Promise<never> {
  const c = await getClient()
  const scope = await signInScope(did)
  if (!hasUmbraeScopes(scope)) throw new Error('Umbrae isn’t available on your server yet.')
  return c.signInRedirect(did, {scope})
}

/**
 * Create an account on `server` (Bluesky's by default): its own sign-up page,
 * through OAuth's `prompt=create`, then back here signed in. Does not return.
 */
export async function signUp(server = 'https://bsky.social'): Promise<never> {
  const c = await getClient()
  return c.signInRedirect(server, {scope: BASE_SCOPE, prompt: 'create'})
}

/** Sign this account out; another signed-in account, if any, opens next. */
export async function signOut(session: OAuthSession) {
  const did = session.sub
  /* Where the page runs in a host with push: this phone stops getting the account's notifications. */
  const {getCurrentClients} = await import('#/horizon/routing/current-clients')
  const clients = getCurrentClients()
  if (clients?.did === did) await (await import('./lib/app-push')).stopAppPush(clients)
  await session.signOut()
  const rest = knownAccounts().filter((a) => a.did !== did)
  saveAccounts(rest)
  setCurrent(rest[0]?.did)
}

export type {OAuthSession}

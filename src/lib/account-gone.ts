/*
 * Why a profile can't be shown, in words, instead of "Couldn't load":
 *
 * - The AppView says it outright for an account taken down
 *   (AccountTakedown) or deactivated (AccountDeactivated).
 * - A takedown may be a suspension for a time: the relay's status says which.
 * - "Profile not found": the relay and the identity directory tell a deleted
 *   account from a handle that points nowhere.
 *
 * Undefined when it's none of these (the network, the AppView down): the
 * screen keeps its "Couldn't load" for that.
 */
export type GoneKind = 'takendown' | 'suspended' | 'deactivated' | 'deleted' | 'missing'
export type Gone = {kind: GoneKind; did?: string}

const RELAY = 'https://bsky.network'
const PUBLIC_API = 'https://public.api.bsky.app'

type Fetch = typeof fetch

/* Each lookup gives up after this, so the screen never waits long on a slow server for the reason. */
const ASK_MS = 4000
const within = () => ({signal: AbortSignal.timeout(ASK_MS)})

function errorOf(e: unknown): {error?: string; message?: string} {
  const x = e as {error?: unknown; message?: unknown} | undefined
  return {error: typeof x?.error === 'string' ? x.error : undefined, message: typeof x?.message === 'string' ? x.message : undefined}
}

async function json(f: Fetch, url: string): Promise<{status: number; body: Record<string, unknown>}> {
  const res = await f(url, within())
  let body: Record<string, unknown> = {}
  try {
    body = (await res.json()) as Record<string, unknown>
  } catch {
    /* No body. */
  }
  return {status: res.status, body}
}

/** The relay's word on the account: active, or why not; undefined when it doesn't know it or can't be asked. */
async function relayStatus(f: Fetch, did: string): Promise<string | undefined> {
  try {
    const {body} = await json(f, `${RELAY}/xrpc/com.atproto.sync.getRepoStatus?did=${encodeURIComponent(did)}`)
    if (body.active === true) return 'active'
    if (typeof body.status === 'string') return body.status
    if (body.error === 'RepoNotFound') return 'notfound'
  } catch {
    /* Unknown. */
  }
  return undefined
}

/** The identity directory has dropped this DID (a deleted account). */
async function tombstoned(f: Fetch, did: string): Promise<boolean> {
  if (!did.startsWith('did:plc:')) return false
  try {
    const res = await f(`https://plc.directory/${did}`, within())
    return res.status === 410
  } catch {
    return false
  }
}

async function didFor(f: Fetch, actor: string): Promise<string | undefined> {
  if (actor.startsWith('did:')) return actor
  try {
    const {body} = await json(f, `${PUBLIC_API}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`)
    return typeof body.did === 'string' ? body.did : undefined
  } catch {
    return undefined
  }
}

const fromStatus: Record<string, GoneKind> = {takendown: 'takendown', suspended: 'suspended', deactivated: 'deactivated', deleted: 'deleted'}

export async function whyGone(e: unknown, actor: string, f: Fetch = fetch): Promise<Gone | undefined> {
  const {error, message} = errorOf(e)
  const a = actor.replace(/^@/, '')
  if (error === 'AccountTakedown') {
    const did = await didFor(f, a)
    const status = did ? await relayStatus(f, did) : undefined
    return {kind: status === 'suspended' ? 'suspended' : 'takendown', did}
  }
  if (error === 'AccountDeactivated') return {kind: 'deactivated', did: a.startsWith('did:') ? a : await didFor(f, a)}
  if (!(error === 'InvalidRequest' || error === 'NotFound') || !/not found/i.test(message ?? '')) return undefined
  const did = await didFor(f, a)
  if (!did) return {kind: 'missing'}
  const status = await relayStatus(f, did)
  if (status && fromStatus[status]) return {kind: fromStatus[status]!, did}
  if (await tombstoned(f, did)) return {kind: 'deleted', did}
  return {kind: 'missing', did}
}

/** What to say, for the profile screen and its hover card. `handle`: the account's, when known. */
export function goneText(g: Gone, handle?: string): string {
  switch (g.kind) {
    case 'takendown':
      return 'This account has been taken down.'
    case 'suspended':
      return 'This account is suspended.'
    case 'deactivated':
      return 'This account is deactivated.'
    case 'deleted':
      return 'This account was deleted.'
    case 'missing':
      return handle && !g.did ? `No account has the handle @${handle}.` : 'This account couldn’t be found.'
  }
}

/*
 * The answer per account, kept five minutes and shared: a hover card asks
 * first (on hover, before the column opens), so the column has it at once,
 * and the profile screen starts asking the moment its read fails.
 */
const KEEP_MS = 5 * 60_000
const asked = new Map<string, {at: number; p: Promise<Gone | undefined>}>()

export function goneFor(e: unknown, actor: string): Promise<Gone | undefined> {
  const key = actor.replace(/^@/, '').toLowerCase()
  const hit = asked.get(key)
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.p
  const p = whyGone(e, key).catch(() => undefined)
  asked.set(key, {at: Date.now(), p})
  return p
}

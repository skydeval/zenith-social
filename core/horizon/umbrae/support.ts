/*
 * Whether an account's PDS supports Umbrae, checked before Horizon asks for
 * Umbrae's sign-in permissions (design §2.2). There is no standard signal yet:
 * `scopes_supported` lists only `atproto` and `transition:*`, because the
 * rest "can't be enumerated". So, as the Umbrae session recommends:
 *
 * 1. `describeServer` returning `spacesAlpha: true` (the reference PDS's
 *    alpha marker; expected to change at beta) means yes;
 * 2. otherwise an unauthenticated probe of `com.atproto.space.getSpace`:
 *    `401` with `AuthMissing` means the method exists; anything else
 *    (`501`, `MethodNotImplemented`, `404`, an error) means no.
 *
 * Asking only where it's supported matters: live Locus drops scopes it
 * doesn't know, and nobody has checked what bsky.social does with them.
 *
 * Answers are a host's capability, not user data, so they are kept for a
 * day in local storage, keyed by the PDS origin. A "no" is kept only for the
 * session, so a host that adds support is noticed at the next sign-in.
 */

import {type DidDocument, getPdsEndpoint} from '@atproto/common-web'

import {readLocal, writeLocal} from '#/horizon/session/local-store'
import {SPACE_METHODS, SPACES_SUPPORT_FLAG} from './protocol'

/*
 * v2 (2026-11-25): answers kept under the first key may be a wrong "yes"
 * from before the control probe (below), so they're left behind.
 */
const STORE_KEY = 'horizon:umbraeHosts2'
const DAY_MS = 24 * 60 * 60 * 1000
const TIMEOUT_MS = 8_000

/**
 * A well-formed group ref for the probe. It names no real group: the probe
 * only asks whether the method exists.
 */
const PROBE_SPACE =
  'at:space/did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/tools.umbrae.space/self'

/** A method no server has, for the control probe. */
const CONTROL_METHOD = 'tools.umbrae.probe.noSuchMethod'

type Stored = Record<string, number>

const negative = new Set<string>()

function readStored(): Stored {
  try {
    const raw = readLocal(STORE_KEY)
    const value: unknown = raw ? JSON.parse(raw) : {}
    return value && typeof value === 'object' ? (value as Stored) : {}
  } catch {
    return {}
  }
}

function remember(origin: string, now: number) {
  const stored = readStored()
  for (const [host, at] of Object.entries(stored)) {
    if (now - at > DAY_MS) delete stored[host]
  }
  stored[origin] = now
  writeLocal(STORE_KEY, JSON.stringify(stored))
}

/*
 * A request that fails outright (no answer at all: the first request to a
 * host sometimes does) is tried twice more before it counts as failed.
 */
async function getJson(
  fetchImpl: typeof fetch,
  url: string,
): Promise<{status: number; body: unknown}> {
  for (let tries = 1; ; tries++) {
    try {
      return await getJsonOnce(fetchImpl, url)
    } catch (e) {
      if (tries >= 3) throw e
      await new Promise(r => setTimeout(r, 250 * tries))
    }
  }
}

async function getJsonOnce(
  fetchImpl: typeof fetch,
  url: string,
): Promise<{status: number; body: unknown}> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetchImpl(url, {signal: controller.signal})
    let body: unknown
    try {
      body = await res.json()
    } catch {
      body = undefined
    }
    return {status: res.status, body}
  } finally {
    clearTimeout(timer)
  }
}

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object'
    ? (body as Record<string, unknown>)[key]
    : undefined
}

/**
 * Whether the server's health answer reports its spaces: a server that asks
 * for sign-in on every method (so the probe below can't tell) may still say
 * so there, with its spaces migration's progress.
 */
async function reportsSpaces(fetchImpl: typeof fetch, origin: string): Promise<boolean> {
  try {
    const health = await getJson(fetchImpl, `${origin}/xrpc/_health`)
    const migration = field(health.body, 'spacesMigration')
    return health.status === 200 && !!migration && typeof migration === 'object'
  } catch {
    return false
  }
}

/**
 * Whether the PDS at `pdsUrl` supports Umbrae. Never throws: a failure is a
 * no.
 */
export async function pdsSupportsUmbrae(
  pdsUrl: string,
  {
    fetchImpl = fetch,
    now = Date.now(),
  }: {fetchImpl?: typeof fetch; now?: number} = {},
): Promise<boolean> {
  let origin: string
  try {
    origin = new URL(pdsUrl).origin
  } catch {
    return false
  }
  if (negative.has(origin)) return false
  const at = readStored()[origin]
  if (at !== undefined && now - at <= DAY_MS) return true

  let supported = false
  try {
    const described = await getJson(
      fetchImpl,
      `${origin}/xrpc/com.atproto.server.describeServer`,
    )
    if (
      described.status === 200 &&
      field(described.body, SPACES_SUPPORT_FLAG) === true
    ) {
      supported = true
    } else if (await reportsSpaces(fetchImpl, origin)) {
      supported = true
    } else {
      const probe = await getJson(
        fetchImpl,
        `${origin}/xrpc/${SPACE_METHODS.getSpace}?space=${encodeURIComponent(PROBE_SPACE)}`,
      )
      const asksAuth = (answer: {status: number; body: unknown}) =>
        answer.status === 401 && field(answer.body, 'error') === 'AuthMissing'
      /*
       * A control: some servers (Bluesky's own, before spaces) ask for
       * sign-in on every method, made up or not. If a method that can't
       * exist gets the same answer, the probe says nothing, and asking such
       * a server for Umbrae's permissions makes its sign-in refuse.
       */
      if (asksAuth(probe)) {
        const control = await getJson(
          fetchImpl,
          `${origin}/xrpc/${CONTROL_METHOD}`,
        )
        supported = !asksAuth(control)
      }
    }
  } catch {
    /* No answer at all: not a no from the server, so it isn't remembered and the next sign-in asks again. */
    return false
  }
  if (supported) remember(origin, now)
  else negative.add(origin)
  return supported
}

/**
 * Whether an account's DID document publishes its spaces key
 * (`#atproto_kem`): the key others use to read its groups. A server can
 * support spaces before it has published an account's key; until it has,
 * that account can't use Umbrae.
 */
export function docHasSpacesKey(doc: unknown): boolean {
  const methods = field(doc, 'verificationMethod')
  return (
    Array.isArray(methods) &&
    methods.some(m => {
      const id = field(m, 'id')
      return typeof id === 'string' && id.endsWith('#atproto_kem')
    })
  )
}

/** Where a DID's document is read, for the DIDs Umbrae's accounts use. */
function didDocUrl(did: string): string | undefined {
  if (did.startsWith('did:plc:')) return `https://plc.directory/${did}`
  if (did.startsWith('did:web:')) {
    const host = decodeURIComponent(did.slice('did:web:'.length))
    return host.includes(':') && !/^[^:]+:\d+$/.test(host)
      ? undefined
      : `https://${host}/.well-known/did.json`
  }
  return undefined
}

const keyed = new Set<string>()

/**
 * Whether the account `did` has its spaces key published, read from its DID
 * document. Never throws: a failure is a no. A yes is kept for the session.
 */
export async function accountHasSpacesKey(
  did: string,
  {fetchImpl = fetch}: {fetchImpl?: typeof fetch} = {},
): Promise<boolean> {
  if (keyed.has(did)) return true
  const url = didDocUrl(did)
  if (!url) return false
  try {
    const answer = await getJson(fetchImpl, url)
    const yes = answer.status === 200 && docHasSpacesKey(answer.body)
    if (yes) keyed.add(did)
    return yes
  } catch {
    return false
  }
}

/**
 * The PDS an identifier signs in at, before sign-in: a server address as
 * typed, or a handle's or DID's `#atproto_pds`. Undefined when it can't be
 * found, which reads as "no Umbrae".
 */
export async function signInPdsUrl(
  identifier: string,
  resolveDidDoc: (identifier: string) => Promise<DidDocument>,
): Promise<string | undefined> {
  const value = identifier.trim()
  if (!value) return undefined
  if (/^https?:\/\//i.test(value)) return value
  try {
    return getPdsEndpoint(await resolveDidDoc(value))
  } catch {
    return undefined
  }
}

/** For tests. */
export function resetUmbraeSupportForTests() {
  negative.clear()
  writeLocal(STORE_KEY, undefined)
}

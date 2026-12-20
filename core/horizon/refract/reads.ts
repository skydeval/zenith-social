/*
 * Accounts Bluesky's AppView withholds that prism still serves
 * (`app.nearhorizon.refract.*`), put back into the ordinary reads, so every
 * screen that shows an account or a post gets them without knowing.
 *
 * `withRefractReads` wraps the AppView agent:
 *
 * - **An account known to be one** (seen with prism's marker, `marker.ts`) is
 *   read from prism first; Bluesky is asked only if prism doesn't have it.
 * - **Any other** is read from Bluesky as ever, and prism is asked about what
 *   Bluesky refused or left out. For posts, that is only where the author's
 *   server is one prism lists, as nearly every missing post is just deleted.
 * - Search asks both at once, and waits only briefly for prism.
 *
 * Every failure here leaves Bluesky's own answer standing. A deactivated
 * account is its owner's choice and is never asked about. Nothing is logged.
 */

import {type Agent} from '@atproto/lex'

import {authorPdsUrl} from '#/horizon/private/adapt/pds'
import {
  dropNotedRestored,
  isNotedRestored,
  noteRestored,
  readRestored,
} from '#/horizon/refract/marker'
import {resetOwn, withOwn} from '#/horizon/refract/own'
import {tagReplies, validActor, validItems, validPost, validProfile} from '#/horizon/refract/valid'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {servesFeature} from '#/horizon/routing/features'
import {PRISM_SERVICE} from '#/horizon/routing/prism'
import {REFRACT} from '#/horizon/switches'
import {readLocal, writeLocal} from '#/horizon/session/local-store'
import {pdsQuery, type QueryParams, UmbraePdsError} from '#/horizon/umbrae/pds'
import {PUBLIC_BSKY_SERVICE} from '#/lib/constants'

export type Obj = Record<string, unknown>
export const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
export const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : [])

/** Mutable for tests. */
export const REFRACT_READ = {
  timeoutMs: 8_000,
  /** How long asks gather into one call. */
  gatherMs: 10,
  /** Between asks while prism is still checking an account. */
  againMs: 1_200,
  tries: 3,
  /** The most search waits for prism once Bluesky has answered. */
  searchWaitMs: 800,
  keepMs: 60_000,
  keepNoneMs: 10 * 60_000,
  pauseMs: 30_000,
  communitiesMs: 60 * 60_000,
}
const MAX = 25
const CURSOR = 'refract:'

/* Everything kept belongs to one signed-in account (blocks and mutes shape prism's answers). */
let owner: string | undefined
const answers = new Map<string, {at: number; view: Obj | undefined}>()
const handles = new Map<string, string>()
let pausedUntil = 0
let communities: {at: number; patterns: Promise<string[] | undefined>} | undefined

/** Forget everything (an account switch, tests). */
export function resetRefractReads() {
  owner = undefined
  answers.clear()
  handles.clear()
  /* Anyone still waiting gets no answer, rather than another account's. */
  for (const a of queue.values()) a.settle({})
  queue = new Map()
  pausedUntil = 0
  communities = undefined
  resetOwn()
}

/* The accounts met are kept on the device, so prism is asked first from the start the next time too. */
const metKey = (did: string) => `horizon:refract-met:${did}`
const MET_MAX = 300
let met = new Map<string, string>()

function loadMet(did: string) {
  met = new Map()
  try {
    const kept: unknown = JSON.parse(readLocal(metKey(did)) ?? '[]')
    if (Array.isArray(kept)) for (const e of kept) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') met.set(e[0], e[1])
  } catch {
    /* None kept. */
  }
  for (const [d, handle] of met) {
    noteRestored(d)
    handles.set(handle, d)
  }
}

function saveMet(d: string, handle: string | undefined) {
  if (!owner || met.get(d) === handle) return
  met.delete(d)
  if (handle !== undefined) met.set(d, handle)
  writeLocal(metKey(owner), JSON.stringify([...met].slice(-MET_MAX)))
}

/** The accounts met, the latest first. */
export function metAccounts(): string[] {
  return mine() ? [...met.keys()].reverse() : []
}

function mine(): string | undefined {
  const did = getCurrentClients()?.did
  if (did !== owner) {
    resetRefractReads()
    owner = did
    if (did) loadMet(did)
  }
  return did || undefined
}

/** Whether prism serves these reads to the signed-in account now. */
export function refractServed(feature: 'refract' | 'refract.search' | 'refract.engagement' | 'refract.searchPosts' = 'refract') {
  const did = mine()
  return REFRACT && !!did && Date.now() >= pausedUntil && servesFeature(feature, did)
}

/* Remember the accounts a prism answer marks, and their handles. */
function note(value: unknown, depth = 0) {
  if (depth > 40) return
  if (Array.isArray(value)) return value.forEach(v => note(v, depth + 1))
  if (!isObj(value)) return
  if (typeof value.did === 'string' && typeof value.handle === 'string' && readRestored(value)) {
    noteRestored(value.did)
    handles.set(value.handle.toLowerCase(), value.did)
    saveMet(value.did, value.handle.toLowerCase())
  }
  for (const [k, v] of Object.entries(value)) if (k !== 'record' && k !== 'value') note(v, depth + 1)
}

/** One `refract.*` read, through the account's own server. Rejects when it can't be answered in time. */
export async function refractRead<T>(method: string, params: QueryParams): Promise<T> {
  const c = getCurrentClients()
  if (!c || !refractServed()) throw new Error('Not served')
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const body = await Promise.race([
      pdsQuery<T>(c.pdsClient, `app.nearhorizon.refract.${method}`, params, {proxy: PRISM_SERVICE}),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => no(new Error('Timed out')), REFRACT_READ.timeoutMs)
      }),
    ])
    if (getCurrentClients()?.did !== c.did) throw new Error('Account changed')
    tagReplies(body)
    note(body)
    await withOwn(c, body, isObj(body) && body.servedAs === 'visitor')
    return body
  } catch (e) {
    /* Off, busy or down: left alone for a while, so reads never queue up behind it. */
    const s = e instanceof UmbraePdsError ? e : undefined
    if (s && (s.error === 'NotEnabled' || s.status === 429 || s.status >= 500)) {
      pausedUntil = s.error === 'NotEnabled' ? Date.now() + REFRACT_READ.keepNoneMs : Math.max(s.resetAt ?? 0, Date.now() + REFRACT_READ.pauseMs)
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/* ---- Accounts and posts by name, gathered into `fill` calls ---- */

/** `again`: prism has no final answer yet (it's still checking, or couldn't read it this time). */
type Got = {view?: Obj; again?: boolean}
type Ask = {promise: Promise<Got>; settle: (g: Got) => void}
let queue = new Map<string, Ask>()

export const isDid = (id: string) => id.startsWith('did:')
export const authorOf = (uri: string) => /^at:\/\/(did:[^/]+)\//.exec(uri)?.[1]

async function send(asks: Map<string, Ask>) {
  const ids = [...asks.keys()]
  const dids = ids.filter(isDid)
  const uris = ids.filter(id => !isDid(id))
  const calls: Promise<void>[] = []
  for (let i = 0; i < Math.max(dids.length, uris.length); i += MAX) {
    const some = {dids: dids.slice(i, i + MAX), uris: uris.slice(i, i + MAX)}
    const named = [...some.dids, ...some.uris]
    calls.push(
      refractRead<Obj>('fill', some).then(
        body => {
          const views = new Map<string, Obj>()
          for (const p of list(body.profiles)) if (typeof p.did === 'string' && validProfile(p)) views.set(p.did, p)
          for (const p of list(body.posts)) if (typeof p.uri === 'string' && validPost(p)) views.set(p.uri, p)
          const open = new Set<unknown>([...(Array.isArray(body.pending) ? body.pending : []), ...list(body.withheld).map(w => w.id)])
          for (const id of named) {
            const view = views.get(id)
            const again = !view && (open.has(id) || open.has(authorOf(id)))
            if (!again) answers.set(id, {at: Date.now(), view})
            /* Asked about and no longer served: Bluesky first again. */
            if (!view && !again && isDid(id)) {
              dropNotedRestored(id)
              saveMet(id, undefined)
            }
            asks.get(id)!.settle({view, again})
          }
        },
        () => named.forEach(id => asks.get(id)!.settle({})),
      ),
    )
  }
  await Promise.all(calls)
}

function ask(id: string): Promise<Got> {
  if (!refractServed()) return Promise.resolve({})
  const hit = answers.get(id)
  if (hit && Date.now() - hit.at < (hit.view ? REFRACT_READ.keepMs : REFRACT_READ.keepNoneMs)) return Promise.resolve({view: hit.view})
  let entry = queue.get(id)
  if (!entry) {
    if (!queue.size) {
      setTimeout(() => {
        const asks = queue
        queue = new Map()
        void send(asks)
      }, REFRACT_READ.gatherMs)
    }
    let settle!: (g: Got) => void
    entry = {promise: new Promise<Got>(r => (settle = r)), settle}
    queue.set(id, entry)
  }
  return entry.promise
}

/** prism's view of a withheld account, waiting a little while it checks one it hasn't met. */
export async function account(did: string): Promise<Obj | undefined> {
  for (let i = 1; ; i++) {
    const got = await ask(did)
    if (!got.again || i >= REFRACT_READ.tries) return got.view
    await new Promise(r => setTimeout(r, REFRACT_READ.againMs))
  }
}

/* ---- Which authors a missing post is asked about ---- */

function patterns(): Promise<string[] | undefined> {
  if (!communities || Date.now() - communities.at > REFRACT_READ.communitiesMs) {
    const entry = {
      at: Date.now(),
      patterns: refractRead<Obj>('getCommunities', {}).then(
        body => list(body.communities).flatMap(c => (Array.isArray(c.pdsPatterns) ? c.pdsPatterns.filter((p): p is string => typeof p === 'string') : [])),
        () => {
          if (communities === entry) communities = undefined
          return undefined
        },
      ),
    }
    communities = entry
  }
  return communities.patterns
}

/** prism's own match: `*.x` is any host under `x` (not `x` itself), anything else the host exactly. */
export function hostMatches(host: string, all: readonly string[]): boolean {
  const h = host.toLowerCase()
  return all.some(raw => {
    const p = raw.toLowerCase()
    return p.startsWith('*.') ? h.endsWith(p.slice(1)) && h.length >= p.length : h === p
  })
}

export async function couldBeServed(did: string): Promise<boolean> {
  if (isNotedRestored(did)) return true
  const [all, pds] = await Promise.all([patterns(), authorPdsUrl(did)])
  if (!all || !pds) return false
  try {
    return hostMatches(new URL(pds).hostname, all)
  } catch {
    return false
  }
}

/** A public post Bluesky doesn't have, from prism, when it's by an account prism serves. */
export async function refractPost(uri: string): Promise<Obj | undefined> {
  const did = authorOf(uri)
  if (!did || !/\/app\.bsky\.feed\.post\/[^/]+$/.test(uri) || !refractServed()) return undefined
  return (await couldBeServed(did)) ? (await ask(uri)).view : undefined
}

/* ---- The reads ---- */

const READ = /^\/xrpc\/(app\.bsky\.(?:actor|feed)\.[A-Za-z]+)(?:\?([^#]*))?$/

export const json = (body: unknown) => new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}})

export async function bodyOf(res: Response): Promise<Obj | undefined> {
  try {
    const b: unknown = await res.clone().json()
    return isObj(b) ? b : undefined
  } catch {
    return undefined
  }
}

/** Bluesky refused the account itself (taken down, or not there), rather than failing. */
export async function refusedAccount(res: Response): Promise<boolean> {
  if (res.status < 400 || res.status >= 500 || res.status === 401 || res.status === 429) return false
  const b = await bodyOf(res)
  if (b?.error === 'AccountDeactivated') return false
  return b?.error === 'AccountTakedown' || b?.error === 'NotFound' || /not found|suspended/i.test(String(b?.message ?? ''))
}

export async function didOf(actor: string): Promise<string | undefined> {
  if (isDid(actor)) return actor
  const name = actor.replace(/^@/, '').toLowerCase()
  const known = handles.get(name)
  if (known) return known
  try {
    const res = await fetch(`${PUBLIC_BSKY_SERVICE}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(name)}`)
    const did = ((await res.json()) as {did?: unknown}).did
    return typeof did === 'string' ? did : undefined
  } catch {
    return undefined
  }
}

/* A DID or handle already known to be served by prism, without asking anyone. */
export function knownAs(actor: string): string | undefined {
  const did = isDid(actor) ? actor : handles.get(actor.replace(/^@/, '').toLowerCase())
  return did && isNotedRestored(did) ? did : undefined
}

async function profile(q: URLSearchParams, stock: () => Promise<Response>): Promise<Response> {
  const actor = q.get('actor') ?? ''
  const known = knownAs(actor)
  if (known) {
    const view = await account(known)
    if (view) return json(view)
  }
  const res = await stock()
  if (res.ok || !(await refusedAccount(res))) return res
  const did = known ?? (await didOf(actor))
  const view = did ? await account(did) : undefined
  return view ? json(view) : res
}

/* Bluesky's answer with what it left out filled in, in the order asked for. */
async function fillIn(res: Response, key: 'profiles' | 'posts', asked: string[], idOf: (v: Obj) => string[], find: (id: string) => Promise<Obj | undefined>): Promise<Response> {
  if (!res.ok) return res
  const body = await bodyOf(res)
  if (!body || !Array.isArray(body[key])) return res
  const have = new Map<string, Obj>()
  for (const v of list(body[key])) for (const id of idOf(v)) have.set(id, v)
  const missing = asked.filter(id => !have.has(id))
  if (!missing.length) return res
  const found = await Promise.all(missing.map(id => find(id).catch(() => undefined)))
  if (!found.some(Boolean)) return res
  missing.forEach((id, i) => found[i] && have.set(id, found[i]))
  return json({...body, [key]: [...new Set(asked.flatMap(id => have.get(id) ?? []))]})
}

async function authorFeed(q: URLSearchParams, stock: () => Promise<Response>): Promise<Response> {
  const actor = q.get('actor') ?? ''
  const cursor = q.get('cursor') ?? undefined
  const page = async (did: string, at?: string) => {
    const filter = q.get('filter')
    const body = await refractRead<Obj>('getAuthorFeed', {
      actor: did,
      limit: q.get('limit') ?? '30',
      /* prism has no posts-and-replies-without-reposts: the caller drops the reposts. */
      ...(filter ? {filter: filter === 'posts_and_replies_only' ? 'posts_with_replies' : filter} : {}),
      ...(q.get('includePins') === 'true' ? {includePins: 'true'} : {}),
      ...(at ? {cursor: at} : {}),
    })
    return json({feed: validItems(list(body.feed)), ...(typeof body.cursor === 'string' ? {cursor: CURSOR + body.cursor} : {})})
  }
  /* Later pages stay with whichever side the first came from. */
  if (cursor?.startsWith(CURSOR)) return page(knownAs(actor) ?? actor, cursor.slice(CURSOR.length))
  const known = cursor ? undefined : knownAs(actor)
  if (known) {
    const first = await page(known).catch(() => undefined)
    if (first) return first
  }
  const res = await stock()
  if (res.ok || cursor || !(await refusedAccount(res))) return res
  const did = known ?? (await didOf(actor))
  if (!did || !(await account(did))) return res
  return page(did).catch(() => res)
}

async function search(method: 'searchActors' | 'searchActorsTypeahead', q: URLSearchParams, stock: () => Promise<Response>): Promise<Response> {
  const term = (q.get('q') ?? q.get('term') ?? '').trim().replace(/^@/, '')
  if (!term || term.length > 100 || q.get('cursor') || !refractServed('refract.search')) return stock()
  const also = refractRead<Obj>(method, {q: term, limit: q.get('limit') ?? '10'}).then(
    b => list(b.actors).filter(validActor),
    () => [],
  )
  const res = await stock()
  if (!res.ok) return res
  const extra = await Promise.race([also, new Promise<Obj[]>(r => setTimeout(() => r([]), REFRACT_READ.searchWaitMs))])
  const body = extra.length ? await bodyOf(res) : undefined
  if (!body) return res
  const own = list(body.actors)
  const seen = new Set(own.map(a => a.did))
  const fresh = extra.filter(a => !seen.has(a.did))
  if (!fresh.length) return res
  /* The very handle typed goes first; the rest follow Bluesky's. */
  const exact = (a: Obj) => String(a.handle).toLowerCase() === term.toLowerCase()
  return json({...body, actors: [...fresh.filter(exact), ...own, ...fresh.filter(a => !exact(a))]})
}

const wrapped = new WeakMap<object, Agent>()

/** The same agent, with the accounts prism still serves put back into its AppView reads. */
export function withRefractReads(agent: Agent): Agent {
  const known = wrapped.get(agent)
  if (known) return known
  const proxy = new Proxy(agent, {
    get(target, prop) {
      if (prop === 'fetchHandler') {
        return async (path: `/${string}`, init: RequestInit) => {
          const stock = () => target.fetchHandler(path, init)
          const m = (init?.method ?? 'GET').toUpperCase() === 'GET' ? READ.exec(path) : null
          if (!m || getCurrentClients()?.did !== target.did || !refractServed()) return stock()
          const q = new URLSearchParams(m[2] ?? '')
          switch (m[1]) {
            case 'app.bsky.actor.getProfile':
              return profile(q, stock)
            case 'app.bsky.feed.getAuthorFeed':
              return authorFeed(q, stock)
            case 'app.bsky.actor.getProfiles': {
              const asked = q.getAll('actors')
              /* The ones known to be prism's are asked for at the same time. */
              for (const a of asked) if (knownAs(a)) void ask(knownAs(a)!)
              return fillIn(await stock(), 'profiles', asked, v => [String(v.did), String(v.handle)], async a => {
                const did = isDid(a) ? a : handles.get(a.toLowerCase())
                return did && (await couldBeServed(did)) ? (await ask(did)).view : undefined
              })
            }
            case 'app.bsky.feed.getPosts': {
              const asked = q.getAll('uris')
              for (const u of asked) if (isNotedRestored(authorOf(u))) void ask(u)
              return fillIn(await stock(), 'posts', asked, v => [String(v.uri)], refractPost)
            }
            case 'app.bsky.actor.searchActors':
              return search('searchActors', q, stock)
            case 'app.bsky.actor.searchActorsTypeahead':
              return search('searchActorsTypeahead', q, stock)
            default:
              return stock()
          }
        }
      }
      const value: unknown = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  wrapped.set(agent, proxy)
  wrapped.set(proxy, proxy)
  return proxy
}

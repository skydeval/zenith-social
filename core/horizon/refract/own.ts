/*
 * The reader's own likes, reposts, follows and blocks of accounts prism
 * serves. prism knows them for a member; for anyone else it doesn't say, so
 * they are read from the reader's own records on their own server and set on
 * the views. Mutes come from the copy this device keeps. Nothing read here
 * is sent anywhere.
 */

import {getMuteCache} from '#/horizon/mutes/cache'
import {readRestored} from '#/horizon/refract/marker'
import {type CurrentClients} from '#/horizon/routing/current-clients'
import {pdsQuery} from '#/horizon/umbrae/pds'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Mutable for tests. */
export const OWN = {waitMs: 1_500, againMs: 10_000}

type Kind = 'like' | 'repost' | 'follow' | 'block'
const KINDS: Record<Kind, {collection: string; pages: number}> = {
  like: {collection: 'app.bsky.feed.like', pages: 5},
  repost: {collection: 'app.bsky.feed.repost', pages: 5},
  follow: {collection: 'app.bsky.graph.follow', pages: 50},
  block: {collection: 'app.bsky.graph.block', pages: 20},
}
type Kept = {at: number; by: Map<string, string>; busy?: Promise<void>}

let owner: string | undefined
let kept: Partial<Record<Kind, Kept>> = {}

export function resetOwn() {
  owner = undefined
  kept = {}
}

const rkeyOf = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1)

/** Every record once; later only the newest page, which is where anything new or undone shows. */
async function read(c: CurrentClients, kind: Kind, k: Kept) {
  const {collection, pages} = KINDS[kind]
  const whole = !k.at
  let cursor: string | undefined
  for (let i = 0; i < (whole ? pages : 1); i++) {
    const page: {records?: {uri: string; value?: Obj}[]; cursor?: string} = await pdsQuery(c.pdsClient, 'com.atproto.repo.listRecords', {
      repo: c.did,
      collection,
      limit: '100',
      ...(cursor ? {cursor} : {}),
    })
    const records = page.records ?? []
    if (!whole) {
      const oldest = page.cursor && records.length ? rkeyOf(records.at(-1)!.uri) : ''
      for (const [subject, uri] of k.by) if (rkeyOf(uri) >= oldest) k.by.delete(subject)
    }
    for (const r of records) {
      const s = r.value?.subject
      const subject = typeof s === 'string' ? s : isObj(s) ? s.uri : undefined
      if (typeof subject === 'string' && !k.by.has(subject)) k.by.set(subject, r.uri)
    }
    cursor = page.cursor
    if (!cursor || !records.length) break
  }
  k.at = Date.now()
}

function ready(c: CurrentClients, kind: Kind): Promise<void> | undefined {
  if (owner !== c.did) {
    resetOwn()
    owner = c.did
  }
  const k = (kept[kind] ??= {at: 0, by: new Map()})
  if (k.at && Date.now() - k.at < OWN.againMs) return undefined
  k.busy ??= read(c, kind, k)
    .catch(() => {})
    .finally(() => (k.busy = undefined))
  return k.busy
}

/** Set what's the reader's own on the marked views in `body`, in place. `visitor`: prism didn't. */
export async function withOwn(c: CurrentClients, body: unknown, visitor: boolean) {
  const posts: Obj[] = []
  const people: Obj[] = []
  const walk = (v: unknown, depth: number) => {
    if (depth > 40) return
    if (Array.isArray(v)) return v.forEach(x => walk(x, depth + 1))
    if (!isObj(v)) return
    if (readRestored(v)) {
      if (typeof v.did === 'string') people.push(v)
      else if (isObj(v.author) && isObj(v.record)) posts.push(v)
    }
    for (const [key, x] of Object.entries(v)) if (key !== 'record' && key !== 'value') walk(x, depth + 1)
  }
  walk(body, 0)
  const set = (v: Obj, key: string, value: unknown) => {
    const viewer = isObj(v.viewer) ? v.viewer : {}
    viewer[key] ??= value
    v.viewer = viewer
  }
  const mutes = people.length ? getMuteCache(c.did) : undefined
  for (const p of people) {
    const m = mutes?.stateOf(p.did as string)
    if (m?.muted) {
      set(p, 'muted', undefined)
      ;(p.viewer as Obj).muted = true
      if (m.mutedByList) set(p, 'mutedByList', m.mutedByList)
    }
  }
  if (!visitor) return
  const kinds: Kind[] = [...(posts.length ? (['like', 'repost'] as const) : []), ...(people.length ? (['follow', 'block'] as const) : [])]
  if (!kinds.length) return
  await Promise.race([Promise.all(kinds.map(k => ready(c, k))), new Promise(r => setTimeout(r, OWN.waitMs))])
  if (owner !== c.did) return
  const mine = (kind: Kind, id: unknown) => kept[kind]?.by.get(id as string)
  for (const p of posts) for (const kind of ['like', 'repost'] as const) if (mine(kind, p.uri)) set(p, kind, mine(kind, p.uri))
  for (const p of people) {
    if (mine('follow', p.did)) set(p, 'following', mine('follow', p.did))
    if (mine('block', p.did)) set(p, 'blocking', mine('block', p.did))
  }
}

import {createRoot, createSignal} from 'solid-js'

import {getCurrentClients} from '#/horizon/routing/current-clients'

import {app} from '../lexicons'

/*
 * The block list an account blocks you through: a list they subscribe to
 * that has you on it. Prism names it in its relationship answer
 * (`blockedByList`, only when the block applies: a list they subscribe to
 * isn't applied while they follow you). Read once per account for five
 * minutes, with the list's name, so a blocked placeholder or profile can say
 * which list it is. Undefined while unknown or when they don't block you
 * through a list; then the plain wording stays.
 */

export type BlockingList = {uri: string; name?: string}

const state = createRoot(() => {
  const [known, setKnown] = createSignal<ReadonlyMap<string, BlockingList[] | null>>(new Map())
  return {known, setKnown}
})
const asked = new Map<string, number>()
const TTL = 5 * 60_000

/** `at://<owner>/app.bsky.graph.list/<rkey>` as the list's page in Zenith Social. */
export function listHref(uri: string): string | undefined {
  const m = /^at:\/\/([^/]+)\/app\.bsky\.graph\.list\/([^/]+)$/.exec(uri)
  return m ? `/profile/${m[1]}/lists/${m[2]}` : undefined
}

/** The account in a post's or profile's address. */
export const didOfUri = (uri: string | undefined) => /^at:\/\/(did:[^/]+)/.exec(uri ?? '')?.[1]

async function read(viewer: string, did: string): Promise<BlockingList[] | null> {
  const c = getCurrentClients()
  if (!c || c.did !== viewer) return null
  /* `blockedByLists`, every list, where the answer has it; else the one `blockedByList` Bluesky's answer names. */
  type Rel = {relationships?: {blockedByList?: string; blockedByLists?: string[]}[]}
  const ask = (client: typeof c.prismClient) =>
    (client.call(app.bsky.graph.getRelationships, {actor: viewer, others: [did]} as never) as Promise<Rel>).then(
      (r) => {
        const rel = r.relationships?.[0]
        const all = rel?.blockedByLists?.length ? rel.blockedByLists : rel?.blockedByList ? [rel.blockedByList] : []
        const uris = [...new Set(all.filter((u) => typeof u === 'string' && u.startsWith('at://')))]
        return uris.length ? uris : undefined
      },
      () => undefined,
    )
  /* Prism first; Bluesky's own answer when prism doesn't name one (it applies the follow exception too). */
  const uris = (await ask(c.prismClient)) ?? (await ask(c.appviewClient as typeof c.prismClient))
  if (!uris) return null
  return Promise.all(
    uris.map(async (uri) => {
      const l = (await (c.appviewClient.call(app.bsky.graph.getList, {list: uri, limit: 1} as never) as Promise<unknown>).catch(() => undefined)) as
        | {list?: {name?: string}}
        | undefined
      return {uri, ...(l?.list?.name ? {name: l.list.name} : {})}
    }),
  )
}

/** The lists `did` blocks you through, reactively: undefined until known, or when there are none. */
export function blockingListsOf(did: string | undefined): BlockingList[] | undefined {
  const c = getCurrentClients()
  if (!did || !c?.did || did === c.did) return undefined
  const key = `${c.did} ${did}`
  const hit = state.known().get(key)
  const at = asked.get(key)
  if (at === undefined || Date.now() - at > TTL) {
    asked.set(key, Date.now())
    void read(c.did, did).then(
      (lists) => state.setKnown((m) => new Map(m).set(key, lists)),
      () => state.setKnown((m) => new Map(m).set(key, null)),
    )
  }
  return hit ?? undefined
}

/** The line over the lists: what a blocked post or profile says when the block is through lists. */
export function blockingListsHeading(count: number, what: 'post' | 'profile'): string {
  const lists = count === 1 ? 'a list' : 'lists'
  return what === 'post' ? `Post from someone who blocks you through ${lists}:` : `This account blocks you through ${lists}:`
}

/** A list's line: its name, or that it couldn't be read. */
export const blockingListName = (list: BlockingList) => list.name ?? 'A block list'

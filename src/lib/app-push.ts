import {HORIZON_PUSH_DID, HORIZON_PUSH_SERVICE} from '#/horizon/push/config'
import {getCurrentClients, subscribeCurrentClients, type CurrentClients} from '#/horizon/routing/current-clients'

import {app} from '../lexicons'
import {openRoute} from '../state/deck'

/*
 * Notifications where the host's web view offers push (window.Capacitor's
 * ZenithPush). For each signed-in account the phone is registered with the
 * push service through the account's PDS, and the host is told what the
 * account wants pushed: its mutes and blocks, who it follows, and its own
 * push settings, so a notification shows only as the account would see it
 * here. Mutes and blocks include the members of the mute and block lists the
 * account subscribes to. Kept fresh while the page is open, and sent again
 * straight after a mute, block or list change made here. A tapped
 * notification opens what it's about. Anywhere else, nothing happens.
 */
type Plugin = {
  permission(): Promise<{granted: boolean}>
  requestPermission(): Promise<{granted: boolean}>
  token(): Promise<{token: string; appId?: string}>
  setFilters(o: Filters): Promise<void>
  forget(o: {did: string}): Promise<void>
  takeOpened(): Promise<{path?: string}>
  addListener(event: 'opened' | 'token', fn: (o: {path?: string; token?: string}) => void): Promise<unknown>
}

type Filters = {
  did: string
  handle: string
  muted: string[]
  blocked: string[]
  follows: string[]
  prefs: Record<string, {push?: boolean; include?: string}>
}

const plugin = () => (window as {Capacitor?: {Plugins?: {ZenithPush?: Plugin}}}).Capacitor?.Plugins?.ZenithPush

/* How often the filters are read again while the page is open. */
const REFRESH_MS = 15 * 60_000
/* Pages of mutes, blocks and follows read at most. */
const MAX_PAGES = 20

type Page<K extends string, T> = {cursor?: string} & Record<K, T[]>

async function all<K extends string, T>(read: (cursor?: string) => Promise<Page<K, T>>, key: K): Promise<T[]> {
  const out: T[] = []
  let cursor: string | undefined
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await read(cursor)
    out.push(...(page[key] ?? []))
    cursor = page.cursor
    if (!cursor) break
  }
  return out
}

type Person = {did: string; viewer?: {mutedOnlyReposts?: boolean; mutedOnlyQuoteposts?: boolean}}

async function filtersFor(c: CurrentClients): Promise<Filters> {
  const call = <T>(method: unknown, params: Record<string, unknown>) => c.appviewClient.call(method as never, params as never) as Promise<T>
  const prefs = ((await call<{preferences?: Filters['prefs']}>(app.bsky.notification.getPreferences, {}).catch(() => ({}))) as {preferences?: Filters['prefs']}).preferences ?? {}
  const onlyFollows = Object.values(prefs).some((p) => p?.include === 'follows')
  /* Every member of a mute or block list the account subscribes to. */
  const members = async (lists: Array<{uri: string}>) =>
    (
      await Promise.all(
        lists.map((l) => all((cursor) => call<Page<'items', {subject: {did: string}}>>(app.bsky.graph.getList, {list: l.uri, limit: 100, cursor}), 'items')),
      )
    ).flatMap((items) => items.map((i) => i.subject.did))
  const [mutes, muteLists, blocks, blockLists, follows] = await Promise.all([
    all((cursor) => call<Page<'mutes', Person>>(app.bsky.graph.getMutes, {limit: 100, cursor}), 'mutes'),
    all((cursor) => call<Page<'lists', {uri: string}>>(app.bsky.graph.getListMutes, {limit: 100, cursor}), 'lists').then(members),
    all((cursor) => call<Page<'blocks', Person>>(app.bsky.graph.getBlocks, {limit: 100, cursor}), 'blocks'),
    all((cursor) => call<Page<'lists', {uri: string}>>(app.bsky.graph.getListBlocks, {limit: 100, cursor}), 'lists').then(members),
    onlyFollows ? all((cursor) => call<Page<'follows', Person>>(app.bsky.graph.getFollows, {actor: c.did, limit: 100, cursor}), 'follows') : Promise.resolve([]),
  ])
  /* Muting only someone's reposts or quote posts leaves their replies and mentions alone. */
  const muted = mutes.filter((p) => !p.viewer?.mutedOnlyReposts && !p.viewer?.mutedOnlyQuoteposts).map((p) => p.did)
  const others = (dids: string[]) => [...new Set(dids)].filter((d) => d !== c.did)
  return {
    did: c.did,
    handle: c.handle,
    muted: others([...muted, ...muteLists]),
    blocked: others([...blocks.map((p) => p.did), ...blockLists]),
    follows: follows.map((p) => p.did),
    prefs,
  }
}

/* The accounts registered on this phone during this page's life, and when their filters were last sent. */
const sentAt = new Map<string, number>()
let token: {token: string; appId?: string} | undefined

async function register(c: CurrentClients, p: Plugin, force = false) {
  if (!force && Date.now() - (sentAt.get(c.did) ?? 0) < REFRESH_MS) return
  sentAt.set(c.did, Date.now())
  try {
    /* Filters first: the phone shows nothing for an account it has none for. */
    await p.setFilters(await filtersFor(c))
    token ??= await p.token()
    if (!token.appId) return
    await c.pdsClient.call(
      app.bsky.notification.registerPush as never,
      {serviceDid: HORIZON_PUSH_DID, token: token.token, platform: 'android', appId: token.appId} as never,
      {service: HORIZON_PUSH_SERVICE} as never,
    )
  } catch {
    /* Tried again on the next refresh. */
    sentAt.delete(c.did)
  }
}

/** The window event a mute, block or list change made here sends (core code sends it by name). */
export const FILTERS_CHANGED = 'zenith:filters-changed'

/** Tell the host's push filters that a mute, block or list subscription changed. */
export function noteFiltersChanged() {
  window.dispatchEvent(new Event(FILTERS_CHANGED))
}

let started = false
/** In a host that offers push: ask once, register each signed-in account, keep its filters fresh, open tapped notifications. */
export function startAppPush() {
  const p = plugin()
  if (started || !p) return
  started = true
  void p.addListener('opened', (o) => o.path && openRoute(o.path))
  void p.takeOpened().then((o) => o.path && openRoute(o.path))
  void p.addListener('token', (o) => {
    if (!o.token) return
    token = {...token, token: o.token}
    const c = getCurrentClients()
    if (c) void register(c, p, true)
  })
  /* The phone asks to show notifications once per visit at most; a "no" stands until the next. */
  let asked = false
  const run = async () => {
    const c = getCurrentClients()
    if (!c) return
    let {granted} = await p.permission().catch(() => ({granted: false}))
    if (!granted && !asked) {
      asked = true
      granted = (await p.requestPermission().catch(() => ({granted: false}))).granted
    }
    if (granted) await register(c, p)
  }
  subscribeCurrentClients(() => void run())
  /* A mute, block or list change made here: send the filters again once the AppView has it (a block reaches it a moment after the PDS). */
  let soon: ReturnType<typeof setTimeout> | undefined
  window.addEventListener(FILTERS_CHANGED, () => {
    clearTimeout(soon)
    soon = setTimeout(() => {
      const c = getCurrentClients()
      if (c) void register(c, p, true)
    }, 4000)
  })
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void run())
  setInterval(() => void run(), REFRESH_MS)
  void run()
}

/** Before an account signs out: the phone stops getting its notifications. */
export async function stopAppPush(c: CurrentClients | undefined) {
  const p = plugin()
  if (!p || !c) return
  sentAt.delete(c.did)
  await p.forget({did: c.did}).catch(() => {})
  if (!token?.appId) return
  await c.pdsClient
    .call(
      app.bsky.notification.unregisterPush as never,
      {serviceDid: HORIZON_PUSH_DID, token: token.token, platform: 'android', appId: token.appId} as never,
      {service: HORIZON_PUSH_SERVICE} as never,
    )
    .catch(() => {})
}

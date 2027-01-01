import {nearhorizon} from '#/horizon/lexicons'
import {type PrismRow} from '#/horizon/private/activity-subscriptions/api'
import {HORIZON_PUSH_DID, HORIZON_PUSH_SERVICE} from '#/horizon/push/config'
import {metAccounts} from '#/horizon/refract/reads'
import {getCurrentClients, subscribeCurrentClients, type CurrentClients} from '#/horizon/routing/current-clients'

import {app} from '../lexicons'
import {openRoute} from '../state/deck'
import {settings} from '../state/settings'
import type {ProfileDetailed} from '../types'
import {bellAllowed} from './activity'
import {listPrismBells} from './prism-bell'

/*
 * Notifications where the host's web view offers push (window.Capacitor's
 * ZenithPush). For each signed-in account the phone is registered with the
 * push service through the account's PDS, and the host is told what the
 * account wants pushed: its mutes and blocks, who it follows, and its own
 * push settings, so a notification shows only as the account would see it
 * here. Mutes and blocks include the members of the mute and block lists the
 * account subscribes to; muted words go too, and the threads it muted (those
 * its recent posts and replies are in, and any muted here). Kept fresh while the page is open, and sent again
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
  /** Muted words still in force, as the account's preferences hold them. */
  words: MutedWord[]
  /** Roots of muted threads. */
  threads: string[]
}

type MutedWord = {value: string; targets: string[]; actorTarget?: string; expiresAt?: string}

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

type Relation = {did: string; viewer?: {muted?: boolean; mutedByList?: unknown; blocking?: string; blockingByList?: unknown; following?: string}}

/** The accounts met that Bluesky's own lists of mutes, blocks and follows leave out, and how the account stands with each. */
async function leftOut(me: string, call: <T>(method: unknown, params: Record<string, unknown>) => Promise<T>): Promise<Relation[]> {
  const dids = metAccounts()
  const asks: Promise<Relation[]>[] = []
  for (let i = 0; i < dids.length; i += 25) asks.push(call<{profiles: Relation[]}>(app.bsky.actor.getProfiles, {actors: dids.slice(i, i + 25)}).then((r) => r.profiles))
  for (const p of (await Promise.all(asks)).flat()) lastKnown.set(`${me} ${p.did}`, p)
  /* One that couldn't be read this time stands as it last did, so a block or mute never lapses. */
  return dids.flatMap((d) => lastKnown.get(`${me} ${d}`) ?? [])
}
/* By the account's own DID and theirs. */
const lastKnown = new Map<string, Relation>()

type Person = {did: string; viewer?: {mutedOnlyReposts?: boolean; mutedOnlyQuoteposts?: boolean}}

/* Pages of the account's own posts and replies read for muted threads. */
const THREAD_PAGES = 3
/* Threads muted here kept per account, for ones its recent posts don't reach. */
const KEPT_THREADS = 500
const keptKey = (did: string) => `zenith:push-muted-threads:${did}`

function keptThreads(did: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(keptKey(did)) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** A thread muted or unmuted here: kept for the host's push filters, which are then sent again. */
export function noteThreadMute(did: string, root: string, muted: boolean) {
  try {
    const rest = keptThreads(did).filter((r) => r !== root)
    localStorage.setItem(keptKey(did), JSON.stringify(muted ? [root, ...rest].slice(0, KEPT_THREADS) : rest))
  } catch {
    /* Found again from the account's posts at the next send, when it's one of its threads. */
  }
  noteFiltersChanged()
}

type ThreadPost = {uri: string; viewer?: {threadMuted?: boolean}}
type FeedItem = {post: ThreadPost; reply?: {root?: ThreadPost}}

/**
 * The muted threads the account's recent posts and replies are in (the
 * AppView marks each root), with the ones muted here. A root its posts
 * reach and show unmuted was unmuted elsewhere, so it's dropped.
 */
async function mutedThreads(c: CurrentClients, call: <T>(method: unknown, params: Record<string, unknown>) => Promise<T>): Promise<string[]> {
  const seen = new Map<string, boolean>()
  let cursor: string | undefined
  for (let i = 0; i < THREAD_PAGES; i++) {
    const page = await call<{feed?: FeedItem[]; cursor?: string}>(app.bsky.feed.getAuthorFeed, {actor: c.did, filter: 'posts_with_replies', limit: 100, cursor})
    for (const item of page.feed ?? []) {
      const root = item.reply?.root?.uri ? item.reply.root : item.post
      if (root?.uri && !seen.get(root.uri)) seen.set(root.uri, !!root.viewer?.threadMuted)
    }
    cursor = page.cursor
    if (!cursor) break
  }
  const kept = keptThreads(c.did).filter((r) => seen.get(r) !== false)
  return [...new Set([...[...seen].filter(([, m]) => m).map(([r]) => r), ...kept])]
}

/** The account's muted words still in force. */
async function mutedWords(c: CurrentClients): Promise<MutedWord[]> {
  const res = await (c.pdsClient.call as unknown as (m: unknown, p: unknown) => Promise<{preferences?: Array<{$type?: string; items?: MutedWord[]}>}>)(app.bsky.actor.getPreferences, {})
  const now = new Date().toISOString()
  return (res.preferences ?? [])
    .filter((p) => p.$type === 'app.bsky.actor.defs#mutedWordsPref')
    .flatMap((p) => p.items ?? [])
    .filter((w) => w.value && (!w.expiresAt || w.expiresAt > now))
    .map(({value, targets, actorTarget, expiresAt}) => ({value, targets: targets ?? [], actorTarget, expiresAt}))
}

async function filtersFor(c: CurrentClients): Promise<Filters> {
  const call = <T>(method: unknown, params: Record<string, unknown>) => c.appviewClient.call(method as never, params as never) as Promise<T>
  const prefs = ((await call<{preferences?: Filters['prefs']}>(app.bsky.notification.getPreferences, {}).catch(() => ({}))) as {preferences?: Filters['prefs']}).preferences ?? {}
  /* Unread pieces are left empty rather than holding the rest back. */
  const [words, threads] = await Promise.all([mutedWords(c).catch(() => []), mutedThreads(c, call).catch(() => keptThreads(c.did))])
  const onlyFollows = Object.values(prefs).some((p) => p?.include === 'follows') || words.some((w) => w.actorTarget === 'exclude-following')
  /* Every member of a mute or block list the account subscribes to. */
  const members = async (lists: Array<{uri: string}>) =>
    (
      await Promise.all(
        lists.map((l) => all((cursor) => call<Page<'items', {subject: {did: string}}>>(app.bsky.graph.getList, {list: l.uri, limit: 100, cursor}), 'items')),
      )
    ).flatMap((items) => items.map((i) => i.subject.did))
  const [mutes, muteLists, blocks, blockLists, follows, met] = await Promise.all([
    all((cursor) => call<Page<'mutes', Person>>(app.bsky.graph.getMutes, {limit: 100, cursor}), 'mutes'),
    all((cursor) => call<Page<'lists', {uri: string}>>(app.bsky.graph.getListMutes, {limit: 100, cursor}), 'lists').then(members),
    all((cursor) => call<Page<'blocks', Person>>(app.bsky.graph.getBlocks, {limit: 100, cursor}), 'blocks'),
    all((cursor) => call<Page<'lists', {uri: string}>>(app.bsky.graph.getListBlocks, {limit: 100, cursor}), 'lists').then(members),
    onlyFollows ? all((cursor) => call<Page<'follows', Person>>(app.bsky.graph.getFollows, {actor: c.did, limit: 100, cursor}), 'follows') : Promise.resolve([]),
    leftOut(c.did, call),
  ])
  const metWhere = (is: (v: NonNullable<Relation['viewer']>) => unknown) => met.filter((p) => p.viewer && is(p.viewer)).map((p) => p.did)
  /* Muting only someone's reposts or quote posts leaves their replies and mentions alone. */
  const muted = mutes.filter((p) => !p.viewer?.mutedOnlyReposts && !p.viewer?.mutedOnlyQuoteposts).map((p) => p.did)
  const others = (dids: string[]) => [...new Set(dids)].filter((d) => d !== c.did)
  return {
    did: c.did,
    handle: c.handle,
    muted: others([...muted, ...muteLists, ...metWhere((v) => v.muted || v.mutedByList)]),
    blocked: others([...blocks.map((p) => p.did), ...blockLists, ...metWhere((v) => v.blocking || v.blockingByList)]),
    follows: [...new Set([...follows.map((p) => p.did), ...(onlyFollows ? metWhere((v) => v.following) : [])])],
    prefs,
    words,
    threads,
  }
}

/*
 * Post alerts on the phone: the push service is told who the account gets
 * post alerts for (Bluesky keeps that list to itself), so it can send their
 * new posts as they come. Only from an app that shows them (code 13 on);
 * an older one sends nothing at all, so it never clears the list a newer
 * phone on the same account sent.
 */
/* The first app build that shows post alerts. */
const POST_ALERTS_BUILD = 13
/* The most accounts sent, and the pages of 100 read for them. */
const MAX_POST_ALERTS = 1000
const POST_ALERT_PAGES = 10
const DID_RE = /^did:(plc:[a-z2-7]{24}|web:[a-zA-Z0-9.-]+(%3A[0-9]+)?)$/

type Subscribed = ProfileDetailed & {viewer?: {activitySubscription?: {post?: boolean; reply?: boolean}}; associated?: {activitySubscription?: {allowSubscriptions?: string}}}

/** Who gets into the list sent: posts, replies, or both, for those who still allow the account. */
export function postAlertLists(subs: Subscribed[], self: string): {posts: string[]; replies: string[]} {
  const posts: string[] = []
  const replies: string[] = []
  const seen = new Set<string>()
  for (const p of subs) {
    const f = p.viewer?.activitySubscription
    if (!f?.post && !f?.reply) continue
    if (p.did === self || seen.has(p.did) || p.did.length > 256 || !DID_RE.test(p.did)) continue
    /* Left out only when their setting says they no longer allow it; not when the answer leaves it out. */
    if (p.associated?.activitySubscription && !bellAllowed(p)) continue
    if (seen.size >= MAX_POST_ALERTS) break
    seen.add(p.did)
    if (f.post) posts.push(p.did)
    if (f.reply) replies.push(p.did)
  }
  return {posts, replies}
}

/** Prism-kept bells for accounts Bluesky withholds, added to the lists (each once, within the cap). */
export function withRefractBells(lists: {posts: string[]; replies: string[]}, rows: PrismRow[], held: Set<string>, self: string): {posts: string[]; replies: string[]} {
  const posts = [...lists.posts]
  const replies = [...lists.replies]
  const seen = new Set([...posts, ...replies])
  for (const r of rows) {
    if (!held.has(r.subject) || r.subject === self || seen.has(r.subject) || !DID_RE.test(r.subject)) continue
    if (!r.flags.post && !r.flags.reply) continue
    if (seen.size >= MAX_POST_ALERTS) break
    seen.add(r.subject)
    if (r.flags.post) posts.push(r.subject)
    if (r.flags.reply) replies.push(r.subject)
  }
  return {posts, replies}
}

/** The host app's build (version code), where it can say. */
async function hostBuild(): Promise<number | undefined> {
  const info = (window as {Capacitor?: {Plugins?: {App?: {getInfo?: () => Promise<{build?: string}>}}}}).Capacitor?.Plugins?.App?.getInfo
  if (!info) return undefined
  const build = Number.parseInt((await info().catch(() => undefined))?.build ?? '', 10)
  return Number.isFinite(build) ? build : undefined
}

async function sendPostAlerts(c: CurrentClients, prefs: Filters['prefs']) {
  if (((await hostBuild()) ?? 0) < POST_ALERTS_BUILD) return
  let lists = {posts: [] as string[], replies: [] as string[]}
  /* Push for post alerts off: nothing to hold. (A failed read of the settings leaves them unset, which counts as on.) */
  if (prefs.subscribedPost?.push !== false) {
    const subs: Subscribed[] = []
    let cursor: string | undefined
    for (let i = 0; i < POST_ALERT_PAGES; i++) {
      /* A page that fails throws: a partly read list never replaces a whole one. */
      const page = (await c.appviewClient.call(app.bsky.notification.listActivitySubscriptions as never, {limit: 100, cursor} as never)) as unknown as {subscriptions?: Subscribed[]; cursor?: string}
      subs.push(...(page.subscriptions ?? []))
      cursor = page.cursor
      if (!cursor) break
    }
    lists = postAlertLists(subs, c.did)
    /* Accounts Bluesky withholds: their bell is kept at prism (in Bluesky's own form), so prism's list says which of them, and how. */
    const held = new Set(settings.refractBells)
    if (held.size) {
      const rows: PrismRow[] = []
      let pcursor: string | undefined
      for (let i = 0; i < POST_ALERT_PAGES; i++) {
        const page = await listPrismBells(c.pdsClient, pcursor)
        rows.push(...page.subscriptions.map((v) => ({subject: v.did, flags: {post: !!v.viewer?.activitySubscription?.post, reply: !!v.viewer?.activitySubscription?.reply}})))
        pcursor = page.cursor
        if (!pcursor) break
      }
      lists = withRefractBells(lists, rows, held, c.did)
    }
  }
  await c.pdsClient.call(nearhorizon.pushSetPostAlerts as never, lists as never, {service: HORIZON_PUSH_SERVICE} as never)
}

/* The accounts registered on this phone during this page's life, and when their filters were last sent. */
const sentAt = new Map<string, number>()
let token: {token: string; appId?: string} | undefined

async function register(c: CurrentClients, p: Plugin, force = false) {
  if (!force && Date.now() - (sentAt.get(c.did) ?? 0) < REFRESH_MS) return
  sentAt.set(c.did, Date.now())
  let prefs: Filters['prefs'] = {}
  try {
    /* Filters first: the phone shows nothing for an account it has none for. */
    const filters = await filtersFor(c)
    prefs = filters.prefs
    await p.setFilters(filters)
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
    return
  }
  /* After registering (the push service keeps a list only for an account with a phone). A failure waits for the next refresh. */
  await sendPostAlerts(c, prefs).catch(() => {})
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

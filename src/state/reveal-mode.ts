import {createEffect, createRoot, createSignal} from 'solid-js'

import {isPrivatePostUri} from '#/horizon/private/uri'
import {spaceSettings} from './space-settings'
import {subscribeLocalPrefix} from '#/horizon/session/local-store'
import {setLensThreadSource} from '#/horizon/thread-lens/api'
import {getAsterButtonsPreference, getAsterPreference, setAsterButtonsPreference, setAsterPreference} from '#/horizon/thread-lens/aster-preference'
import {setLensIgnoreBlocks, warmPublicViews} from '#/horizon/thread-lens/public-views'
import {revealThread} from '../horizon/reveal-reads'
import {canReveal} from './moderate'

/*
 * Reveal (Cairn-Mod) as a switch that stays on, for holders of the
 * moderation service's reveal role: while on, blocks are ignored wherever
 * Zenith can read past them. Threads are read through the reveal read
 * (Thread Lens lays them out as ever), a blocked profile opens revealed, and
 * a blocked quote shows its post. Kept per account on this device; off for
 * anyone the service doesn't list.
 */
type Clients = {did: string; pdsClient: Parameters<typeof revealThread>[0]; appviewClient?: unknown}
const key = (did: string) => `zenith:reveal-mode:${did}`
/* Reveal Buttons, the other way to use it: kept apart, so Full's own switch reads as before. */
const buttonsKey = (did: string) => `zenith:reveal-buttons:${did}`
const read = (did: string | undefined, k = key) => {
  try {
    return !!did && localStorage.getItem(k(did)) === '1'
  } catch {
    return false
  }
}
const write = (did: string, k: (did: string) => string, on: boolean) => {
  try {
    if (on) localStorage.setItem(k(did), '1')
    else localStorage.removeItem(k(did))
  } catch {
    /* Kept for this visit only. */
  }
}

type Labels = {action: string; undo: string; marker: string; setting: string}

const state = createRoot(() => {
  const [did, setDid] = createSignal<string>()
  const [on, setOn] = createSignal(false)
  const [buttons, setButtons] = createSignal(false)
  /* The aster switch lives in the core device store: re-read when it changes. */
  const [tick, setTick] = createSignal(0)
  const bump = () => setTick((n) => n + 1)
  subscribeLocalPrefix('horizon:aster:', bump)
  return {did, setDid, on, setOn, buttons, setButtons, tick}
})

/** Whether blocks are being ignored now (the switch is on and the account holds the role). */
export const revealMode = () => state.on() && canReveal()

/**
 * Aster, only for members of the moderation team set on Cairn-Mod, switched on in the thread menu
 * or Settings. It ignores blocks the same way, but quietly: no placeholders, no
 * Reveal buttons, no notes; the posts are simply there, read-only.
 */
export const asterOn = () => {
  state.tick()
  const did = state.did()
  /* Both on (an older copy, or set by hand): Full wins. */
  return !!asterLabels() && getAsterPreference(did)
}

/** Its Buttons way: placeholders stay, each blocked post with its own button, one at a time. Never with its Full. */
export const asterButtons = () => {
  state.tick()
  const did = state.did()
  return !!asterLabels() && getAsterButtonsPreference(did) && !getAsterPreference(did)
}

/** Aster's words for this account, from its settings (undefined: not on the moderation team set on Cairn-Mod). */
export const asterLabels = (): Labels | undefined => {
  const w = spaceSettings('reveal')?.words
  return w ? {...w, setting: w.action} : undefined
}

/** The aster switch, for its control. */
export const asterSwitch = () => {
  state.tick()
  return getAsterPreference(state.did())
}
/** Its Full on or off; on turns its Buttons off. */
export function setAster(next: boolean) {
  setAsterPreference(state.did(), next)
  if (next) setAsterButtonsPreference(state.did(), false)
}
/** Its Buttons switch, for its control. */
export const asterButtonsSwitch = () => {
  state.tick()
  return getAsterButtonsPreference(state.did()) && !getAsterPreference(state.did())
}
/** Its Buttons on or off; on turns its Full off. */
export function setAsterButtons(next: boolean) {
  setAsterButtonsPreference(state.did(), next)
  if (next) setAsterPreference(state.did(), false)
}

/**
 * Reveal Buttons: blocks stay in place as placeholders, each blocked post
 * with its own Reveal button, for one post at a time (a blocked thread
 * too). The other way to use Reveal than Full (revealMode), never both at
 * once. A blocked profile always offers its own.
 */
export const revealButtons = () => state.buttons() && canReveal()
/** Reveal Buttons' switch itself, for its control (shown only to holders). */
export const revealButtonsSwitch = state.buttons

/**
 * A placeholder's own button, from either Reveal's Buttons way (the
 * moderation one first): its words, and whether it says the post was shown
 * for moderation. Undefined: no buttons.
 */
export const placeholderButtons = (): {words: {action: string; undo: string; marker: string}; moderation: boolean} | undefined => {
  if (revealButtons()) return {words: modWords(), moderation: true}
  const a = asterButtons() ? asterLabels() : undefined
  return a ? {words: a, moderation: false} : undefined
}

/** Reveal (Cairn-Mod)'s words, from its settings (today's wording until they're read). */
export const modWords = () => spaceSettings('moderation')?.words ?? {action: 'Reveal (Moderation)', undo: 'Obscure', marker: 'Revealed (Moderation)'}

/** Whether blocks are ignored now, by either Reveal. */
export const ignoringBlocks = () => revealMode() || asterOn()
/**
 * Whether lists of who liked, reposted or quoted a post leave nobody out for a
 * block: with either Reveal on, Full or Buttons (a list has no placeholder to
 * put a button on).
 */
export const listsPastBlocks = () => ignoringBlocks() || !!placeholderButtons()
/** Ignoring blocks with nothing said about it (aster, without the moderation switch). */
export const asterQuiet = () => !revealMode() && asterOn()
/** The switch itself, for its control (shown only to holders). */
export const revealModeSwitch = state.on

let clients: (() => Clients | undefined) | undefined

const dids = new Map<string, Promise<string>>()
function didOf(actor: string): Promise<string> {
  if (actor.startsWith('did:')) return Promise.resolve(actor)
  let p = dids.get(actor)
  if (!p) {
    p = fetch(`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(actor)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`resolveHandle ${r.status}`))))
      .then((b: {did: string}) => b.did)
    p.catch(() => dids.delete(actor))
    dids.set(actor, p)
  }
  return p
}

/** Reveal Full on or off; on turns Reveal Buttons off. */
export function setRevealMode(next: boolean) {
  const did = state.did()
  if (!did) return
  write(did, key, next)
  state.setOn(next)
  if (next && state.buttons()) setRevealButtons(false)
}

/** Reveal Buttons on or off; on turns Reveal Full off. */
export function setRevealButtons(next: boolean) {
  const did = state.did()
  if (!did) return
  write(did, buttonsKey, next)
  state.setButtons(next)
  if (next && state.on()) setRevealMode(false)
}

type Shape = {depth?: number; parentHeight?: number}
type Unblocked = {anchor: string; nodes: unknown[]; bridging: 'full'}

/* A thread opened by handle is asked for in handle form: the reveal read takes DIDs. */
async function anchorKey(anchor: string): Promise<string | undefined> {
  const m = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(anchor)
  if (!m) return undefined
  return `at://${await didOf(m[1]!)}/app.bsky.feed.post/${m[2]}`
}

/*
 * The reveal read leaves no block out, between any accounts. A long thread
 * comes back with "more replies" marks; those are read by asking again
 * from that post (the source below answers those asks too).
 */
async function readUnblocked(c: Clients, uri: string, shape: Shape): Promise<Unblocked> {
  const t = await revealThread(c.pdsClient, uri, shape.depth ?? 6, shape.parentHeight ?? 80)
  return {anchor: t.anchor ?? uri, nodes: [...(t.nodes ?? [])], bridging: 'full' as const}
}

/*
 * Prefetch: for an account holding either Reveal with its switch off, a
 * thread showing a block placeholder has its unblocked read made in the
 * background, so switching on shows it at once. The first flip takes it;
 * each is dropped after a few minutes.
 */
const EARLY_MS = 5 * 60_000
const early = new Map<string, {at: number; answer: Promise<Unblocked>; used?: boolean}>()
const shapes = new Map<string, Shape>()
/* The last shape the lens asked for (any thread): a thread never read yet is read ahead in it. */
let lastShape: Shape | undefined
const starting = new Set<string>()
const earlyId = (uri: string, shape: Shape) => `${uri}|${shape.depth ?? ''}|${shape.parentHeight ?? ''}`

/** Whether this account could ignore blocks by switching a Reveal on (it holds one). */
const holdsReveal = () => {
  state.tick()
  return canReveal() || !!asterLabels()
}

/**
 * Make the unblocked read of the thread at `uri` now: ready for a switch
 * flipped on (holders, switch off), or, with `forOpen`, for a thread about
 * to be opened while blocks are ignored (a post pressed or hovered).
 */
export function prefetchUnblocked(uri: string, {forOpen = false}: {forOpen?: boolean} = {}): void {
  const c = clients?.()
  if (!c || ignoringBlocks() !== forOpen || !holdsReveal() || starting.has(uri)) return
  /* Two asks at once (the first read and its swap-in) make one prefetch. */
  starting.add(uri)
  void anchorKey(uri).finally(() => starting.delete(uri)).then((k) => {
    if (!k) return
    const shape = shapes.get(k) ?? lastShape ?? {depth: 10}
    const id = earlyId(k, shape)
    const now = Date.now()
    for (const [i, e] of early) if (now - e.at > EARLY_MS) early.delete(i)
    const held = early.get(id)
    /*
     * Not asked again while one is held: unused for a minute (the thread's own
     * refresh), used for its whole life (the lens then holds the unblocked
     * thread itself, and flipping back and forth needs nothing new).
     */
    if (held && now - held.at < (held.used && !forOpen ? EARLY_MS : 60_000)) return
    const answer = readUnblocked(c, k, shape)
    /* The lens checks every post against the public view too: those are fetched ahead and held as long. */
    answer.then(
      (a) => {
        const uris = a.nodes.flatMap((n) => {
          const node = n as {uri?: unknown; post?: unknown}
          return node.post && typeof node.uri === 'string' && !isPrivatePostUri(node.uri) && /\/app\.bsky\.feed\.post\//.test(node.uri) ? [node.uri] : []
        })
        if (c.appviewClient && uris.length) warmPublicViews(c.appviewClient, c.did, uris, EARLY_MS)
      },
      () => early.get(id)?.answer === answer && early.delete(id),
    )
    early.set(id, {at: now, answer})
  }, () => {})
}

/** A post pressed or hovered while blocks are ignored: its unblocked thread is read now, so it opens at once. */
export function prewarmRevealThread(uri: string): void {
  if (/^at:\/\/[^/]+\/app\.bsky\.feed\.post\//.test(uri)) prefetchUnblocked(uri, {forOpen: true})
}

/** Start following the switch for the signed-in account. */
export function startRevealMode(read_: () => Clients | undefined): () => void {
  clients = read_
  return createRoot((dispose) => {
    createEffect(() => {
      const c = clients?.()
      state.setDid(c?.did)
      state.setOn(read(c?.did))
      /* Both on (set by hand, or an older copy): Full wins. */
      state.setButtons(read(c?.did, buttonsKey) && !read(c?.did))
    })
    /* What's open follows the switch in place: threads, profiles and quotes each watch ignoringBlocks. */
    /* The lens's own public-view pass would put the reader's blocks back: told to leave them out. */
    setLensIgnoreBlocks(ignoringBlocks)
    setLensThreadSource((body) => {
      const c = clients?.()
      if (!c || body.repliesCursor) return undefined
      if (!ignoringBlocks()) {
        if (!holdsReveal()) return undefined
        /* The usual read's shape, so a prefetch asks exactly what a flip will. */
        lastShape = {depth: body.depth, parentHeight: body.parentHeight}
        void anchorKey(body.anchor).then((k) => k && shapes.set(k, {depth: body.depth, parentHeight: body.parentHeight}))
        return undefined
      }
      const shape = {depth: body.depth, parentHeight: body.parentHeight}
      lastShape = shape
      return anchorKey(body.anchor).then((k) => {
        if (!k) throw new Error('not a post')
        const id = earlyId(k, shape)
        const e = early.get(id)
        if (e && !e.used && Date.now() - e.at < EARLY_MS) {
          e.used = true
          return e.answer
        }
        return readUnblocked(c, k, shape)
      })
    })
    return () => {
      setLensThreadSource(undefined)
      setLensIgnoreBlocks(undefined)
      clients = undefined
      dispose()
    }
  })
}

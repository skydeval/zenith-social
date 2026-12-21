import {type Client} from '@atproto/lex'
import {createRoot, createSignal} from 'solid-js'
import {createStore, produce} from 'solid-js/store'

import {combineVerdicts, readAppviewRelationships} from '#/horizon/private/api/reply-block'
import {getHiddenPostFacts} from '#/horizon/umbrae/facts'
import {postCommunity} from '#/horizon/umbrae/read'

import {isHidden, isKryphocron, postPath} from '../lib/paths'
import {phone} from '../lib/phone'
import {UMBRAE_READ_ONLY_TEXT, umbraeAvailable} from '../horizon/umbrae'
import type {PostView, StrongRef} from '../types'
import {focusAfter, focusNow} from '../lib/focus'
import {announceDeck, columnIndexOf, composeColumnFor, dropPlace, holdPlace, openRoute, openRouteWhere, swapRoute} from './deck'
import {settings} from './settings'
import {forgetThread} from './threads'
import {showPosted} from './posted'
import {needAccount} from './guest'
import {markQuoted} from './quoted'
import {umbraeBlocks, umbraeBlocksYou} from './umbrae-blocks'
import {communityId, myCommunities, myCommunity} from './umbrae-communities'

/*
 * Composing: new posts, replies and quotes. Sending goes through the core
 * `post()` (see horizon/compose.ts), which routes a kryphocron compose, or any
 * reply to a kryphocron post, to `postPrivate` with its own block check.
 *
 * A public reply also takes the block check here before anything is written,
 * the same one kryphocron replies take (model (c)): the parent's author and the thread's original poster, either
 * direction, list blocks included. Only a clear verdict lets it out; an
 * unreachable check refuses too.
 */
export const MAX_GRAPHEMES = 300

export class ReplyRefusedError extends Error {}

export const BLOCKED_TEXT = 'You can’t reply to this post.'
export const CHECK_FAILED_TEXT = 'Couldn’t reach the post you’re replying to. Try again in a moment.'
export const KRYPHOCRON_TEXT = 'Replying to kryphocron posts needs kryphocron membership.'

export type ReplyClients = {did: string; appviewClient: Client}

/** The thread root a reply to `parent` belongs to. */
export function rootOf(parent: PostView): StrongRef {
  return parent.record.reply?.root ?? {uri: parent.uri, cid: parent.cid}
}

/** Whether a reply to `parent` takes the kryphocron path. */
export function repliesKryphocron(parent: PostView) {
  return isKryphocron(parent.uri) || isKryphocron(rootOf(parent).uri)
}

/** Whether `post` is in a community where you're a reader. */
function readsOnly(post: PostView): boolean {
  const space = (post as {space?: unknown}).space ?? getHiddenPostFacts(post.uri)?.space
  const ref = postCommunity(post)
  if (typeof space !== 'string' && !ref) return false
  /* Reads your communities (loading them if nothing has yet), so the answer follows when they arrive. */
  if (!myCommunities()) return false
  const mine = myCommunity(typeof space === 'string' ? space : undefined) ?? (ref ? myCommunity(communityId(ref)) : undefined)
  return mine?.role === 'reader'
}

/** Why replying to `parent` isn't possible, or undefined when it is. */
export function replyBlockedReason(parent: PostView, canKryphocron: boolean): string | undefined {
  if (repliesKryphocron(parent) && !canKryphocron) return KRYPHOCRON_TEXT
  /* An Umbrae reply is written on your own server: read-only until it supports spaces. */
  if ((isHidden(parent.uri) || isHidden(rootOf(parent).uri)) && !umbraeAvailable()) return UMBRAE_READ_ONLY_TEXT
  /* In a community, it's your role: a reader reads, only writers post and reply (known here even before prism says so). */
  if (isHidden(parent.uri) && (readsOnly(parent) || (parent.viewer?.replyDisabled && postCommunity(parent)))) return 'You can read this community but not post in it.'
  if (parent.viewer?.replyDisabled) return 'The author limits who can reply to this post.'
  /* Zenith doesn't send a reply across a block with the post's author. */
  const v = parent.author.viewer as {blocking?: string; blockedBy?: boolean} | undefined
  if (v?.blocking || umbraeBlocks(parent.author.did)) return 'You’ve blocked this account. Unblock them to reply.'
  if (v?.blockedBy || umbraeBlocksYou(parent.author.did)) return 'This account has blocked you, so you can’t reply.'
  return undefined
}

/** Why the viewer can't quote this post, if they can't: its author turned quotes off. */
export function quoteBlockedReason(post: PostView): string | undefined {
  if (isHidden(post.uri) && !umbraeAvailable()) return UMBRAE_READ_ONLY_TEXT
  if ((post.viewer as {embeddingDisabled?: boolean} | undefined)?.embeddingDisabled) return 'The author has turned off quotes for this post.'
  return undefined
}

/*
 * The DIDs the block check covers: the author of the post you reply to,
 * never the viewer. A block with the thread's original poster doesn't stop a
 * reply to someone else further down, as on Bluesky.
 */
export function blockPairs(did: string, parent: PostView): string[] {
  const parentAuthor = parent.author.did
  return parentAuthor && parentAuthor !== did ? [parentAuthor] : []
}

/** Refuses unless the public reply block check is clear. */
export async function assertPublicReplyAllowed(clients: ReplyClients, parent: PostView) {
  const pairs = blockPairs(clients.did, parent)
  if (!pairs.length) return
  const relations = await readAppviewRelationships(clients.appviewClient, clients.did, pairs)
  const verdict = combineVerdicts(pairs.map((d) => relations.get(d) ?? 'unknown'))
  if (verdict === 'blocked') throw new ReplyRefusedError(BLOCKED_TEXT)
  if (verdict !== 'clear') throw new ReplyRefusedError(CHECK_FAILED_TEXT)
}

/**
 * What's being written. Every compose is written in a column of its own
 * (`inColumn`): a new post as the first column, a reply or quote right
 * after the column it came from (`from`, that column's box id).
 */
/** `text`: what a new post starts with (Post with #tag), after any draft already there. */
export type Target = {replyTo?: PostView; quote?: PostView; inColumn?: boolean; from?: string; text?: string}

export type SendDeps = {
  clients: ReplyClients
  canKryphocron: boolean
  /** Whether the open compose is set to kryphocron. */
  composeIsKryphocron: () => boolean
  /** The core post(). */
  send: (target: Target, text: string) => Promise<string[]>
}

/**
 * Send a compose. A reply that takes the public path must pass the block
 * check first; the kryphocron path runs its own check, inside
 * postPrivate. Nothing is sent when either refuses.
 */
export async function sendCompose(deps: SendDeps, target: Target, text: string): Promise<string[]> {
  const parent = target.replyTo
  if (parent) {
    const reason = replyBlockedReason(parent, deps.canKryphocron)
    if (reason) throw new ReplyRefusedError(reason)
    const kryphocronPath = repliesKryphocron(parent) || deps.composeIsKryphocron()
    if (!kryphocronPath) await assertPublicReplyAllowed(deps.clients, parent)
  }
  return deps.send(target, text)
}

/*
 * Composer and pending-post state, shared by the dialog and the thread view.
 * A sent reply shows under its parent at once, marked as sending, so the
 * thread never waits on the network to show what was just written.
 */
export type LocalReply = {
  key: string
  parentUri: string
  text: string
  kryphocron: boolean
  status: 'sending' | 'sent'
  createdAt: string
  /** The sent post's address, once the server gives it. */
  uri?: string
}

/*
 * The composes open, in the order they were opened: each is its own editor
 * in the compose column, one under another, so starting a new one never
 * touches what's being written. `sending`: one is being sent; until it's
 * through, no other sends or changes who can see it (they share the core
 * compose store, which a send reads as it goes).
 */
/** `col`: the box id of the compose column it's in. */
export type ComposeEntry = {id: string; target: Target; col: string; error?: string}

export const composer = createRoot(() => {
  const [composes, setComposes] = createSignal<ComposeEntry[]>([])
  const [sending, setSending] = createSignal(false)
  const [state, setState] = createSignal<string>()
  const drafts = new Map<string, string>()
  const [local, setLocal] = createStore<LocalReply[]>([])
  /* Goes up each time a reply is sent, so open threads read themselves again. */
  const [sent, setSent] = createSignal(0)
  return {composes, setComposes, sending, setSending, state, setState, drafts, local, setLocal, sent, setSent}
})

export const draftKey = (t: Target) => t.replyTo?.uri ?? (t.quote ? `quote:${t.quote.uri}` : 'new')

/*
 * Open a compose in the compose column, under any already open there: a new
 * post's column goes first, moving the others along; a reply's or quote's
 * goes right after the column it came from (`fromColumn`), or first when it
 * came from outside the columns. `error`: why its last send failed. Returns
 * its id.
 */
let composeSeq = 0
/* What had focus when each compose opened (its Reply or Quote button, New post), for focus to go back to when it closes. */
const openers = new Map<string, Element>()
export function openComposer(target: Target, fromColumn?: string, opts: {error?: string; opener?: Element} = {}): string {
  if (!needAccount()) return ''
  const from = fromColumn ?? target.from
  const col = composeColumnFor(target.replyTo || target.quote ? from : undefined)
  const id = `compose-${++composeSeq}`
  const opener = opts.opener ?? (typeof document === 'undefined' ? null : document.activeElement)
  if (opener && opener !== document.body && !opener.closest('form.cmp')) openers.set(id, opener)
  composer.setComposes((list) => [...list, {id, target: {...target, inColumn: true, from}, col, error: opts.error}])
  return id
}

/*
 * Move a compose to place `index` among those in compose column `col` (its
 * own column, to reorder; another, to move it there). Its editor goes with
 * it as it is, nothing reset.
 */
export function moveCompose(id: string, col: string, index: number) {
  const list = composer.composes()
  const e = list.find((x) => x.id === id)
  if (!e) return
  const rest = list.filter((x) => x.id !== id)
  const ofCol = rest.filter((x) => x.col === col)
  const before = ofCol[index]
  const at = before ? rest.indexOf(before) : ofCol.length ? rest.indexOf(ofCol[ofCol.length - 1]!) + 1 : rest.length
  rest.splice(at, 0, {...e, col})
  composer.setComposes(rest)
}

/** A compose's place in its column, and how many share it. */
export function composePlace(id: string): {col: string; index: number; count: number} | undefined {
  const list = composer.composes()
  const e = list.find((x) => x.id === id)
  if (!e) return undefined
  const ofCol = list.filter((x) => x.col === e.col)
  return {col: e.col, index: ofCol.indexOf(e), count: ofCol.length}
}

/** Reply to a post, in a column right after the one it came from. */
export function openReply(parent: PostView, fromColumn?: string) {
  openComposer({replyTo: parent}, fromColumn)
}

/** Close one compose (sent, cancelled, or its column closed). */
export function closeCompose(id: string) {
  const entry = composer.composes().find((c) => c.id === id)
  const opener = openers.get(id)
  openers.delete(id)
  composer.setComposes((list) => list.filter((c) => c.id !== id))
  if (!entry || typeof document === 'undefined') return
  /*
   * Focus goes back to what opened it; else the column it came from, else
   * another editor still open in its column (WCAG 2.4.3). Nothing moves if
   * focus has already gone somewhere on purpose.
   */
  const box = (boxId?: string) => (boxId ? document.querySelector<HTMLElement>(`[data-box-id="${CSS.escape(boxId)}"]`) : null)
  focusAfter([
    opener,
    () => box(entry.target.from)?.querySelector('.col-title'),
    () => box(entry.col)?.querySelector('form.cmp .cf-input'),
    () => box(entry.col)?.querySelector('.col-title'),
  ])
}

export function localRepliesTo(parentUri: string) {
  return composer.local.filter((r) => r.parentUri === parentUri)
}

/*
 * After a reply is sent, when its thread is read again (ms): often at first,
 * since an Umbrae reply reaches the server that serves it a few seconds after
 * it's written, so it shows as soon as it's there.
 */
export const READ_AGAIN_AFTER_SEND_MS = [1500, 3000, 4500, 6000, 7500, 9000, 12000]

/** A post's author and key, from its address (an at:// address or an Umbrae one). */
export function authorAndKey(uri: string): {author: string; rkey: string} {
  const parts = uri.split('/')
  return {author: parts[parts.length - 3] ?? '', rkey: parts[parts.length - 1] ?? ''}
}

/*
 * Posts sent from this device in the last two minutes, by author and key, from
 * whichever account (a system account's too): while the server catches up,
 * their column says Loading and shows what was written, never "deleted".
 */
const justSent = new Map<string, number>()
const SENT_FRESH_MS = 120_000

export function noteSent(uri: string) {
  const {author, rkey} = authorAndKey(uri)
  if (author && rkey) justSent.set(`${author} ${rkey}`, Date.now())
}

export function sentRecently(author: string, rkey: string): boolean {
  const at = justSent.get(`${author} ${rkey}`)
  return at !== undefined && Date.now() - at < SENT_FRESH_MS
}

/** The reply written here that became the post `author`/`rkey`, if it's one. */
export function sentReply(author: string, rkey: string) {
  return composer.local.find((r) => {
    if (!r.uri) return false
    const k = authorAndKey(r.uri)
    return k.author === author && k.rkey === rkey
  })
}

/** Addresses of replies sent this session, which their thread shows under the post they answer. */
export function localReplyUris(): Set<string> {
  return new Set(composer.local.flatMap((r) => (r.uri ? [r.uri] : [])))
}

let seq = 0

/** Close the compose `id`, show a reply at once, and send. */
export async function submitCompose(deps: SendDeps, target: Target, text: string, id: string, opts: {stay?: boolean} = {}) {
  const key = `local-${++seq}`
  const parent = target.replyTo
  if (parent) {
    composer.setLocal(
      produce((all) => {
        all.unshift({
          key,
          parentUri: parent.uri,
          text: text.trim(),
          kryphocron: repliesKryphocron(parent) || deps.composeIsKryphocron(),
          status: 'sending',
          createdAt: new Date().toISOString(),
        })
      }),
    )
  }
  composer.drafts.delete(draftKey(target))
  const opener = openers.get(id)
  /* Where the reply was written: the sent reply opens there. */
  const col = composer.composes().find((c) => c.id === id)?.col
  const colAt = columnIndexOf(col)
  /*
   * A reply written alone in its column: the column never goes away. It
   * says Loading… where the composer was, then shows the reply once it's
   * posted.
   */
  const alone = composer.composes().filter((c) => c.col === col).length === 1
  const hold = parent && !phone() && alone && colAt >= 0 ? holdPlace(colAt) : undefined
  closeCompose(id)
  try {
    const uris = await sendCompose(deps, target, text)
    /* Before it opens: the column knows it's yours and just sent, from whichever account. */
    for (const u of uris) noteSent(u)
    /*
     * On a wide screen a new post opens in a column of its own, and a reply
     * opens where it was written, in its composer's column (the deck says
     * so); on a phone, the posted toast says it, with View.
     */
    /* Settings › Zenith › Columns, replies off: the compose column closes and the reply shows in the thread it answers. */
    /* The composer's "Open a new column?" left unticked: it goes away and everything stays where it is. */
    const replyStays = !!parent && (!!opts.stay || !settings.columns.replies)
    if (uris[0] && !phone() && replyStays) {
      if (hold) dropPlace(hold)
    } else if (uris[0] && !phone() && opts.stay) {
      showPosted('Your post was sent', uris[0])
    } else if (uris[0] && !phone()) {
      if (hold) swapRoute(hold, postPath(uris[0]))
      else if (parent) openRouteWhere(postPath(uris[0]), col, colAt)
      else openRoute(postPath(uris[0]))
    } else {
      if (hold) dropPlace(hold)
      showPosted(parent ? 'Your reply was sent' : 'Your post was sent', uris[0])
    }
    if (target.quote) markQuoted(deps.clients.did, target.quote.uri)
    if (parent) {
      composer.setLocal((r) => r.key === key, {status: 'sent', uri: uris[0]})
      forgetThread(parent.uri)
      forgetThread(rootOf(parent).uri)
      composer.setSent((n) => n + 1)
      /* Focus to the reply itself, where it now shows under the post it answers. */
      if (replyStays && uris[0] && !phone()) {
        announceDeck('Your reply was sent')
        /*
         * The thread reads itself again with the reply in, redrawing it: so
         * focus goes to the reply once it shows, and back to it if the redraw
         * drops it (never away from somewhere you've moved to meanwhile).
         */
        /* By author and record key: an Umbrae reply shows under its group's address, not the one sending returned. */
        const rkey = uris[0].split('/').pop() ?? ''
        const author = /did:[a-z]+:[A-Za-z0-9._:%-]+/.exec(uris[0])?.[0] ?? ''
        const mine = `article.post[data-uri$="/${CSS.escape(rkey)}"][data-uri*="${CSS.escape(author)}"]`
        /* Until you press a key or click, focus is kept on your reply (the deck and the thread's redraw move it meanwhile). */
        let yours = false
        const mark = () => void (yours = true)
        window.addEventListener('keydown', mark, {capture: true, once: true})
        window.addEventListener('pointerdown', mark, {capture: true, once: true})
        let tries = 0
        const settle = () => {
          if (yours) return
          const el = document.querySelector<HTMLElement>(mine)
          if (el && !el.contains(document.activeElement)) focusNow(el, {preventScroll: false})
          if (++tries < 12) setTimeout(settle, 400)
          else {
            window.removeEventListener('keydown', mark, {capture: true})
            window.removeEventListener('pointerdown', mark, {capture: true})
          }
        }
        settle()
      }
    }
    return true
  } catch (e) {
    if (hold) dropPlace(hold)
    composer.setLocal((all) => all.filter((r) => r.key !== key))
    composer.drafts.set(draftKey(target), text)
    /* Sending failed: back in the compose column, with what was written, saying why. */
    openComposer(target, undefined, {error: e instanceof Error ? e.message : String(e), opener: opener?.isConnected ? opener : undefined})
    return false
  }
}

import {type Client} from '@atproto/lex'
import {type AtUriString} from '@atproto/syntax'
import {deleteLike, deleteRepost, like, repost} from '@bsky/sdk'
import {createRoot, createSignal} from 'solid-js'
import {createStore, produce} from 'solid-js/store'

import {isHiddenDisplay} from '#/horizon/umbrae/post-uri'
import {likeHidden, repostHidden, unlikeHidden, unrepostHidden} from '#/horizon/umbrae/writes'
import {deletePrivateSpaceRecord, interactPrivately, isPrivateSpaceRecord} from '#/horizon/umbrae/private-writes'
import {insideInteraction} from '../horizon/private-reading'

import {UMBRAE_READ_ONLY_TEXT, umbraeAvailable} from '../horizon/umbrae'

import type {PostView} from '../types'
import {needAccount} from './guest'
import {freshPost} from './post-fresh'

/*
 * Likes and reposts, shown the moment they're tapped. Each post has a small
 * override over what the server last said: the tap flips it at once, the
 * write runs behind it, and taps that arrive while a write is running are
 * folded into one more write at the end, so the account always ends in the
 * last tapped state. A failed write rolls back to what the server holds.
 *
 * Kryphocron posts are liked and reposted with the same records as public
 * ones; prism indexes them. A hidden post's (Umbrae) like
 * and repost are written into its group, as the shared post mutations do.
 */

type Kind = 'like' | 'repost'

type Override = {
  /** The record URI the server holds, 'pending' while a create runs, or undefined. */
  record: string | undefined
  /** What the viewer last asked for. */
  want: boolean
  /** Count change relative to the post view the feed holds. */
  delta: number
  busy: boolean
}

type PostOverrides = Partial<Record<Kind, Override>>

const state = createRoot(() => {
  const [overrides, setOverrides] = createStore<Record<string, PostOverrides>>({})
  const [error, setError] = createSignal<string>()
  const [said, setSaid] = createSignal<string>()
  return {overrides, setOverrides, error, setError, said, setSaid}
})

export const interactionError = state.error
export const clearInteractionError = () => state.setError(undefined)

/*
 * Messages in the shared message area (toasts from the core code land here too).
 * Every message clears itself after a second, never while the pointer or
 * focus is on it. Screen readers' copy of a confirmation is kept longer, as
 * nothing shows it.
 */
let clearTimer: ReturnType<typeof setTimeout> | undefined
const TOAST_MS = 1_000
const ERROR_MS = 1_000
const SAID_MS = 6_000
let held = false
let sticky = false

function arm() {
  if (clearTimer) clearTimeout(clearTimer)
  clearTimer = undefined
  if (held) return
  clearTimer = setTimeout(() => state.setError(undefined), sticky ? ERROR_MS : TOAST_MS)
}

/**
 * A confirmation of something you can already see happened (copied, saved,
 * hidden): no toast, only read out to screen readers, which may not show
 * the change. Toasts are for what you can act on (View) and for errors.
 */
export const announcement = state.said
let saidTimer: ReturnType<typeof setTimeout> | undefined
export function showMessage(text: string) {
  say(text)
}

function say(text: string) {
  /* Cleared first, so saying the same thing twice is read out twice. */
  state.setSaid(undefined)
  queueMicrotask(() => state.setSaid(text))
  if (saidTimer) clearTimeout(saidTimer)
  saidTimer = setTimeout(() => state.setSaid(undefined), SAID_MS)
}

/** Show an error for a second (longer while the pointer or focus is on it). */
export function showError(text: string) {
  sticky = true
  state.setError(text)
  arm()
  /* The toast is gone in a second; screen readers get the longer-lasting copy. */
  say(text)
}

/** The pointer or focus is on the message (true) or has left it (false): the timer waits meanwhile. */
export function holdToast(on: boolean) {
  held = on
  arm()
}

/** Show a write failure in the shared message area. */
export function reportWriteError(what: string, e: unknown) {
  /* An ended sign-in has its own banner; say it plainly here too. */
  sticky = true
  arm()
  if (e instanceof Error && /session was (deleted|revoked)|TokenRefresh|No refresh token/i.test(`${e.name} ${e.message}`)) {
    state.setError(`Couldn't ${what}: you're signed out. Sign in again from the banner at the top.`)
    return
  }
  const why = e instanceof Error && e.message ? ` ${e.message}` : ''
  state.setError(`Couldn't ${what}.${why}`)
}

function base(post: PostView, kind: Kind) {
  /* A Private account's own likes and reposts are inside it, where the AppView doesn't see them. */
  return (kind === 'like' ? post.viewer?.like : post.viewer?.repost) ?? insideInteraction(post.uri, kind)
}

/** Whether the viewer has liked or reposted, as shown. Reactive. */
export function isOn(post: PostView, kind: Kind): boolean {
  const o = state.overrides[post.uri]?.[kind]
  return o ? o.want : !!base(freshPost(post), kind)
}

/**
 * The count to show: the newest copy's, with the viewer's change on top. The
 * change is measured against that copy (whether it already counts the
 * viewer's like), so a copy fetched after liking isn't counted twice.
 */
export function shownCount(post: PostView, kind: Kind): number {
  const fresh = freshPost(post)
  const n = (kind === 'like' ? fresh.likeCount : fresh.repostCount) ?? 0
  const o = state.overrides[post.uri]?.[kind]
  const change = o ? Number(o.want) - Number(!!base(fresh, kind)) : 0
  return Math.max(0, n + change)
}

function set(uri: string, kind: Kind, fn: (o: Override) => void) {
  state.setOverrides(
    produce((all) => {
      all[uri] ??= {}
      fn(all[uri]![kind]!)
    }),
  )
}

async function sync(client: Client, post: PostView, kind: Kind) {
  const uri = post.uri
  for (;;) {
    const o = state.overrides[uri]?.[kind]
    if (!o || o.busy) return
    /* `o` is a live store proxy: read what's wanted now, before any write changes it. */
    const wanted = o.want
    const record = o.record
    const has = !!record
    if (wanted === has) return
    set(uri, kind, (x) => {
      x.busy = true
    })
    try {
      const hidden = isHiddenDisplay(post.uri)
      if (wanted) {
        const subject = {uri: post.uri as AtUriString, cid: post.cid}
        const made = hidden
          ? kind === 'like'
            ? await likeHidden(client, subject)
            : await repostHidden(client, subject)
          : ((await interactPrivately(client, kind, subject)) ?? (kind === 'like' ? await client.call(like, subject) : await client.call(repost, subject)).uri)
        set(uri, kind, (x) => {
          x.record = made
          x.busy = false
        })
      } else {
        const rec = record as AtUriString
        if (hidden) await (kind === 'like' ? unlikeHidden(client, rec) : unrepostHidden(client, rec))
        else if (isPrivateSpaceRecord(rec)) await deletePrivateSpaceRecord(client, rec)
        else if (kind === 'like') await client.call(deleteLike, rec)
        else await client.call(deleteRepost, rec)
        set(uri, kind, (x) => {
          x.record = undefined
          x.busy = false
        })
      }
    } catch (e) {
      /* Roll the shown state back to what the server holds. */
      set(uri, kind, (x) => {
        x.busy = false
        const had = !!x.record
        if (x.want !== had) x.delta += had ? 1 : -1
        x.want = had
      })
      reportWriteError(wanted ? `${kind} that post` : `undo that ${kind}`, e)
      return
    }
  }
}

/** Flip like or repost on a post, optimistically. */
export function toggle(client: Client, post: PostView, kind: Kind) {
  if (!needAccount()) return
  /* An Umbrae like or repost is written on your own server: read-only until it supports spaces. */
  if (isHiddenDisplay(post.uri) && !umbraeAvailable()) {
    showMessage(UMBRAE_READ_ONLY_TEXT)
    return
  }
  const uri = post.uri
  if (!state.overrides[uri]?.[kind]) {
    state.setOverrides(
      produce((all) => {
        all[uri] ??= {}
        all[uri]![kind] = {record: base(freshPost(post), kind), want: !!base(freshPost(post), kind), delta: 0, busy: false}
      }),
    )
  }
  set(uri, kind, (x) => {
    x.want = !x.want
    x.delta += x.want ? 1 : -1
  })
  void sync(client, post, kind)
}

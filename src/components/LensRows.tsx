import {i18n} from '@lingui/core'
import {BlockingListText} from './BlockingListText'
import {didOfUri} from '../state/blocked-by-list'
import {createRoot, createSignal, createUniqueId, onCleanup, Show} from 'solid-js'

import {getCurrentClients} from '#/horizon/routing/current-clients'
import {type GapInfo} from '#/horizon/thread-lens/adapt'
import {offersAster} from '#/horizon/thread-lens/aster'
import {loadEarlierLensPosts, loadMoreLensReplies, retryLensGaps} from '#/horizon/thread-lens/fetch'
import {BLOCKED_BY_A_LIST, GAP_GENERIC, GAP_TEXT, LOAD_EARLIER, LOAD_MORE_REPLIES, RETRY, ROW_FAILED} from '#/horizon/thread-lens/strings'

import {app} from '../lexicons'

import {useApp} from '../state/api-context'
import {hiddenListAtView} from '../state/umbrae-lists'
import {announceDeck} from '../state/deck'
import {focusAfter} from '../lib/focus'
import type {PostView} from '../types'
import {PostCard} from './PostCard'
import {revealOnePost} from './RevealPanel'
import {canReveal} from '../state/moderate'
import {placeholderButtons} from '../state/reveal-mode'
import {UnblockFromPost} from './UnblockFromPost'

/*
 * Thread Lens rows: a placeholder in a hidden
 * post's place, worded by why it's hidden, with Retry where a retry can
 * help; and the lens's own "Load more replies" and "Load earlier posts",
 * which load into the thread in place. The placeholder never links to the
 * hidden author and does nothing when pressed.
 *
 * Where the account holds the grant and has its switch on, a placeholder
 * of the right kind also offers the server-named action that reads that
 * one post; what comes back shows in the placeholder's place under the
 * server's marker line, with its undo. Nothing of it is kept.
 */
type Qc = Parameters<typeof retryLensGaps>[0]

function useQc(): Qc | undefined {
  const {bridge} = useApp()
  return (bridge.clients as {queryClient?: Qc}).queryClient
}

/*
 * The name of the list a "blocked through a list" placeholder names: from
 * the view when it came with one, your own Umbrae list's name, or read once
 * from the AppView. Undefined while unknown, so the generic wording shows.
 */
const listNames = createRoot(() => {
  const [names, setNames] = createSignal<ReadonlyMap<string, string | null>>(new Map())
  return {names, setNames}
})
const askedLists = new Set<string>()
function listName(gap: GapInfo): string | undefined {
  const fromView = (gap.list as {name?: string} | undefined)?.name
  if (fromView) return fromView
  const uri = gap.listUri
  if (!uri) return undefined
  const mine = hiddenListAtView(uri)
  if (mine) return mine.list.name
  const known = listNames.names().get(uri)
  if (known !== undefined) return known ?? undefined
  const c = getCurrentClients()
  if (c && !askedLists.has(uri)) {
    askedLists.add(uri)
    void c.appviewClient
      .call(app.bsky.graph.getList, {list: uri as never, limit: 1})
      .then(
        (r) => (r as unknown as {list?: {name?: string}}).list?.name ?? null,
        () => null,
      )
      .then((name) => listNames.setNames((m) => new Map(m).set(uri, name)))
  }
  return undefined
}

const textOf = (gap: GapInfo) => {
  if ((gap as {listUri?: string}).listUri) {
    const name = listName(gap)
    return name ? `Blocked by the list “${name}”` : i18n._(BLOCKED_BY_A_LIST)
  }
  const d = (GAP_TEXT as Record<string, Parameters<typeof i18n._>[0] | undefined>)[gap.gap] ?? GAP_GENERIC
  return i18n._(d)
}

export function LensGap(props: {gap: GapInfo; queueId?: string; anchor?: boolean}) {
  const {bridge} = useApp()
  const qc = useQc()
  /*
   * Reveal (Cairn-Mod), for holders of the moderation service's reveal
   * role: this one post in the placeholder's place, read-only, with its
   * undo; the lens keeps the thread.
   */
  const offersMod = () => !!placeholderButtons() && offersAster(props.gap.uri, props.gap.gap)
  /* Whose words: the Reveal whose Buttons are on (kept from the last one, so an undo still has its name). */
  const words = () => placeholderButtons()?.words ?? {action: 'Reveal', undo: 'Hide', marker: 'Revealed'}
  const [mod, setMod] = createSignal<{status: 'idle' | 'loading' | 'error'} | {status: 'done'; view?: PostView}>({status: 'idle'})
  let modBtn: HTMLButtonElement | undefined
  let modUndo: HTMLButtonElement | undefined
  const runMod = () => {
    if (mod().status === 'loading') return
    setMod({status: 'loading'})
    const hadFocus = document.activeElement === modBtn
    void revealOnePost(bridge.clients.pdsClient, props.gap.uri).then(
      (view) => {
        setMod({status: 'done', view})
        if (!view) announceDeck('Still unavailable')
        else if (hadFocus) focusAfter(() => modUndo)
      },
      () => {
        setMod({status: 'error'})
        announceDeck(i18n._(ROW_FAILED))
      },
    )
  }
  const modShown = () => {
    const m = mod()
    return m.status === 'done' ? m.view : undefined
  }
  /* Each row is named by its own words (once), not a copy of them. */
  const gid = createUniqueId()
  return (
    <Show
      when={modShown()}
      fallback={
        <div class="post post-hidden lens-gap" classList={{anchor: !!props.anchor}} role="group" aria-labelledby={`${gid}-t`}>
          <span id={`${gid}-t`}>
            {/* Blocked by them (or not known which way): which block list it is, when it's one they subscribe to that you're on. */}
            <Show when={props.gap.gap === 'blocking-you' || props.gap.gap === 'block-state-unknown'} fallback={textOf(props.gap)}>
              <BlockingListText did={didOfUri(props.gap.uri)} fallback={textOf(props.gap)} what="post" />
            </Show>
          </span>
          <span class="lens-gap-actions">
            <Show when={mod().status === 'error' || (mod().status === 'done' && !modShown())}>
              <span class="muted">{mod().status === 'error' ? i18n._(ROW_FAILED) : 'Still unavailable'}</span>
            </Show>
            <Show when={props.gap.retryable && qc}>
              <button type="button" class="btn" onClick={() => retryLensGaps(qc!, props.queueId, {uri: props.gap.uri})}>
                {i18n._(RETRY)}
              </button>
            </Show>
            {/* Blocked by you (not through a list): undo it here. */}
            <Show when={props.gap.gap === 'blocked-by-you' && !(props.gap as {listUri?: string}).listUri}>
              <UnblockFromPost did={didOfUri(props.gap.uri)} />
            </Show>
            <Show when={offersMod()}>
              <button type="button" class="btn reveal-mod-btn" ref={modBtn} aria-disabled={mod().status === 'loading'} aria-busy={mod().status === 'loading'} onClick={runMod}>
                {words().action}
              </button>
            </Show>
          </span>
        </div>
      }
    >
      {(view) => (
        <div class="lens-shown">
          {/* The placeholder's bar, now saying what this is, with the undo where the action was. */}
          <div class="post post-hidden lens-gap lens-marker" role="group" aria-label={words().marker}>
            <span>{words().marker}. Read-only.</span>
            <span class="lens-gap-actions">
              <button
                type="button"
                class="btn"
                ref={modUndo}
                onClick={() => {
                  setMod({status: 'idle'})
                  focusAfter(() => modBtn)
                }}
              >
                {words().undo}
              </button>
            </span>
          </div>
          <PostCard post={view()} variant={props.anchor ? 'focus' : 'reply'} lookOnly={placeholderButtons()?.moderation === false ? "You can’t interact with this post." : "Shown for moderation (Reveal). You can’t interact with it here."} />
        </div>
      )}
    </Show>
  )
}

/** The lens's own "Load more replies" (under a post) or "Load earlier posts" (above the top one). */
export function LensMore(props: {kind: 'replies' | 'parents'; uri: string; depth: number; below: number; queueId?: string}) {
  const qc = useQc()
  const [busy, setBusy] = createSignal(false)
  const load = () => {
    if (!qc || busy()) return
    setBusy(true)
    const ok =
      props.kind === 'replies'
        ? loadMoreLensReplies(qc, props.queueId, {uri: props.uri, depth: props.depth, below: props.below})
        : loadEarlierLensPosts(qc, props.queueId, {uri: props.uri})
    if (!ok) setBusy(false)
  }
  /*
   * Once what it loads is in, this row goes: if it had focus, focus moves on
   * to the first post that came in (the next row for replies, the top of
   * the parents for earlier posts), not the page body.
   */
  let btn: HTMLButtonElement | undefined
  onCleanup(() => {
    if (!btn || document.activeElement !== btn) return
    const row = btn.closest('li')
    const after = btn.nextElementSibling
    focusAfter([
      () => (props.kind === 'replies' ? row?.nextElementSibling?.querySelector('a.post-name') : after?.querySelector('a.post-name')),
      () => row?.querySelector('a.post-name'),
    ])
  })
  return (
    <button type="button" ref={btn} class="more-replies linklike" aria-disabled={busy()} aria-busy={busy()} onClick={load}>
      {i18n._(props.kind === 'replies' ? LOAD_MORE_REPLIES : LOAD_EARLIER)}
    </button>
  )
}

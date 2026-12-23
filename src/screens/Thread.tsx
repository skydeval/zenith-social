import {A, useParams} from '@solidjs/router'
import {RevealThread} from '../components/RevealPanel'
import {createEffect, createMemo, createResource, createSignal, createUniqueId, For, Match, on, onCleanup, onMount, Show, Switch, useContext, type JSX} from 'solid-js'

import type {QueryClient, QueryKey} from '@tanstack/query-core'
import {gapInfoOf, type LensState} from '#/horizon/thread-lens/adapt'

import {KeyedFor} from '../components/KeyedFor'
import {LensGap, LensMore} from '../components/LensRows'
import {LENS_REFRESH_MS, lensWanted, reselectLens, watchLens} from '../state/thread-lens'
import {ignoringBlocks, prefetchUnblocked} from '../state/reveal-mode'
import {offersAster} from '#/horizon/thread-lens/aster'
import {LocalReplies} from '../components/LocalReplies'
import {PostCard, postNumberOf, type PostNumber} from '../components/PostCard'
import {opNext, opNumbers} from '../lib/op-thread'
import {isLensStub} from '../lib/lens-stub'
import {freshPost} from '../state/post-fresh'
import {displayName, postPath, postUri, privatePostUri} from '../lib/paths'
import {useApp} from '../state/api-context'
import {noteHiddenReplies} from '../state/gates'
import {shareList} from '../lib/keep-same'
import {tidTime} from '../lib/tid'
import {type TreeRails, treeRails} from '../lib/thread-tree'
import {composer, localRepliesTo, READ_AGAIN_AFTER_SEND_MS} from '../state/reply'
import {forgetThread, heldLensAnswer, lateBranches, threadsReread, loadLensThread, loadOtherReplies, loadThread, threadParams, threadReadKey, type ThreadAnswer, type ThreadItem} from '../state/threads'
import type {PostView} from '../types'
import {LayerSettled, useColumnRefresher, useScrollRoot} from '../state/scroll-root'
import {setScreenTitle} from '../state/titles'
import {accountLabel} from '../state/handles'
import {handlesIn, replyPlace} from '../lib/reply-place'
import {focusAfter} from '../lib/focus'
import {usePinnedAnchor} from '../state/pin-anchor'
import {yourRepliesFirst} from '../lib/your-replies-first'
import {blockedItemText, theyBlockOnly} from '../lib/blocked-text'
import {BlockingListText} from '../components/BlockingListText'

/*
 * A thread: parents above, the post, then replies in your
 * sort. Linear view shows each reply with its own chain below it; tree view
 * indents replies by depth. A reply with more below it says so by its reply
 * count (open it to see them). Replies the author hid or you muted wait behind "Show more
 * replies".
 */
/* How often a shown thread checks for new replies. */
const REFRESH_MS = 20_000

/* Tree view indents this many levels at most. */
const MAX_TREE_DEPTH = 7

/* Thread Lens's rendered depth bound: 10 in linear view, 6 in tree view on a wide window. */
const renderedBelow = (view: 'tree' | 'linear') => (view === 'linear' ? 10 : 6)

type PostItem = ThreadItem & {value: Extract<ThreadItem['value'], {post: PostView}>}
const isPost = (i: ThreadItem): i is PostItem => i.value.$type === 'app.bsky.unspecced.defs#threadItemPost'

/** `uri` is a post `did` wrote in the last two minutes. */
function justWrittenBy(uri: string, did: string | undefined): boolean {
  const m = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(uri)
  if (!m || !did || m[1] !== did) return false
  const at = tidTime(m[2]!)
  return at !== undefined && Date.now() - at < 120_000
}

function Missing(props: {item: ThreadItem}) {
  const text = () => {
    switch (props.item.value.$type) {
      case 'app.bsky.unspecced.defs#threadItemBlocked':
        return blockedItemText(props.item.value)
      case 'app.bsky.unspecced.defs#threadItemNoUnauthenticated':
        return 'This post is only visible to signed-in users.'
      default:
        return 'This post was deleted.'
    }
  }
  return (
    <div class="post post-hidden">
      {/* Blocked only by them: which block list it is, when it's one they subscribe to. */}
      <Show when={theyBlockOnly(props.item.value)} fallback={text()}>
        {(did) => <BlockingListText did={did()} fallback={text()} what="post" />}
      </Show>
      {/* Reveal (Cairn-Mod): a blocked post's thread, for holders of the moderation service's reveal role. */}
      <Show when={props.item.value.$type === 'app.bsky.unspecced.defs#threadItemBlocked'}>
        <RevealThread uri={props.item.uri} />
      </Show>
    </div>
  )
}

/** A thread's Thread Lens state, when it came through the lens: its markers and its queue. */
type Lens = {state?: LensState; queueId?: string; below: number}

/** `linked`: in linear view, the next reply answers this one, so a line runs from this avatar down to it. */
function Reply(props: {item: ThreadItem; tree: boolean; note?: string; lens?: Lens; linked?: boolean; fromAbove?: boolean; rails?: TreeRails; parentHandle?: (uri: string | undefined) => string | undefined; number?: PostNumber}) {
  const depth = () => Math.max(0, props.item.depth - 1)
  /* Thread Lens: the lens's own row for more replies under this post. */
  return (
    <li class="thread-reply" style={props.tree ? {'--indent': String(props.rails?.indent ?? 0)} : undefined} classList={{tree: props.tree, chained: !props.tree && depth() > 0}}>
      {/* Tree view: the branch lines into this reply, and past it for the levels still going (lib/thread-tree.ts). */}
      <Show when={props.tree && props.rails}>
        {(r) => (
          <>
            <For each={r().pass}>{(on, k) => <Show when={on}><span class="tree-pass" aria-hidden="true" style={{'--at': String(k())}} /></Show>}</For>
            <Show when={r().elbow}>
              {(e) => (
                <>
                  <span class="tree-elbow" aria-hidden="true" style={{'--at': String(r().indent - 1)}} />
                  {/* More replies to the same post below this one: the line carries on down. */}
                  <Show when={e() === 'tee'}>
                    <span class="tree-pass below" aria-hidden="true" style={{'--at': String(r().indent - 1)}} />
                  </Show>
                </>
              )}
            </Show>
          </>
        )}
      </Show>
      <Show when={isPost(props.item) && (props.item as PostItem)} fallback={<Missing item={props.item} />}>
        {(it) => (
          <>
            <Show when={props.note}>
              <p class="reply-note muted">{props.note}</p>
            </Show>
            <Show
              when={gapInfoOf(it().value.post)}
              fallback={
                <RealPost post={it().value.post}>
                  {(post) => <PostCard post={post()} variant="reply" linked={props.linked} fromAbove={props.fromAbove} srContext={replyPlace(post(), props.item.depth, props.parentHandle)} postNumber={props.number ?? postNumberOf(it().value)} />}
                </RealPost>
              }
            >
              {(gap) => <LensGap gap={gap()} queueId={props.lens?.queueId} />}
            </Show>
            {/* No "N more replies" or "Load more replies" under a reply: the reply count beside the post says it, and opening the post shows them. */}
          </>
        )}
      </Show>
    </li>
  )
}

/** `uri`: the post to show, when it's in a column rather than at the address. */
/*
 * A post as the thread shows it. A Thread Lens stand-in that wasn't
 * recognised as a gap (a refreshed copy) shows the last real copy of that post
 * instead, or a plain "not available" row: never a blank post by
 * handle.invalid dated 1970.
 */
/* `children` gets the post as an accessor, so a refreshed copy (new counts, new text) reaches the card. */
function RealPost(props: {post: PostView; children: (post: () => PostView) => JSX.Element}) {
  const shown = () => {
    if (!isLensStub(props.post)) return props.post
    const kept = freshPost(props.post)
    return isLensStub(kept) ? undefined : kept
  }
  return (
    <Show when={shown()} fallback={<div class="post post-hidden">This post isn’t available right now.</div>}>
      {(p) => props.children(p)}
    </Show>
  )
}

/** A reply inside a Private account, from its link (`/profile/<owner>/spost/<author>/<rkey>`). */
export function SpacePostThread() {
  const params = useParams<{actor: string; author: string; rkey: string}>()
  return <Thread uri={privatePostUri(decodeURIComponent(params.actor), decodeURIComponent(params.author), decodeURIComponent(params.rkey))} />
}

/* A Thread Lens placeholder is known by its identity: rows sharing keeps it as sent, never a copy. */
const isPlaceholder = (v: unknown) => typeof v === 'object' && v !== null && (v as {cid?: unknown}).cid === '' && !!gapInfoOf(v as never)

export function Thread(props: {uri?: string}) {
  const params = useParams<{actor: string; rkey: string}>()
  const {bridge} = useApp()
  const uri = () => props.uri ?? postUri(decodeURIComponent(params.actor), decodeURIComponent(params.rkey))
  const key = () => threadReadKey(bridge, uri())
  /*
   * While it's shown, the thread is read again every so often, so new
   * replies come in. What came back unchanged keeps its rows; only new
   * replies and changed counts show up, with nothing reloading.
   */
  /* A fresh answer against the shown one: every row that didn't change keeps its object, so it isn't drawn again. */
  const keepRows = (prev: ThreadAnswer | undefined, next: ThreadAnswer): ThreadAnswer =>
    prev ? {...next, thread: shareList(prev.thread, next.thread, (i) => i.uri, isPlaceholder)} : next
  /* When the open came from a held lens answer: when that was read (0 otherwise). */
  let heldAt = 0
  const [thread, {mutate}] = createResource(key, async () => {
    heldAt = 0
    /* The lens already holds this thread: shown at once, with no ordinary read of it as well. */
    const held = heldLensAnswer(bridge, uri())
    if (held) {
      heldAt = held.at
      return held.answer
    }
    /*
     * The lens is on for it: read through the lens alone (it's as quick, and
     * falls back to the ordinary read itself when prism can't answer), not
     * the ordinary thread first and the lens after it.
     */
    if (lensWanted(bridge.clients.did, uri())) {
      const viaLens = await loadLensThread(bridge, uri()).catch(() => undefined)
      if (viaLens) {
        heldAt = Date.now()
        return viaLens
      }
    }
    try {
      return await loadThread(bridge, uri())
    } catch (e) {
      /* A post only Thread Lens can read: wait for the lens. */
      const viaLens = await loadLensThread(bridge, uri()).catch(() => undefined)
      if (viaLens) return viaLens
      throw e
    }
  })

  /*
   * Thread Lens: the ordinary thread shows first; the lens answer swaps in
   * when it arrives, and the lens's load more, retry and the counts it fills
   * in later redraw it (state/thread-lens.ts batches and bounds those).
   */
  const qc = (bridge.clients as {queryClient?: QueryClient}).queryClient
  const lensOn = createMemo(() => lensWanted(bridge.clients.did, uri()))
  let lensOff = false
  let lensRead = 0
  let watched: string | undefined
  let stopWatch = () => {}
  onCleanup(() => stopWatch())
  const backToStock = async () => {
    stopWatch()
    watched = undefined
    forgetThread(uri())
    try {
      const next = await loadThread(bridge, uri())
      mutate(keepRows(thread(), next))
    } catch {
      /* The lens answer stays until the next read. */
    }
  }
  const watch = (lk: QueryKey | undefined) => {
    if (!lk || !qc) return
    const id = JSON.stringify(lk)
    if (id === watched) return
    stopWatch()
    watched = id
    stopWatch = watchLens(
      qc,
      lk,
      () => {
        const next = reselectLens<ThreadAnswer>(qc, lk)
        if (next && !lensOff) mutate(keepRows(thread(), next))
      },
      () => {
        lensOff = true
        void backToStock()
      },
    )
  }
  const applyLens = async (fresh: boolean | 'held') => {
    const k = key()
    /* A held answer shown again keeps the refresh on its schedule, so an old one is read again soon. */
    if (fresh !== 'held') lensRead = Date.now()
    try {
      const next = await loadLensThread(bridge, uri(), fresh)
      if (!next || k !== key() || lensOff || !lensOn()) return
      mutate(keepRows(thread(), next))
      watch(next.lensKey)
      /* A block placeholder here: a Reveal holder's unblocked read is made ahead, so switching on is instant. */
      if (!ignoringBlocks() && next.thread.some((i) => {
        const g = (i.value as {post?: PostView}).post && gapInfoOf((i.value as {post: PostView}).post)
        return !!g && offersAster(g.uri, g.gap)
      })) prefetchUnblocked(uri())
    } catch (e) {
      console.warn('thread lens: fell back', e)
    }
  }
  createEffect(on(key, () => {
    lensOff = false
    lensRead = 0
  }))
  /* Opened from a held lens answer: it counts as read when it was, and one over a minute old is read again now. */
  createEffect(
    on([key, () => !!thread() && !thread.loading] as const, ([, ready]) => {
      if (!ready || !heldAt || !thread()?.lensKey) return
      const at = heldAt
      heldAt = 0
      lensRead = at
      watch(thread()!.lensKey)
      if (Date.now() - at >= LENS_REFRESH_MS) void applyLens(true)
    }),
  )
  /*
   * Either Reveal switched on or off: the lens answer for the other way is
   * swapped in where the thread stands (at once when it was read in the last
   * minute), with no reload.
   */
  createEffect(
    on(
      ignoringBlocks,
      () => {
        if (!lensOn() || !thread() || thread.loading) return
        lensOff = false
        void applyLens('held')
      },
      {defer: true},
    ),
  )
  createEffect(
    on([key, lensOn, () => !!thread() && !thread.loading] as const, ([, on, ready]) => {
      if (!ready) return
      if (!on) {
        if (thread()?.lensKey) void backToStock()
        return
      }
      if (!lensOff && !thread()?.lensKey) void applyLens(false)
    }),
  )

  /*
   * While it's shown, the thread is read again every so often, so new
   * replies come in. What came back unchanged keeps its rows; only new
   * replies and changed counts show up, with nothing reloading. A lens
   * thread is read again at most once a minute.
   */
  let refreshing: Promise<void> | undefined
  const refresh = async (force = false): Promise<void> => {
    /* A read already going: a press (force) waits for it, then reads again, so it's never dropped. */
    if (refreshing) {
      if (!force) return
      await refreshing.catch(() => {})
      return refresh(true)
    }
    const shown = thread()
    if (!shown || (!force && document.visibilityState !== 'visible')) return
    let done!: () => void
    refreshing = new Promise<void>((r) => (done = r))
    const k = key()
    try {
      if (shown.lensKey && lensOn() && !lensOff) {
        if (force || Date.now() - lensRead >= LENS_REFRESH_MS) await applyLens(true)
        return
      }
      forgetThread(uri())
      const next = await loadThread(bridge, uri())
      if (k === key() && !thread.loading) mutate(keepRows(thread(), next))
    } catch {
      /* Try again next time. */
    } finally {
      refreshing = undefined
      done()
    }
  }
  const timer = setInterval(() => void refresh(), REFRESH_MS)
  onCleanup(() => clearInterval(timer))
  /* The column's refresh button: read the thread again now. */
  const [refreshBusy, setRefreshBusy] = createSignal(false)
  useColumnRefresher({
    run: () => {
      if (refreshBusy()) return
      setRefreshBusy(true)
      void refresh(true).finally(() => setRefreshBusy(false))
    },
    busy: refreshBusy,
  })
  /* Read again at once when the labelers change (their labels come with the posts). */
  createEffect(on(threadsReread, () => void refresh(true), {defer: true}))
    /* Umbrae replies that came after the ordinary thread was shown (a lens answer brings its own). */
  createEffect(
    on(
      lateBranches,
      (late) => {
        const shown = thread()
        if (late && late.uri === uri() && shown && !shown.lensKey && !thread.loading) mutate(keepRows(shown, late.answer))
      },
      {defer: true},
    ),
  )
  /*
   * A reply was just sent: read the thread again now, and again shortly,
   * while the server catches up. Each of these is a real read (a lens thread
   * too, not its held answer), and they stop once every reply sent into this
   * thread is in it; one still missing is asked for every 5 s, for up to two
   * minutes, so its stand-in never stays.
   */
  const soon: ReturnType<typeof setTimeout>[] = []
  const sentStillMissing = () =>
    composer.local.some((r) => !!r.uri && items().some((i) => i.uri === r.parentUri) && !found(r.uri))
  createEffect(
    on(
      composer.sent,
      () => {
        void refresh()
        const steps = [...READ_AGAIN_AFTER_SEND_MS]
        for (let ms = (steps[steps.length - 1] ?? 0) + 5000; ms <= 120_000; ms += 5000) steps.push(ms)
        soon.push(...steps.map((ms) => setTimeout(() => sentStillMissing() && void refresh(true), ms)))
      },
      {defer: true},
    ),
  )
  onCleanup(() => soon.forEach(clearTimeout))
  const onVisible = () => document.visibilityState === 'visible' && void refresh()
  document.addEventListener('visibilitychange', onVisible)
  onCleanup(() => document.removeEventListener('visibilitychange', onVisible))
  const [others, setOthers] = createSignal<ThreadItem[]>()
  const [loadingOthers, setLoadingOthers] = createSignal(false)
  const [othersError, setOthersError] = createSignal<string>()
  let focus: HTMLDivElement | undefined
  let othersTitle: HTMLHeadingElement | undefined
  const othersTitleId = createUniqueId()

  const items = () => (thread.error ? [] : (thread()?.thread ?? []))
  const lens = (): Lens | undefined => (thread()?.lensState ? {state: thread()!.lensState, queueId: thread()!.queueId, below: renderedBelow(threadParams().view)} : undefined)
  /* Replies the thread's author hid for everyone, for the post menu's Show reply for everyone. */
  const noteHidden = (list: ThreadItem[]) =>
    noteHiddenReplies(list.filter((i) => isPost(i) && (i as PostItem).value.hiddenByThreadgate).map((i) => (i as PostItem).value.post.uri))
  createEffect(() => noteHidden(items()))
  const anchor = createMemo(() => items().find((i) => i.depth === 0))
  /*
   * Your own post, just sent, that the AppView hasn't taken in yet: it reads
   * as not found for a moment. Say Loading and ask again every 1.5 s until it
   * comes (for up to two minutes after it was written), never "deleted".
   */
  const awaitingOwn = createMemo(() => {
    const a = anchor()
    return !!a && !isPost(a) && a.value.$type === 'app.bsky.unspecced.defs#threadItemNotFound' && justWrittenBy(uri(), bridge.clients.did)
  })
  createEffect(() => {
    if (!awaitingOwn()) return
    const timer = setInterval(() => {
      forgetThread(uri())
      void loadThread(bridge, uri()).then(
        (next) => mutate(keepRows(thread(), next)),
        () => {},
      )
    }, 1500)
    onCleanup(() => clearInterval(timer))
  })
  const parents = () => items().filter((i) => i.depth < 0)
  /*
   * Replies you sent to the main post show under it, joined to it (LocalReplies), so they're left out below.
   * Only those: one sent further down the thread (and every later post of a thread you sent) stays in its place.
   */
  const shownUnderMain = () => {
    const a = anchor()
    return new Set(a && isPost(a) ? localRepliesTo(a.value.post.uri).flatMap((r) => (r.uri ? [r.uri] : [])) : [])
  }
  /* While the column slides this thread in, the posts around the main one wait (they'd interrupt the slide). */
  const settled = useContext(LayerSettled)
  /* Your replies (and the branches holding them) first, so yours is easy to find again. */
  const replies = () => {
    const mine = shownUnderMain()
    return yourRepliesFirst(
      items().filter((i) => i.depth > 0 && !mine.has(i.uri)),
      bridge.clients.did,
    )
  }
  /* The thread's own posts numbered 1/N (counted here when the answer doesn't number them, as Thread Lens's doesn't). */
  const numbers = createMemo(() => opNumbers(items() as never))
  /*
   * A line joins the main post to the reply right below it, as one joins a
   * parent to the main post: when that's its author carrying on, or its only
   * reply (one conversation then reads the same whichever post is opened).
   */
  const focusNext = createMemo(() => {
    const a = anchor()
    if (!a || threadParams().view === 'tree') return undefined
    const first = replies()[0]
    if (!first || first.depth !== 1) return undefined
    const next = opNext(items() as never, a.uri)
    if (next) return first.uri === next ? next : undefined
    return replies().filter((r) => r.depth === 1).length === 1 ? first.uri : undefined
  })
  /* Tree view: each reply's branch lines (depths capped, as the indent is). */
  const rails = createMemo(() => {
    const list = replies()
    const r = treeRails(list.map((x) => Math.min(x.depth, MAX_TREE_DEPTH)))
    return new Map(list.map((x, i) => [x.uri, r[i]!]))
  })
  /* The replies whose next reply answers them: a line runs down from their avatar to it (in tree view, into its branch). */
  const chained = createMemo(() => {
    const list = replies()
    const out = new Set<string>()
    list.forEach((r, i) => {
      if (list[i + 1] && list[i + 1]!.depth === r.depth + 1) out.add(r.uri)
    })
    return out
  })
  /* The replies a line comes down to: each one right after a reply in `chained`. */
  const continued = createMemo(() => {
    const list = replies()
    return new Set(list.filter((_, i) => i > 0 && chained().has(list[i - 1]!.uri)).map((r) => r.uri))
  })
  const found = (u: string) => {
    const i = items().find((x) => x.uri === u)
    return i && isPost(i) ? i.value.post : undefined
  }
  const tree = () => threadParams().view === 'tree'
  /* Who each reply answers, for its place said to screen readers. */
  const handleOf = createMemo(() => handlesIn([...items(), ...(others() ?? [])].filter(isPost).map((i) => (i as PostItem).value.post)))
  /*
   * Linear view with every branch read (on a phone): a reply that answers a
   * post further up, not the one just above it, says whom it answers, as the
   * line from above doesn't lead to it.
   */
  const branchNotes = createMemo(() => {
    const out = new Map<string, string>()
    if (tree()) return out
    const list = replies()
    const who = handleOf()
    list.forEach((r, i) => {
      if (r.depth < 2 || !isPost(r)) return
      const parent = ((r as PostItem).value.post.record as {reply?: {parent?: {uri?: string}}}).reply?.parent?.uri
      if (!parent || list[i - 1]?.uri === parent) return
      const h = who(parent)
      out.set(r.uri, h ? `Replying to @${h}` : 'Replying to an earlier reply')
    })
    return out
  })

  const scroll = useScrollRoot()
  onMount(() => scroll.scrollTo(0))

  createEffect(() => {
    uri()
    setOthers(undefined)
  })

  /* Bring the focused post into view under its parents, and set the tab title: once per post, not at each refresh. */
  const anchorUri = createMemo(() => {
    const a = anchor()
    return a && isPost(a) ? a.value.post.uri : undefined
  })
  /* Opened at a post: it's kept at the top while the posts above it come in (state/pin-anchor). */
  const pinned = usePinnedAnchor(() => scroll.root() ?? undefined, () => focus, () => parents().length > 0)
  createEffect(
    on(anchorUri, (u) => {
      const a = anchor()
      if (!u || !a || !isPost(a)) return
      pinned.start()
    }),
  )
  /* The tab title: the author's handle, looked up from their account when the answer only says "handle.invalid". */
  const titleText = createMemo(() => {
    const a = anchor()
    return a && isPost(a) ? `Post by ${accountLabel(a.value.post.author.did, a.value.post.author.handle)}` : undefined
  })
  createEffect(on(titleText, (t) => t && setScreenTitle(t)))
  createEffect(on([settled, () => parents().length], () => pinned.pin(), {defer: true}))
  const watchAncestors = (el: HTMLOListElement) => pinned.watch(el)

  const showOthers = async () => {
    setLoadingOthers(true)
    setOthersError(undefined)
    try {
      const more = await loadOtherReplies(bridge, uri())
      noteHidden(more)
      setOthers(more)
      /* The button is gone: on to the replies it brought. */
      focusAfter(() => othersTitle)
    } catch (e) {
      setOthersError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoadingOthers(false)
    }
  }
  const otherNote = (i: ThreadItem) => {
    if (!isPost(i)) return undefined
    if (i.value.hiddenByThreadgate) return 'Hidden by the thread author'
    if (i.value.mutedByViewer) return 'From someone you muted'
    return undefined
  }

  return (
    <section aria-label="Thread">
      <Switch>
        <Match when={thread.error}>
          <div class="notice" role="alert">
            <span>Couldn't load this thread.</span>
          </div>
        </Match>
        <Match when={thread.loading && !thread()}>
          <p class="muted pad">Loading…</p>
        </Match>
        <Match when={anchor()}>
          {(a) => (
            <Show when={isPost(a()) && (a() as PostItem)} fallback={awaitingOwn() ? <p class="muted pad">Loading…</p> : <Missing item={a()} />}>
              {(main) => (
                <>
                  <Show
                    when={lens()?.state?.markers.get(parents()[0]?.uri ?? '')?.kind === 'parents'}
                    fallback={
                      <Show when={(parents()[0] && isPost(parents()[0]!) && (parents()[0] as PostItem).value.moreParents) || false}>
                        <A class="more-replies" href={postPath((parents()[0] as PostItem).value.post.uri)}>
                          Show earlier posts
                        </A>
                      </Show>
                    }
                  >
                    <LensMore kind="parents" uri={parents()[0]!.uri} depth={parents()[0]!.depth} below={lens()!.below} queueId={lens()?.queueId} />
                  </Show>
                  <ol class="ancestors" ref={watchAncestors}>
                    <KeyedFor each={settled() ? parents() : []} by={(p) => p.uri}>
                      {(p) => (
                        <li>
                          <Show when={isPost(p()) && (p() as PostItem)} fallback={<Missing item={p()} />}>
                            {(pp) => (
                              <Show when={gapInfoOf(pp().value.post)} fallback={<RealPost post={pp().value.post}>{(post) => <PostCard post={post()} variant="parent" linked fromAbove={p().uri !== parents()[0]?.uri} postNumber={numbers().get(pp().uri) ?? postNumberOf(pp().value)} />}</RealPost>}>
                                {(gap) => <LensGap gap={gap()} queueId={lens()?.queueId} />}
                              </Show>
                            )}
                          </Show>
                        </li>
                      )}
                    </KeyedFor>
                  </ol>
                  <div ref={focus} class="focus-anchor" classList={{chain: localRepliesTo(main().value.post.uri).length > 0}}>
                    <h2 class="sr">Post</h2>
                    <Show when={gapInfoOf(main().value.post)} fallback={<RealPost post={main().value.post}>{(post) => <PostCard post={post()} variant="focus" fromAbove={parents().length > 0} linked={!!focusNext()} postNumber={numbers().get(main().uri) ?? postNumberOf(main().value)} />}</RealPost>}>
                      {(gap) => <LensGap gap={gap()} queueId={lens()?.queueId} anchor />}
                    </Show>
                    <h2 class="sr">Replies</h2>
                    <LocalReplies parentUri={main().value.post.uri} found={found} />
                  </div>
                  <ol class="replies" classList={{'tree-view': tree()}}>
                    <KeyedFor each={settled() ? replies() : []} by={(r) => r.uri}>
                      {(r) => <Reply item={r()} tree={tree()} note={branchNotes().get(r().uri)} lens={lens()} linked={chained().has(r().uri)} fromAbove={!tree() && (continued().has(r().uri) || r().uri === focusNext())} number={numbers().get(r().uri)} rails={tree() ? rails().get(r().uri) : undefined} parentHandle={handleOf()} />}
                    </KeyedFor>
                  </ol>
                  <Show when={thread()?.hasOtherReplies && !others()}>
                    <div class="feed-end">
                      <button type="button" class="btn" aria-disabled={loadingOthers()} aria-busy={loadingOthers()} onClick={() => !loadingOthers() && void showOthers()}>
                        {loadingOthers() ? 'Loading…' : 'Show more replies'}
                      </button>
                      <Show when={othersError()}>
                        <p class="setting-error-inline" role="alert">
                          Couldn't load: {othersError()}
                        </p>
                      </Show>
                    </div>
                  </Show>
                  <Show when={others()?.length}>
                    <h2 class="sr" id={othersTitleId} ref={othersTitle}>Other replies</h2>
                    <ol class="replies other-replies" aria-labelledby={othersTitleId} classList={{'tree-view': tree()}}>
                      <For each={others()?.filter((r) => !shownUnderMain().has(r.uri))}>{(r) => <Reply item={r} tree={tree()} note={otherNote(r)} parentHandle={handleOf()} />}</For>
                    </ol>
                  </Show>
                </>
              )}
            </Show>
          )}
        </Match>
      </Switch>
    </section>
  )
}

import {useParams} from '@solidjs/router'
import {usePinnedAnchor} from '../state/pin-anchor'
import {yourRepliesFirst} from '../lib/your-replies-first'
import {blockedItemText, theyBlockOnly} from '../lib/blocked-text'
import {BlockingListText} from '../components/BlockingListText'
import {createEffect, createMemo, createResource, createSignal, Match, on, onCleanup, onMount, Show, Switch} from 'solid-js'

import {fetchPrivateThreadV2} from '#/horizon/private/thread/fetch'
import {PP_COLLECTION} from '#/horizon/private/uri'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {findShownHiddenPost, rememberShownHiddenPost, shownHiddenPostByUri} from '#/horizon/umbrae/facts'
import {findHiddenPostByLink} from '#/horizon/umbrae/post-link'

import {KeyedFor} from '../components/KeyedFor'
import {LocalReplies, SentStandIn} from '../components/LocalReplies'
import {PostCard} from '../components/PostCard'
import {share} from '../lib/keep-same'
import {tidTime} from '../lib/tid'
import {displayName, isHidden} from '../lib/paths'
import {authorAndKey, composer, localRepliesTo, localReplyUris, READ_AGAIN_AFTER_SEND_MS, sentRecently, sentReply} from '../state/reply'
import type {PostView} from '../types'
import {useColumnRefresher, useScrollRoot} from '../state/scroll-root'
import {handlesIn, replyPlace} from '../lib/reply-place'
import {setScreenTitle} from '../state/titles'
import {fetchHiddenThread, fetchKryphocronThread, lateBranches, threadsReread, loadHiddenThread, loadKryphocronThread, rememberHiddenThread, rememberKryphocronThread} from '../state/threads'

/*
 * A kryphocron thread, read through the shared thread fetch, or a hidden
 * post's thread (Umbrae, `hidden`), read through the shared code's
 * fetchHiddenThreadV2. Both answer in getPostThreadV2's flat shape: parents
 * with negative depths, the opened post at 0, then replies depth-first.
 */
const BELOW = 6
const MAX_INDENT = 5
/* How often a shown thread checks for new replies. */
const REFRESH_MS = 20_000

type V2Item = {uri: string; depth: number; value: {$type: string; post?: PostView}}

function isPost(item: V2Item): item is V2Item & {value: {post: PostView}} {
  return item.value.$type.endsWith('#threadItemPost') && !!item.value.post
}

function Unavailable(props: {item: V2Item; waiting?: boolean}) {
  const text = () => {
    const t = props.item.value.$type
    /* Above a post you just wrote: the server hasn't caught up with it yet, so it's still coming, not gone. */
    if (props.waiting && t.endsWith('#threadItemNotFound')) return 'Loading the post this answers…'
    if (t.endsWith('#threadItemBlocked')) return blockedItemText(props.item.value)
    if (t.endsWith('#threadItemNoUnauthenticated')) return 'This post is only shown to signed-in readers.'
    return 'This post was deleted or is not available to you.'
  }
  return (
    <div class="post post-hidden">
      {/* Blocked only by them: which block list it is, when it's one they subscribe to. */}
      <Show when={props.item.value.$type.endsWith('#threadItemBlocked') && theyBlockOnly(props.item.value)} fallback={text()}>
        {(did) => <BlockingListText did={did()} fallback={text()} what="post" />}
      </Show>
    </div>
  )
}

/**
 * A hidden post's address from its link (`/profile/<author>/hpost/<rkey>`),
 * which never names the post's group: the post shown this session, or else
 * prism's answer for the reader's groups. Undefined when the reader can't
 * see it.
 */
async function hiddenAnchor(actor: string, rkey: string): Promise<string | undefined> {
  const shown = findShownHiddenPost(actor, rkey)
  if (shown) return shown.uri
  const clients = getCurrentClients()
  if (!actor.startsWith('did:')) return undefined
  /* Signed in but not restored yet (a reload): too early to say, so it's asked again. */
  if (!clients) throw new Error('Not ready yet')
  /* Not found is undefined; the server failing (or refusing for now) throws, which isn't "deleted". */
  return (await findHiddenPostByLink(clients.pdsClient, actor, rkey))?.uri
}

/**
 * `uri`: the post to show, when it's in a column rather than at the address.
 * `hidden`: a hidden post's thread (Umbrae) rather than a kryphocron one.
 */
export function KryphocronThread(props: {uri?: string; hidden?: boolean}) {
  const params = useParams<{actor: string; rkey: string}>()
  const [linked, {refetch: refetchLinked}] = createResource(
    () => (props.hidden && !props.uri ? ([decodeURIComponent(params.actor), decodeURIComponent(params.rkey)] as const) : undefined),
    ([actor, rkey]) => hiddenAnchor(actor, rkey),
  )
  /* Its address once found; nothing while it's still being looked for or the lookup failed (reading a failed lookup would end the column). */
  const linkedNow = () => (linked.state === 'ready' || linked.state === 'refreshing' ? linked() : undefined)
  /* The last lookup failed (until one gets an answer): said steadily while it's tried again quietly every few seconds. */
  const [lookupFailed, setLookupFailed] = createSignal(false)
  createEffect(() => {
    if (linked.state === 'errored') setLookupFailed(true)
    else if (linked.state === 'ready') setLookupFailed(false)
  })
  createEffect(() => {
    if (linked.state !== 'errored') return
    const again = setTimeout(() => void refetchLinked(), 4000)
    onCleanup(() => clearTimeout(again))
  })
  /*
   * Not found, the first times: on a reload the groups you're in may not be
   * listed yet, so it's looked for again (three more times, 3 s apart) before
   * it's said to be gone.
   */
  const NOT_FOUND_TRIES = 4
  let notFound = 0
  const [gone, setGone] = createSignal(false)
  createEffect(() => {
    if (linked.state !== 'ready' || linked() !== undefined) return
    notFound += 1
    if (notFound >= NOT_FOUND_TRIES) return void setGone(true)
    const again = setTimeout(() => void refetchLinked(), 3000)
    onCleanup(() => clearTimeout(again))
  })
  /*
   * Your own Umbrae or kryphocron post, just sent: prism may not have it (or the post it answers) for a moment.
   * Until two minutes after it was written it reads as Loading, and is
   * asked for again every 1.5 s, never "deleted".
   */
  /* Which post this is: from its address (a column), or its link. */
  const which = () => (props.uri ? authorAndKey(props.uri) : {author: decodeURIComponent(params.actor), rkey: decodeURIComponent(params.rkey)})
  const freshOwn = () => {
    const {author, rkey} = which()
    if (!author || !rkey) return false
    /* Sent from this device just now, from any of your accounts. */
    if (sentRecently(author, rkey)) return true
    const me = getCurrentClients()
    if (!me || (author !== me.did && author !== (me as {handle?: string}).handle)) return false
    const at = tidTime(rkey)
    return at !== undefined && Date.now() - at < 120_000
  }
  /* The reply you just sent, when that's what this is: shown at once from what you wrote. */
  const sentHere = () => {
    const {author, rkey} = which()
    const r = sentReply(author, rkey)
    return r ? {reply: r, author} : undefined
  }
  const anchor = () =>
    props.uri ?? (props.hidden ? linkedNow() : `at://${decodeURIComponent(params.actor)}/${PP_COLLECTION}/${decodeURIComponent(params.rkey)}`)
  const load = (a: string) => (props.hidden ? loadHiddenThread(a) : loadKryphocronThread(a))
  /* Read ahead (hover, or a moment in view) when it can be: then it's there at once. */
  const [thread, {mutate, refetch: refetchThread}] = createResource(anchor, (a) => load(a) as unknown as ReturnType<typeof fetchPrivateThreadV2>)
  /* A thread that failed to load (the server busy or refusing for now) is read again quietly every few seconds. */
  createEffect(() => {
    if (!thread.error) return
    const again = setTimeout(() => void refetchThread(), 4000)
    onCleanup(() => clearTimeout(again))
  })
  /* Read again while shown, so new replies come in; unchanged rows stay as they are. */
  let refreshing = false
  const refresh = async () => {
    const a = anchor()
    if (refreshing || !a || !thread() || thread.loading || document.visibilityState !== 'visible') return
    refreshing = true
    try {
      const next = props.hidden ? await fetchHiddenThread(a) : await fetchKryphocronThread(a, BELOW)
      if (a === anchor() && !thread.loading) {
        mutate(share(thread(), next as never))
        if (props.hidden) rememberHiddenThread(a, next)
        else rememberKryphocronThread(a, next)
      }
    } catch {
      /* Try again next time. */
    } finally {
      refreshing = false
    }
  }
  /* Read past the thread cache (which would give back the first, empty answer for up to a minute), for a post just sent. */
  let freshBusy = false
  const readFresh = async () => {
    const a = anchor()
    if (freshBusy || !a) return
    freshBusy = true
    try {
      const next = props.hidden ? await fetchHiddenThread(a) : await fetchKryphocronThread(a, BELOW)
      if (a !== anchor()) return
      mutate(next as never)
      if (props.hidden) rememberHiddenThread(a, next)
      else rememberKryphocronThread(a, next)
      /* A failed first read stays failed through mutate: read again, from the cache just filled. */
      if (thread.error) void refetchThread()
    } catch {
      /* Asked again on the next tick. */
    } finally {
      freshBusy = false
    }
  }
  /* Its address known: given (a column), read from a kryphocron link (which holds it whole), or found from a hidden post's link. */
  const located = () => !!props.uri || !props.hidden || !!linkedNow()
  const notYet = () => freshOwn() && !linked.loading && (!located() || (!thread.loading && !items().length))
  createEffect(() => {
    if (!notYet()) return
    const again = setInterval(() => {
      if (!located()) void refetchLinked()
      else void readFresh()
    }, 1500)
    onCleanup(() => clearInterval(again))
  })
  /* A post just written whose parent the server doesn't have yet: read again every 1.5 s until it does. */
  const parentMissing = () => freshOwn() && items().some((i) => i.depth < 0 && i.value.$type.endsWith('#threadItemNotFound'))
  createEffect(() => {
    if (!parentMissing()) return
    const again = setInterval(() => void refresh(), 1500)
    onCleanup(() => clearInterval(again))
  })
  const timer = setInterval(() => void refresh(), REFRESH_MS)
  onCleanup(() => clearInterval(timer))
  /* The column's refresh button: read the thread again now. */
  const [refreshBusy, setRefreshBusy] = createSignal(false)
  useColumnRefresher({
    run: () => {
      if (refreshBusy()) return
      setRefreshBusy(true)
      void refresh().finally(() => setRefreshBusy(false))
    },
    busy: refreshBusy,
  })
  /* Read again at once when the labelers change (their labels come with the posts). */
  createEffect(on(threadsReread, () => void refresh(), {defer: true}))
    /* Umbrae replies that came after the thread was shown. */
  createEffect(
    on(
      lateBranches,
      (late) => {
        if (late && !props.hidden && late.uri === anchor() && thread() && !thread.loading) mutate(share(thread(), late.answer as never))
      },
      {defer: true},
    ),
  )
  const soon: ReturnType<typeof setTimeout>[] = []
  createEffect(
    on(
      composer.sent,
      () => {
        void refresh()
        soon.push(...READ_AGAIN_AFTER_SEND_MS.map((ms) => setTimeout(() => void refresh(), ms)))
      },
      {defer: true},
    ),
  )
  onCleanup(() => soon.forEach(clearTimeout))
  const onVisible = () => document.visibilityState === 'visible' && void refresh()
  document.addEventListener('visibilitychange', onVisible)
  onCleanup(() => document.removeEventListener('visibilitychange', onVisible))
  const all = () => (thread.error ? [] : ((thread()?.thread ?? []) as unknown as V2Item[]))
  /* Replies you sent here show under the post, joined to it, so they're left out of the list. */
  /* Your replies (and the branches holding them) first, so yours is easy to find again. */
  const items = () => {
    const mine = localReplyUris()
    const kept = all().filter((i) => i.depth <= 0 || !mine.has(i.uri))
    return [...kept.filter((i) => i.depth <= 0), ...yourRepliesFirst(kept.filter((i) => i.depth > 0), getCurrentClients()?.did)]
  }
  const found = (u: string) => {
    const i = all().find((x) => x.uri === u)
    return i && isPost(i) ? i.value.post : undefined
  }
  /*
   * An Umbrae reply is sent without its address coming back, so once the
   * thread is read again it's found by what it is: yours, answering the same
   * post, with the same words. Then it takes its stand-in's place, as any
   * sent reply does.
   */
  createEffect(
    on(all, (list) => {
      const me = getCurrentClients()?.did
      for (const r of composer.local) {
        if (r.uri || r.status !== 'sent') continue
        const hit = list.find((i) => {
          if (!isPost(i) || composer.local.some((x) => x.uri === i.uri)) return false
          const p = i.value.post
          const rec = p.record as {text?: string; reply?: {parent?: {uri?: string}}}
          return p.author.did === me && rec.reply?.parent?.uri === r.parentUri && (rec.text ?? '').trim() === r.text
        })
        if (hit) composer.setLocal((x) => x.key === r.key, {uri: hit.uri})
      }
    }),
  )
  const main = () => items().find((i) => i.depth === 0)
  /*
   * An Umbrae post this device already has (one just written, or shown in
   * another column) while prism's thread doesn't have it yet: shown at once
   * from that copy, and the thread read again every 1.5 s until it comes.
   */
  const ownCopy = () => {
    if (!props.hidden || items().length) return undefined
    const a = anchor()
    return a ? shownHiddenPostByUri(a) : undefined
  }
  createEffect(() => {
    if (!ownCopy()) return
    const again = setInterval(() => void refetchThread(), 1500)
    onCleanup(() => clearInterval(again))
  })
  /* The Umbrae posts this thread shows, kept for this session: opened in another column, they're there at once. */
  createEffect(
    on(all, (list) => {
      if (!props.hidden) return
      for (const i of list) if (isPost(i) && isHidden(i.value.post.uri)) rememberShownHiddenPost(i.value.post as never)
    }),
  )
  /* Who each reply answers, for its place said to screen readers. */
  const handleOf = createMemo(() => handlesIn(all().filter(isPost).map((i) => i.value.post)))
  let focus: HTMLDivElement | undefined

  const scroll = useScrollRoot()
  onMount(() => scroll.scrollTo(0))

  /* Once per post, not at each refresh. */
  const mainUri = createMemo(() => main()?.uri)
  /* Opened at a post: it's kept at the top while the posts above it (and their pictures) come in. */
  const pinned = usePinnedAnchor(() => scroll.root() ?? undefined, () => focus, () => items().some((i) => i.depth < 0))
  createEffect(on(mainUri, () => {
    const m = main()
    if (!m || !isPost(m)) return
    setScreenTitle(`Post by @${m.value.post.author.handle}`)
    pinned.start()
  }))

  return (
    /* The thread's size changing (what's above the post drawn, pictures in): the post stays in place while it's pinned. */
    <section aria-label={props.hidden ? 'Umbrae thread' : 'Kryphocron thread'} ref={(el) => pinned.watch(el)}>
      <Switch>
        <Match when={ownCopy()}>
          {(p) => (
            <div class="focus-anchor">
              <h2 class="sr">Post</h2>
              <PostCard post={p()} variant="focus" />
            </div>
          )}
        </Match>
        <Match when={notYet()}>
          <Show when={sentHere()} fallback={<p class="muted pad">Loading…</p>}>
            {(s) => (
              <div class="focus-anchor">
                <h2 class="sr">Post</h2>
                <SentStandIn reply={s().reply} author={s().author} />
              </div>
            )}
          </Show>
        </Match>
        <Match when={props.hidden && !props.uri && lookupFailed() && !linkedNow()}>
          <p class="muted pad" role="status">
            Couldn’t reach the server for this post. Trying again…
          </p>
        </Match>
        <Match when={props.hidden && !props.uri && (linked.loading || (!linkedNow() && !gone()))}>
          <p class="muted pad">Looking for this post…</p>
        </Match>
        <Match when={props.hidden && !props.uri && !linked.loading && !linkedNow()}>
          <p class="muted pad">This post was deleted or is not available to you.</p>
        </Match>
        <Match when={thread.error}>
          <p class="muted pad" role="status">
            Couldn’t load this thread. Trying again…
          </p>
        </Match>
        <Match when={thread.loading && !items().length}>
          <p class="muted pad">Loading…</p>
        </Match>
        <Match when={items().length}>
          <ol class="v2-thread">
            <KeyedFor each={items()} by={(i) => i.uri}>
              {(item) => (
                <li
                  classList={{'v2-reply': item().depth > 0}}
                  style={item().depth > 1 ? {'--indent': String(Math.min(item().depth - 1, MAX_INDENT))} : undefined}
                >
                  <Show when={isPost(item())} fallback={<Unavailable item={item()} waiting={item().depth < 0 && freshOwn()} />}>
                    <Show
                      when={item().depth === 0}
                      fallback={
                        <PostCard
                          post={(item().value as {post: PostView}).post}
                          variant={item().depth < 0 ? 'parent' : 'reply'}
                          linked={item().depth < 0}
                          fromAbove={item().depth < 0 && item().uri !== items()[0]?.uri}
                          srContext={item().depth > 0 ? replyPlace((item().value as {post: PostView}).post, item().depth, handleOf()) : undefined}
                        />
                      }
                    >
                      <div
                        ref={focus}
                        class="focus-anchor"
                        classList={{chain: localRepliesTo((item().value as {post: PostView}).post.uri).length > 0}}
                      >
                        <h2 class="sr">Post</h2>
                        <PostCard post={(item().value as {post: PostView}).post} variant="focus" fromAbove={(items()[0]?.depth ?? 0) < 0} />
                        <h2 class="sr">Replies</h2>
                        <LocalReplies parentUri={(item().value as {post: PostView}).post.uri} found={found} />
                      </div>
                    </Show>
                  </Show>
                </li>
              )}
            </KeyedFor>
          </ol>
        </Match>
        <Match when={!thread.loading}>
          <p class="muted pad">This post was deleted or is not available to you.</p>
        </Match>
      </Switch>
    </section>
  )
}

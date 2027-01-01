import {A} from '@solidjs/router'
import {createEffect, createMemo, createSignal, For, Match, on, onCleanup, onMount, Show, Switch} from 'solid-js'

import {Avatar} from '../components/Avatar'
import {BellIcon, PollIcon} from '../components/Icons'
import {KeyedFor} from '../components/KeyedFor'
import {VirtualRow} from '../components/VirtualRow'
import {PostCard} from '../components/PostCard'
import {ACTIVITY_FEATURE} from '#/horizon/private/activity-subscriptions/common'
import {servesFeature, subscribePrismFeatures} from '#/horizon/routing/features'

import {
  fetchNotificationsPage,
  kryphocronFilters,
  markSeen,
  type NotificationsFilter,
  type NotificationView,
  type NotificationsMode,
  type NotificationsPage,
  PUBLIC_FILTERS,
} from '../horizon/notifications'
import {pollRowText} from '../horizon/poll-notifications'
import {displayName, postPath, profilePath} from '../lib/paths'
import {umbraeWalled} from '../lib/moderation'
import {shareList} from '../lib/keep-same'
import {alertPosters, boxPostAlerts, splitPostAlerts} from '../lib/post-alerts'
import {addPage, AT_TOP_PX, countNew, keepAll, newestTime, oldestTime, onlyNew, seenMark} from '../lib/notif-new'
import {ago, fullDate, now} from '../lib/time'
import {useApp} from '../state/api-context'
import {openInDeck} from '../state/deck'
import {usePullRefresher, useScrollRoot} from '../state/scroll-root'
import {clearUnread, notificationsRefreshAsked, refreshUnread, totalUnread, unreadByKind, watchUnread} from '../state/unread'
import {nextShowNewColour, showNewColour} from '../state/backdrop-colours'
import {lookupPost} from '../state/post-lookup'
import type {PostView} from '../types'
import {app} from '../lexicons'
import {setScreenTitle} from '../state/titles'
import {focusAfter} from '../lib/focus'
import {showError, showMessage} from '../state/interactions'
import {communityErrorText, join, leave} from '../state/umbrae-communities'
import {umbraeReadable} from '../horizon/umbrae'
import {dragScroll, wheelScroll} from '../lib/drag-scroll'

/* How often a shown list checks for new notifications. */
const CHECK_EVERY_MS = 30_000
/* How many pages with nothing to show are read past before the list ends. */
const MAX_EMPTY_PAGES = 5

function useTick(subscribe: (l: () => void) => () => void) {
  const [tick, setTick] = createSignal(0)
  onCleanup(subscribe(() => setTick((t) => t + 1)))
  return tick
}

const VERB: Record<string, string> = {
  like: 'liked your post',
  likeViaRepost: 'liked your repost',
  repost: 'reposted your post',
  repostViaRepost: 'reposted your repost',
  follow: 'followed you',
  followBack: 'followed you back',
  generatorLike: 'liked your feed',
  multiPostLike: 'liked several of your posts',
  multiPostRepost: 'reposted several of your posts',
  multiPostLikeViaRepost: 'liked several of your reposts',
  multiPostRepostViaRepost: 'reposted several of your reposts',
  verified: 'verified you',
  unverified: 'removed your verification',
  starterPackJoined: 'joined through your starter pack',
  contactMatch: 'is on Zenith Social from your contacts',
  privateRequest: 'asked to follow your Private account',
  privateApproved: 'approved your follow request',
}

/** How many others did it besides the first. */
function othersCount(n: NotificationView) {
  return (n.count ?? n.actors?.length ?? 1) - 1
}

function who(n: NotificationView) {
  const first = n.actors?.[0] ?? n.actor
  if (!first) return 'Someone'
  const others = (n.count ?? n.actors?.length ?? 1) - 1
  return others > 0 ? `${displayName(first)} and ${others} other${others === 1 ? '' : 's'}` : displayName(first)
}

type Thumb = {src: string; alt: string}

/*
 * The pictures a post shows, small, for a notification about it: images,
 * a video's still, a link card's picture, gallery items, and the media
 * beside a quote. At most four.
 */
function postThumbs(embed: unknown): Thumb[] {
  const e = (embed ?? {}) as {$type?: string; [k: string]: unknown}
  const t = e.$type ?? ''
  if (t === 'app.bsky.embed.images#view') return ((e.images as {thumb: string; alt?: string}[]) ?? []).map((i) => ({src: i.thumb, alt: i.alt ?? ''}))
  if (t === 'app.bsky.embed.video#view') return e.thumbnail ? [{src: e.thumbnail as string, alt: (e.alt as string) ?? ''}] : []
  if (t === 'app.bsky.embed.external#view') {
    const x = e.external as {thumb?: string; title?: string} | undefined
    return x?.thumb ? [{src: x.thumb, alt: x.title ?? ''}] : []
  }
  if (t === 'app.bsky.embed.gallery#view')
    return ((e.items as {thumbnail?: string; alt?: string}[]) ?? []).filter((i) => i.thumbnail).map((i) => ({src: i.thumbnail!, alt: i.alt ?? ''}))
  if (t === 'app.bsky.embed.recordWithMedia#view') return postThumbs(e.media)
  return []
}

/* Labels that cover media: their thumbnails stay blurred here too. */
const COVERING_LABELS = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore'])

/** An actor-group row: who, what, and the post it's about. */
function GroupRow(props: {n: NotificationView}) {
  const subject = () => props.n.post ?? props.n.posts?.[0]
  return (
    <article
      class="notif"
      classList={{unread: !props.n.isRead}}
      aria-label={`${props.n.isRead ? '' : 'Unread: '}${who(props.n)} ${VERB[props.n.type] ?? props.n.type}`}
    >
      {/* Each picture links to that person, by keyboard too: the line below names only the first. */}
      <div class="notif-avatars" role="group" aria-label="Everyone who did this">
        <For each={(props.n.actors ?? (props.n.actor ? [props.n.actor] : [])).filter((a) => !umbraeWalled(a.did)).slice(0, 6)}>
          {(a) => (
            <A href={profilePath(a.handle)} aria-label={`${displayName(a)}, @${a.handle}`}>
              <Avatar profile={a} size={28} />
            </A>
          )}
        </For>
      </div>
      <p class="notif-line">
        <Show when={props.n.actors?.[0] ?? props.n.actor} fallback={<b>Someone</b>}>
          {(a) => (
            <>
              <A href={profilePath(a().handle)} class="notif-who">
                {displayName(a())}
              </A>
              <Show when={othersCount(props.n) > 0}>
                <span class="notif-who">
                  {' '}
                  and {othersCount(props.n)} other{othersCount(props.n) === 1 ? '' : 's'}
                </span>
              </Show>
            </>
          )}
        </Show>{' '}
        {VERB[props.n.type] ?? props.n.type}
        <span class="dot" aria-hidden="true">
          {' '}
          ·{' '}
        </span>
        <time class="muted" datetime={props.n.indexedAt}>
          {ago(props.n.indexedAt, now())}
          <span class="sr">, {fullDate(props.n.indexedAt)}</span>
        </time>
      </p>
      <Show when={subject()}>
        {(p) => (
          /* Named short; the post's text is its description (the whole post read as a link name was too much). */
          <A href={postPath(p().uri)} class="notif-subject" id={`ns-${props.n.id}`} aria-label="Open post" aria-describedby={`ns-${props.n.id}`}>
            <Show when={p().record.text || !postThumbs(p().embed).length}>
              <span class="notif-subject-text">{p().record.text || 'Your post'}</span>
            </Show>
            <Show when={postThumbs(p().embed).length}>
              <span class="notif-thumbs" classList={{covered: !!p().labels?.some((l) => COVERING_LABELS.has(l.val))}}>
                <For each={postThumbs(p().embed).slice(0, 4)}>{(t) => <img src={t.src} alt={t.alt} loading="lazy" />}</For>
              </span>
            </Show>
          </A>
        )}
      </Show>
    </article>
  )
}

/*
 * A poll notification: a vote on your poll, a poll ending within the hour,
 * or one that has ended. Quiet by design: no one is named, not even how many
 * voted. Below it, the poll's question (or, without one, the post's text,
 * looked up for a public post), opening the post when prism knows it.
 */
function PollNoteRow(props: {n: NotificationView}) {
  const {bridge} = useApp()
  const poll = () => props.n.poll!
  const line = () => pollRowText(props.n.type as 'pollVote' | 'pollEnding' | 'pollEnded', poll().isCreator)
  const [text, setText] = createSignal<string>()
  createEffect(() => {
    const uri = poll().postUri
    if (poll().question || !uri) return
    void lookupPost(bridge, uri).then((p) => setText(p?.record.text?.split('\n').find((l) => l.trim())?.trim()), () => {})
  })
  const subject = () => poll().question ?? text() ?? (poll().isCreator ? 'Your poll' : 'The poll')
  /* The row's id has spaces and an address in it: not fit for an id as it is. */
  const sid = () => `ns-poll-${props.n.id.replace(/[^a-zA-Z0-9]+/g, '-')}`
  return (
    <article class="notif" classList={{unread: !props.n.isRead}} aria-label={`${props.n.isRead ? '' : 'Unread: '}${line()}`}>
      <div class="notif-avatars notif-icon" aria-hidden="true">
        <PollIcon />
      </div>
      <p class="notif-line">
        {line()}
        <span class="dot" aria-hidden="true">
          {' '}
          ·{' '}
        </span>
        <time class="muted" datetime={props.n.indexedAt}>
          {ago(props.n.indexedAt, now())}
          <span class="sr">, {fullDate(props.n.indexedAt)}</span>
        </time>
      </p>
      <Show when={poll().postUri} fallback={<p class="notif-subject notif-subject-text">{subject()}</p>}>
        {(uri) => (
          <A href={postPath(uri())} class="notif-subject" id={sid()} aria-label="Open post" aria-describedby={sid()}>
            <span class="notif-subject-text">{subject()}</span>
          </A>
        )}
      </Show>
    </article>
  )
}

/*
 * A post in a notification. If it's itself a reply, whatever the
 * notification is (a reply, a mention, a quote, a post alert), it says what
 * it answers: the notification may bring that post (`parent`); otherwise the
 * post's own record names it and it's looked up, quietly, outside the
 * column's loading state.
 */
function NotifPost(props: {post: PostView; parent?: NotificationView['parent']; unread?: boolean}) {
  const {bridge} = useApp()
  const [looked, setLooked] = createSignal<PostView | null>()
  const recordParent = () => (props.post.record as {reply?: {parent?: {uri?: string}}} | undefined)?.reply?.parent?.uri
  const brought = () => (props.parent?.type === 'post' && props.parent.post.uri === recordParent() ? props.parent.post : undefined)
  const parentUri = () => (recordParent() && !brought() && props.parent?.type !== 'blocked' ? recordParent() : undefined)
  createEffect(
    on(parentUri, (u) => {
      setLooked(undefined)
      if (u) void lookupPost(bridge, u).then((p) => parentUri() === u && setLooked(p ?? null))
    }),
  )
  /* Unavailable: blocked, or not found even when looked up. */
  const parentMissing = () => !!recordParent() && (props.parent?.type === 'blocked' || (!brought() && looked() === null))
  return (
    <>
      <Show when={parentMissing()}>
        <p class="post-replyto pad-x reply-parent-missing">Replying to a post that isn’t available</p>
      </Show>
      <PostCard post={props.post} replyParent={brought() ?? looked() ?? undefined} srContext={props.unread ? 'Unread.' : undefined} />
    </>
  )
}

const INVITE_DONE: Record<string, string> = {
  joined: 'You joined.',
  declined: 'You declined.',
  withdrawn: 'This invitation was withdrawn.',
}

/**
 * "X invited you to <community>": Join and Decline while it's pending, then
 * what became of it. Join accepts the invitation; Decline turns it down.
 */
function InviteRow(props: {n: NotificationView}) {
  const [state, setState] = createSignal(props.n.invitation?.state ?? 'withdrawn')
  const [busy, setBusy] = createSignal(false)
  const c = () => props.n.community!
  const name = () => c().name || c().key
  const path = () => `/community/${encodeURIComponent(c().key)}?app=${encodeURIComponent(c().app)}`
  const offered = () => (props.n.invitation?.role === 'reader' ? ' to read' : props.n.invitation?.role === 'writer' ? ' to read and post' : '')
  const rowId = () => `inv-${props.n.id.replace(/[^a-zA-Z0-9]+/g, '-')}`
  const answer = async (yes: boolean) => {
    if (busy()) return
    setBusy(true)
    try {
      if (yes) {
        await join({app: c().app, key: c().key})
        setState('joined')
        showMessage(`You joined ${name()}`)
      } else {
        await leave({app: c().app, key: c().key})
        setState('declined')
        showMessage('Invitation declined')
      }
      /* The buttons are gone: focus goes to the community's link in this row. */
      focusAfter(`#${rowId()} a.notif-community`)
    } catch (e) {
      showError(communityErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <article id={rowId()} class="notif" classList={{unread: !props.n.isRead}} aria-label={`${props.n.isRead ? '' : 'Unread: '}${props.n.actor ? `${who(props.n)} invited you` : 'You were invited'} to ${name()}`}>
      <div class="notif-avatars">
        <Show when={props.n.actor}>
          {(a) => (
            <A href={profilePath(a().handle)} aria-label={`${displayName(a())}, @${a().handle}`}>
              <Avatar profile={a()} size={28} />
            </A>
          )}
        </Show>
      </div>
      <p class="notif-line">
        {/* The inviter only when the moderator chose to be named. */}
        <Show when={props.n.actor} fallback={<>You were invited to </>}>
          {(a) => (
            <>
              <A href={profilePath(a().handle)} class="notif-who">
                {displayName(a())}
              </A>{' '}
              invited you to{' '}
            </>
          )}
        </Show>
        <A href={path()} class="notif-community">
          {name()}
        </A>
        {offered()}
        <span class="dot" aria-hidden="true">
          {' '}
          ·{' '}
        </span>
        <time class="muted" datetime={props.n.indexedAt}>
          {ago(props.n.indexedAt, now())}
          <span class="sr">, {fullDate(props.n.indexedAt)}</span>
        </time>
      </p>
      <Show when={state() === 'pending'} fallback={<p class="muted">{INVITE_DONE[state()] ?? ''}</p>}>
        <div class="row-actions">
          <button type="button" class="btn primary" aria-busy={busy()} disabled={busy()} onClick={() => void answer(true)}>
            Join<span class="sr"> {name()}</span>
          </button>
          <button type="button" class="btn" disabled={busy()} onClick={() => void answer(false)}>
            Decline<span class="sr"> the invitation to {name()}</span>
          </button>
        </div>
      </Show>
    </article>
  )
}

export const POST_ALERTS_PATH = '/notifications/post-alerts'

/*
 * All's box of post alerts: everyone you get alerts for who posted, in one
 * line. The whole box is one link, to every post
 * alert (a column of its own in the deck); its spoken name is the line
 * that says who posted, not all the text in it.
 */
/** Each view's own page of post alerts: Public's, Kryphocron's or Umbrae's. */
export function postAlertsPath(mode: NotificationsMode): string {
  return mode === 'public' ? POST_ALERTS_PATH : `${POST_ALERTS_PATH}/${mode === 'hidden' ? 'umbrae' : 'kryphocron'}`
}

function PostAlertsRow(props: {n: NotificationView; mode: NotificationsMode}) {
  const items = () => (props.n.items ?? []).filter((it) => !umbraeWalled(it.actor.did))
  const posters = () => alertPosters(items())
  const others = () => posters().length - 1
  const what = () => (items().length === 1 ? 'New post' : 'New posts')
  const who = () => {
    const first = posters()[0]
    if (!first) return 'people you get alerts for'
    return others() > 0 ? `${displayName(first)} and ${others()} other${others() === 1 ? '' : 's'}` : displayName(first)
  }
  return (
    <A
      href={postAlertsPath(props.mode)}
      class="notif post-alerts"
      classList={{unread: !props.n.isRead}}
      aria-label={`${props.n.isRead ? '' : 'Unread: '}${what()} from ${who()}, ${fullDate(props.n.indexedAt)}. Open post alerts`}
    >
      <div class="notif-avatars" aria-hidden="true">
        <For each={posters().slice(0, 6)}>{(a) => <Avatar profile={a} size={28} noCard />}</For>
      </div>
      <p class="notif-line" aria-hidden="true">
        <span class="post-alerts-bell"><BellIcon /></span>
        {what()} from{' '}
        <Show when={posters()[0]} fallback={<b>people you get alerts for</b>}>
          {(a) => (
            <>
              <b class="notif-who">{displayName(a())}</b>
              <Show when={others() > 0}>
                <span class="notif-who">
                  {' '}
                  and {others()} other{others() === 1 ? '' : 's'}
                </span>
              </Show>
            </>
          )}
        </Show>
        <span class="dot">
          {' '}
          ·{' '}
        </span>
        <time class="muted" datetime={props.n.indexedAt}>
          {ago(props.n.indexedAt, now())}
        </time>
      </p>
    </A>
  )
}

/** `arrived`: came in while the list was shown, so it slides in at the top. */
function Row(props: {n: NotificationView; mode: NotificationsMode; arrived?: boolean; root: () => Element | null | undefined}) {
  return (
    <VirtualRow as="li" classList={{arrived: !!props.arrived}} root={props.root}>
      <div class="row-in">
      <Switch fallback={<GroupRow n={props.n} />}>
        <Match when={props.n.type === 'communityInvite' && props.n.community}>
          <InviteRow n={props.n} />
        </Match>
        <Match when={props.n.poll}>
          <PollNoteRow n={props.n} />
        </Match>
        <Match when={['reply', 'quote', 'mention'].includes(props.n.type) && props.n.post}>
          {(p) => (
            <div classList={{unread: !props.n.isRead}}>
              <NotifPost post={p()} parent={props.n.parent} unread={!props.n.isRead} />
            </div>
          )}
        </Match>
        <Match when={props.n.type === 'postAlerts' && props.n.items}>
          <PostAlertsRow n={props.n} mode={props.mode} />
        </Match>
        <Match when={props.n.type === 'subscribedPost' && props.n.items}>
          {(items) => <For each={items()}>{(it) => <NotifPost post={it.post} parent={it.parent} unread={!props.n.isRead} />}</For>}
        </Match>
      </Switch>
      </div>
    </VirtualRow>
  )
}

/** Every account in a notification is in an Umbrae block with you. */
function notifWalled(n: NotificationView): boolean {
  const who = n.actors ?? (n.actor ? [n.actor] : [])
  return who.length > 0 && who.every((a) => umbraeWalled(a.did))
}

const MODE_LABEL: Record<NotificationsMode, string> = {public: 'Public', kryphocron: 'Kryphocron', hidden: 'Umbrae'}

/*
 * Notifications, Public and (for a member) Kryphocron, and Umbrae where
 * Umbrae is on, as the shared code shows them:
 * grouped likes, reposts and follows; replies, quotes and mentions as posts.
 * Opening a mode marks it seen up to the first page's request time.
 *
 * While shown, it checks for new ones every half minute (and when the
 * unread badge goes up). New ones wait behind a bell button at the top
 * until it's pressed, or, with "Load new ones as they come" on, go in by
 * themselves while you're at the top of the list.
 *
 * `inColumn`: shown as a column of the deck, which has its own title.
 * `live`: the column's switch (in its title bar) for loading new ones as they come.
 */
/*
 * The first page of each view (Public or Kryphocron, and its pill), kept for
 * the session: switching to a view shows what it had at once, then brings
 * it up to date. While Notifications is open, the other view's first page
 * is read in the background too, so switching to it doesn't wait.
 */
const firstPages = new Map<string, NotificationsPage & {done?: boolean; ahead?: boolean}>()

/* When each view and pill was last read ahead; read again after this long (the check every half minute reads the shown one). */
const AHEAD_MS = 60_000

/* Rows built when a view opens, and how many more each time the end comes near. */
const BUILD_STEP = 30
const aheadAt = new Map<string, number>()

/*
 * Public All, kept on the device per account: a reload starts from what was
 * last shown, and what's read then is added to it, so a notification once
 * shown in All doesn't go because a later read left it out.
 */
const KEPT_ROWS = 150
const KEPT_VERSION = 3
/*
 * Pages read at once to close a gap under a fresh first page (see fillGap);
 * past them, the older rows go, and come back as you scroll down.
 */
const GAP_PAGES = 8
const keptKey = (did: string) => `zenith.notifications.all.${did}`
function readKept(did: string): (NotificationsPage & {done?: boolean}) | undefined {
  try {
    const raw = localStorage.getItem(keptKey(did))
    const v = raw ? (JSON.parse(raw) as {notifications?: unknown; cursor?: unknown; v?: unknown}) : undefined
    if (!v || !Array.isArray(v.notifications)) return undefined
    /* Rows kept before gaps were filled can hold one (days missing under the newest rows): read afresh instead. */
    if (v.v !== KEPT_VERSION) return undefined
    const cursor = typeof v.cursor === 'string' ? v.cursor : undefined
    return {notifications: v.notifications as NotificationView[], ...(cursor ? {cursor} : {}), requestedAt: 0}
  } catch {
    return undefined
  }
}
function writeKept(did: string, notifications: NotificationView[], cursor: string | undefined) {
  const rows = notifications.slice(0, KEPT_ROWS)
  /* The cursor goes on from the end of the whole list; past what's kept, paging starts again from the kept end's page. */
  const keep = rows.length === notifications.length ? cursor : undefined
  try {
    localStorage.setItem(keptKey(did), JSON.stringify({v: KEPT_VERSION, notifications: rows, ...(keep ? {cursor: keep} : {})}))
  } catch {
    /* Storage full: kept in memory until the page is closed. */
  }
}

/** `pauseLive`: called when new ones arrive while you're scrolled down; the column's Live switch turns off until you turn it back on. */
/** `only`: one tab on its own, as a page (Post alerts, opened from All's box): no tabs, its own title. */
export function Notifications(props: {inColumn?: boolean; live?: () => boolean; pauseLive?: () => void; only?: 'activity'; startMode?: NotificationsMode}) {
  const {bridge} = useApp()
  const scroll = useScrollRoot()
  const live = () => props.live?.() ?? false
  const [fresh, setFresh] = createSignal<NotificationsPage>()
  const pending = () => {
    const f = fresh()
    return f ? countNew(onlyNew(f.notifications, items()), items()) : 0
  }
  const showNewStyle = () => {
    const c = showNewColour()
    return c ? {'--sn-bg': c[0], '--sn-ink': c[1], ...(c[2] ? {'--sn-edge': c[2]} : {})} : undefined
  }
  const heading = () => (!props.only ? 'Notifications' : mode() === 'hidden' ? 'Umbrae post alerts' : mode() === 'kryphocron' ? 'Kryphocron post alerts' : 'Post alerts')
  /* A page of post alerts stays in the view it was opened from. */
  const [mode, setMode] = createSignal<NotificationsMode>(props.startMode ?? 'public')
  /* Filter pills within each view; a view starts on All. */
  const [filter, setFilter] = createSignal<NotificationsFilter>(props.only ?? 'all')
  const features = useTick(subscribePrismFeatures)
  const activityShown = () => (features(), servesFeature(ACTIVITY_FEATURE, bridge.clients.did))
  /* Umbrae has one list: no pills. */
  const filtersFor = (m: NotificationsMode): Array<{key: NotificationsFilter; label: string}> =>
    m === 'public' ? PUBLIC_FILTERS : m === 'hidden' ? [{key: 'all', label: 'All'}] : kryphocronFilters(activityShown())
  const filters = () => filtersFor(mode())
  const [items, setItems] = createSignal<NotificationView[]>([])
  /*
   * How many of the list's rows are built: a view comes back with all it
   * held, which can be hundreds of rows, and building them all at once
   * freezes the page. The rest are built as you scroll down to them, before
   * anything more is read.
   */
  const [built, setBuilt] = createSignal(BUILD_STEP)
  /* In All, post alerts go into one box; elsewhere each alerted post is a row of its own. */
  /* Umbrae's list has no alerts-only read, so its page of post alerts keeps just those. */
  const shownItems = createMemo(() =>
    filter() === 'all' ? boxPostAlerts(items()) : splitPostAlerts(props.only && mode() === 'hidden' ? items().filter((n) => n.type === 'subscribedPost') : items()),
  )
  const builtItems = createMemo(() => shownItems().slice(0, built()))
  /* Rows put in above the built ones push them down: the window grows by as many, so none goes from under you. */
  const setItemsAbove = (next: NotificationView[]) => {
    const grew = next.length - items().length
    if (grew > 0) setBuilt((b) => b + grew)
    setItems(next)
  }
  /* On backdrops that step through their colors, each new "Show N new" takes the next one. */
  createEffect(on(() => pending() > 0, (shown, was) => shown && !was && nextShowNewColour(), {defer: true}))
  const [cursor, setCursor] = createSignal<string>()
  const [loading, setLoading] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const [error, setError] = createSignal<string>()
  let sentinel: HTMLDivElement | undefined
  let listEl: HTMLOListElement | undefined
  let generation = 0
  const pageKey = (m: NotificationsMode = mode(), f: NotificationsFilter = filter()) => `${bridge.clients.did}|${m}|${f}`
  /*
   * Of rows kept from before that the fresh read didn't return, those whose
   * people are now all blocked either way or muted: blocks and mutes come
   * with each answer, so a kept row is asked about again before it stays.
   */
  const walledNow = async (kept: NotificationView[]): Promise<Set<string>> => {
    const dids = [...new Set(kept.flatMap((n) => (n.actors ?? (n.actor ? [n.actor] : [])).map((a) => a.did)))]
    if (!dids.length) return new Set()
    try {
      const views = new Map<string, {viewer?: {blocking?: string; blockedBy?: boolean; muted?: boolean}}>()
      const batches = []
      for (let i = 0; i < dids.length; i += 25) batches.push(dids.slice(i, i + 25))
      const answers = await Promise.all(batches.map((actors) => bridge.clients.appviewClient.call(app.bsky.actor.getProfiles, {actors} as never) as Promise<{profiles: Array<{did: string; viewer?: {blocking?: string; blockedBy?: boolean; muted?: boolean}}>}>))
      for (const res of answers) for (const p of res.profiles) views.set(p.did, p)
      /* Only a block or mute takes a row out; an account the AppView doesn't answer for stays. */
      const off = (did: string) => {
        const v = views.get(did)?.viewer
        return !!(v?.blocking || v?.blockedBy || v?.muted)
      }
      return new Set(kept.filter((n) => {
        const who = n.actors ?? (n.actor ? [n.actor] : [])
        return who.length > 0 && who.every((a) => off(a.did))
      }).map((n) => n.id))
    } catch {
      return new Set()
    }
  }
  /* This view's list as it stands, to come back to; public All on the device too. */
  const remember = () => {
    firstPages.set(pageKey(), {notifications: items(), cursor: cursor(), requestedAt: 0, done: done()})
    if (mode() === 'public' && filter() === 'all') writeKept(bridge.clients.did, items(), cursor())
  }
  /* The other view's first page, read ahead (it isn't marked seen: that's only when it's shown). */
  /*
   * Every other view and pill, read ahead, so each opens at once and
   * current: its first page until it's been shown, and from then on what's
   * new is added to what it showed. Not marked seen: that's only when it's
   * shown.
   */
  const readOtherAhead = () => {
    if (document.visibilityState !== 'visible') return
    for (const m of modes()) {
      for (const f of filtersFor(m)) {
        const key = pageKey(m, f.key)
        if (key === pageKey()) continue
        if (Date.now() - (aheadAt.get(key) ?? 0) < AHEAD_MS) continue
        aheadAt.set(key, Date.now())
        void fetchNotificationsPage(bridge, m, undefined, f.key).then(
          (page) => {
            const now = firstPages.get(key)
            if (!now || now.ahead) {
              firstPages.set(key, {...page, ahead: true})
              return
            }
            /* A view already shown: what's new goes into what it showed, nothing taken away, so coming back to it finds it current. */
            const merged = keepAll(onlyNew(page.notifications, now.notifications), now.notifications)
            /* Wholly newer than what it showed: there may be a gap below, so the fresh page stands alone until the view is shown (which fills any gap). */
            if (merged.replaced) {
              firstPages.set(key, {...page, ahead: true})
              if (m === 'public' && f.key === 'all') writeKept(bridge.clients.did, page.notifications, page.cursor)
              return
            }
            firstPages.set(key, {...now, notifications: merged.list, ...(merged.replaced ? {cursor: page.cursor, done: !page.cursor} : {})})
            if (m === 'public' && f.key === 'all') writeKept(bridge.clients.did, merged.list, merged.replaced ? page.cursor : now.cursor)
          },
          () => aheadAt.delete(key),
        )
      }
    }
  }


  /*
   * The end is no more to ask for. A page can come back with nothing to show
   * and more after it (its likes were all that was wanted, say): read on, up
   * to a few in a row.
   */
  let emptyPages = 0
  const atEnd = (page: NotificationsPage) => {
    emptyPages = page.notifications.length ? 0 : emptyPages + 1
    return !page.cursor || emptyPages >= MAX_EMPTY_PAGES
  }

  /*
   * A fresh first page that doesn't reach back to the rows shown before it
   * leaves a gap between them: with post alerts on, a page can hold only a
   * few hours. The pages between are read now, rather than once every older
   * row has been scrolled past, so the list has no days missing in its
   * middle. If a few pages don't close it, the older rows go; they come
   * back in their place as you scroll down.
   */
  const fillGap = async (gen: number, below: number, reachedFrom: number) => {
    let reached = reachedFrom
    try {
      for (let i = 0; i < GAP_PAGES && reached > below; i++) {
        const c = cursor()
        if (!c || done()) break
        const page = await fetchNotificationsPage(bridge, mode(), c, filter())
        if (gen !== generation) return
        setItems((prev) => addPage(prev, page.notifications))
        setCursor(page.cursor)
        setDone(atEnd(page))
        reached = Math.min(reached, oldestTime(page.notifications))
      }
    } catch {
      /* Offline, say: what's shown stays, and paging goes on from here when the end is reached. */
      return
    }
    if (gen !== generation) return
    if (reached > below && cursor() && !done()) setItems((prev) => prev.filter((n) => Date.parse(n.indexedAt) >= reached))
    remember()
  }

  const load = async (first: boolean) => {
    if (loading() || (!first && done())) return
    const gen = generation
    setLoading(true)
    setError(undefined)
    try {
      const page = await fetchNotificationsPage(bridge, mode(), first ? undefined : cursor(), filter())
      if (gen !== generation) return
      if (first) {
        /* A first page over what was shown: added to it, nothing taken away; what's unchanged stays as it is. */
        const shown = items()
        const below = newestTime(shown)
        const fresh = onlyNew(page.notifications, shown)
        const merged = keepAll(fresh, shown)
        /* Asked about: the kept rows near the top, not every row held, which would be a burst of lookups on each switch. */
        const freshIds = new Set(fresh.map((f) => f.id))
        const gone = await walledNow(merged.list.slice(0, KEPT_ROWS).filter((n) => !freshIds.has(n.id)))
        if (gen !== generation) return
        setItemsAbove(shareList(items(), gone.size ? merged.list.filter((n) => !gone.has(n.id)) : merged.list, (n) => n.id))
        if (merged.replaced || !cursor()) {
          setCursor(page.cursor)
          setDone(atEnd(page))
        }
        if (merged.replaced && shown.length) {
          remember()
          await fillGap(gen, below, oldestTime(page.notifications))
          if (gen !== generation) return
        }
      } else {
        setItems((prev) => addPage(prev, page.notifications))
        setCursor(page.cursor)
        setDone(atEnd(page))
      }
      remember()
      /* Only All marks what it loads as seen. */
      if (first && filter() === 'all') seeUpTo(seenMark(page))
    } catch (e) {
      if (gen === generation) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (gen === generation) setLoading(false)
    }
  }

  /*
   * Seen only while you can see it: the column on screen (not scrolled off
   * in the deck) and the page in view. Otherwise what came in waits, the bell
   * counts it, and it's marked seen once the column comes into view.
   *
   * What's watched is a one-pixel strip across the top of the list, not the
   * list: a long list is mostly out of view even when the column is in full
   * view, so its share on screen says nothing about the column.
   */
  let seenStrip: HTMLDivElement | undefined
  const [onScreen, setOnScreen] = createSignal(true)
  const [pageShown, setPageShown] = createSignal(document.visibilityState === 'visible')
  let pendingSeen: number | undefined
  const seeUpTo = (requestedAt: number) => {
    if (onScreen() && pageShown()) {
      pendingSeen = undefined
      const m = mode()
      void markSeen(bridge, m, requestedAt).then((ok) => (ok ? clearUnread(bridge, m) : refreshUnread(bridge)))
    } else pendingSeen = Math.max(pendingSeen ?? 0, requestedAt)
  }
  onMount(() => {
    const onVis = () => setPageShown(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    onCleanup(() => document.removeEventListener('visibilitychange', onVis))
    if (!seenStrip || typeof IntersectionObserver === 'undefined') return
    /* Half the strip's width in view: the column is on screen. */
    const io = new IntersectionObserver((es) => setOnScreen(es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5)), {threshold: [0, 0.5, 1]})
    io.observe(seenStrip)
    onCleanup(() => io.disconnect())
  })
  createEffect(
    on([onScreen, pageShown] as const, ([on, shown]) => {
      if (on && shown && pendingSeen !== undefined) seeUpTo(pendingSeen)
    }),
  )

  /*
   * Put a fresh first page at the top of the list. Rows already shown stay
   * as they are (only what changed in them updates), new ones slide in
   * above them, and the pages loaded further down stay too, unless the
   * fresh page doesn't reach back to them.
   */
  const arrived = new Set<string>()
  const apply = (page: NotificationsPage) => {
    generation++
    setFresh(undefined)
    const shown = items()
    const below = newestTime(shown)
    const incoming = onlyNew(page.notifications, shown)
    const merged = keepAll(incoming, shown)
    const had = new Set(shown.map((n) => n.id))
    for (const n of incoming) if (!had.has(n.id) && shown.length) arrived.add(n.id)
    if (scroll.top() > 0) scroll.scrollTo(0)
    setItemsAbove(shareList(shown, merged.list, (n) => n.id))
    if (merged.replaced) {
      setCursor(page.cursor)
      setDone(atEnd(page))
    }
    setLoading(false)
    remember()
    if (filter() === 'all') seeUpTo(seenMark(page))
    if (merged.replaced && shown.length) {
      const gen = generation
      setLoading(true)
      void fillGap(gen, below, oldestTime(page.notifications)).finally(() => gen === generation && setLoading(false))
    }
  }

  let checking = false
  const check = async () => {
    if (checking || loading() || document.visibilityState !== 'visible') return
    checking = true
    const gen = generation
    try {
      const page = await fetchNotificationsPage(bridge, mode(), undefined, filter())
      if (gen !== generation || !countNew(onlyNew(page.notifications, items()), items())) return
      if (live() && scroll.top() < AT_TOP_PX) apply(page)
      else {
        setFresh(page)
        /* Scrolled down while live: stop following, so nothing moves under you. Live back on goes to the top with them. */
        if (live()) props.pauseLive?.()
      }
    } catch {
      /* Try again at the next check. */
    } finally {
      checking = false
    }
  }
  /*
   * Brought up to date now, live or not (the bell, or pressing the view
   * or pill that's already shown): what's new goes in at the top.
   */
  let refreshing = false
  const refreshNow = async () => {
    if (refreshing || loading()) return
    refreshing = true
    const gen = generation
    try {
      const page = await fetchNotificationsPage(bridge, mode(), undefined, filter())
      if (gen === generation) apply(page)
    } catch {
      /* The regular check tries again. */
    } finally {
      refreshing = false
    }
  }
  createEffect(on(notificationsRefreshAsked, () => void refreshNow(), {defer: true}))
  usePullRefresher({run: refreshNow, busy: () => false})

  const timer = setInterval(() => {
    void check()
    readOtherAhead()
  }, CHECK_EVERY_MS)
  onCleanup(() => clearInterval(timer))
  createEffect(on(totalUnread, (n, prev) => n > (prev ?? 0) && void check(), {defer: true}))
  /* Live and in view: this side's new ones come in here, so the bell leaves them out. */
  createEffect(() => {
    if (live() && onScreen() && pageShown()) onCleanup(watchUnread(mode()))
  })

  /* Turned on: what's waiting goes in now, or look for new ones. */
  createEffect(
    on(
      live,
      (next) => {
        if (!next) return
        const f = fresh()
        if (f) apply(f)
        else {
          if (scroll.top() > 0) scroll.scrollTo(0)
          void check()
        }
      },
      {defer: true},
    ),
  )

  createEffect(on(mode, () => setFilter(props.only ?? 'all'), {defer: true}))
  createEffect(
    on([mode, filter], () => {
      generation++
      arrived.clear()
      setFresh(undefined)
      /* What this view showed when last left (or read ahead, or kept on the device) shows at once, then new ones are added to it. */
      const had = firstPages.get(pageKey()) ?? (mode() === 'public' && filter() === 'all' ? readKept(bridge.clients.did) : undefined)
      setBuilt(BUILD_STEP)
      setItems(had?.notifications ?? [])
      setCursor(had?.cursor)
      setDone(!!had?.done)
      setLoading(false)
      void load(true)
    }),
  )

  /*
   * More is read for as long as the end is in reach, not only when it comes
   * into reach: fifty likes of one post are a single row, which leaves the end
   * where it was. Looked at again once the new rows are drawn.
   */
  const [nearEnd, setNearEnd] = createSignal(false)
  createEffect(() => {
    if (!nearEnd() || loading() || error()) return
    const more = built() < shownItems().length
    if (!more && (done() || !cursor())) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!nearEnd()) return
        if (more) setBuilt((b) => b + BUILD_STEP)
        else void load(false)
      })
    })
    onCleanup(() => cancelAnimationFrame(frame))
  })

  onMount(() => {
    setScreenTitle(heading())
    /* A moment after it opens, so the shown view's own read goes first. */
    const ahead = setTimeout(readOtherAhead, 1500)
    /* Umbrae turns on a moment after start (its grant is read from the sign-in): its view is read ahead then. */
    createEffect(on(umbraeReadable, (on, was) => on && !was && readOtherAhead(), {defer: true}))
    onCleanup(() => clearTimeout(ahead))
    const io = new IntersectionObserver((es) => setNearEnd(es[es.length - 1]!.isIntersecting), {
      root: scroll.root() ?? null,
      rootMargin: '0px 0px 1200px 0px',
    })
    if (sentinel) io.observe(sentinel)
    onCleanup(() => io.disconnect())
  })

  /* Public, then Kryphocron for a member, then Umbrae where it's on. */
  const modes = (): NotificationsMode[] => {
    const out: NotificationsMode[] = ['public']
    if (bridge.source()) out.push('kryphocron')
    if (umbraeReadable()) out.push('hidden')
    return out
  }
  /* Umbrae went: back to Public. */
  createEffect(() => {
    if (!props.startMode && !modes().includes(mode())) setMode('public')
  })

  return (
    <section aria-labelledby={props.inColumn ? undefined : 'notif-title'} aria-label={props.inColumn ? heading() : undefined}>
      <div ref={seenStrip} class="seen-strip" aria-hidden="true" />
      <Show when={!props.inColumn}>
        <div class="screen-head">
          <h1 id="notif-title">{heading()}</h1>
          <Show when={!props.only}>
            <button type="button" class="btn" onClick={() => openInDeck({kind: 'notifications'})}>
              Open as a column
            </button>
          </Show>
        </div>
      </Show>
      {/* The tabs stay at the top while the list scrolls, with Show N new hanging below them. */}
      <div class="notif-tabs">
      <Show when={!props.only && modes().length > 1}>
        <div class="feed-tabs" role="group" aria-label="Notification kinds">
          <For each={modes()}>
            {(m) => (
              <button
                type="button"
                class="feed-tab"
                classList={{active: mode() === m}}
                aria-pressed={mode() === m}
                onClick={() => (mode() === m ? void refreshNow() : setMode(m))}
              >
                {MODE_LABEL[m]}
                {/* Something new on the other side: a dot on its tab (and said), so it's not missed. */}
                <Show when={mode() !== m && unreadByKind()[m] > 0}>
                  <span class="feed-tab-dot" aria-hidden="true" />
                  <span class="sr">, new</span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="pills" role="group" aria-label="Show" hidden={!!props.only || filters().length < 2} onPointerDown={(e) => dragScroll(e, e.currentTarget)} onWheel={(e) => wheelScroll(e, e.currentTarget)}>
        <For each={filters()}>
          {(f) => (
            <button type="button" class="pill-btn" classList={{active: filter() === f.key}} aria-pressed={filter() === f.key} onClick={() => (filter() === f.key ? void refreshNow() : setFilter(f.key))}>
              {f.label}
            </button>
          )}
        </For>
      </div>
      <div class="notif-new" role="status">
        <Show when={pending() > 0}>
          <button type="button" class="btn primary notif-new-btn" style={showNewStyle()} onClick={() => {
              if (!fresh()) return
              apply(fresh()!)
              /* This button goes: on to the newest notification, at the top. */
              focusAfter(() => listEl?.querySelector('li article'))
            }}>
            <BellIcon />
            <svg class="icon new-up" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            <span class="badge new-count" aria-hidden="true">{pending() > 99 ? '99+' : pending()}</span>
            <span class="new-label">
              Show {pending()} new
            </span>
          </button>
        </Show>
      </div>
      </div>
      <ol
        ref={listEl}
        class="notif-list"
        aria-label={`${MODE_LABEL[mode()]} notifications: ${filters().find((f) => f.key === filter())?.label ?? 'All'}`}
        aria-busy={loading()}
      >
        <KeyedFor each={builtItems()} by={(n) => n.id}>
          {(n) => (
            /* Everyone in it is in an Umbrae block with you: dropped, as the AppView drops notifications across a public block. */
            <Show when={!notifWalled(n())}>
              <Row n={n()} mode={mode()} arrived={arrived.has(n().id)} root={() => scroll.root()} />
            </Show>
          )}
        </KeyedFor>
      </ol>
      <div ref={sentinel} class="feed-end">
        <Show when={error()}>
          {(err) => (
            <div class="notice" role="alert">
              <span>Couldn't load notifications: {err()}</span>
              <button type="button" class="btn" onClick={() => void load(items().length === 0)}>
                Try again
              </button>
            </div>
          )}
        </Show>
        <Show when={loading()}>
          <span class="muted">Loading…</span>
        </Show>
        <Show when={done() && !loading() && !error() && built() >= shownItems().length}>
          <span class="muted">{items().length ? 'That’s everything.' : 'No notifications yet.'}</span>
        </Show>
      </div>
    </section>
  )
}

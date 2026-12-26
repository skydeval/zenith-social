import {A, createMemoryHistory, MemoryRouter, useLocation, useNavigate} from '@solidjs/router'
import {batch, createEffect, createMemo, createResource, createSignal, createUniqueId, ErrorBoundary, untrack, For, type JSX, lazy, Match, on, onCleanup, onMount, Show, Suspense, Switch} from 'solid-js'

import {getTrends, isTrendPath, rememberTrendPaths, type Trend, trendHref} from '../horizon/trends'
import {type Box, type BoxContent, COL, type Engagement, MENU, reorderShift, type Slot} from '../lib/deck'
import {displayName, isHidden, isKryphocron, postUri, profilePath} from '../lib/paths'
import {inSettings, routeName} from '../lib/route-name'
import {AppRoutes} from '../routes'
import {MusicDock, musicPlace, PlaylistsColumn, VideoColumn} from './MusicPlayer'
import {ampAllowed} from '../state/amp'
import {phone} from '../lib/phone'
import {isStaleBuild, reloadForUpdate} from '../lib/stale'
import {drawerOpen as phoneDrawerOpen, phoneBack, phonePushed, registerPhonePage, setDrawerOpen as setPhoneDrawerOpen} from '../state/phone-nav'
import {Welcome} from '../screens/Home'
import {Profile} from '../screens/Profile'
import {Thread} from '../screens/Thread'
import {useApp} from '../state/api-context'
import {accountPrefs} from '../state/account-prefs'
import {
  clearDeckFocus,
  closeInDeck,
  consumeDragClick,
  deckAnnouncement,
  deckFocusId,
  deckSlots,
  drawerOpen,
  dragHeld,
  dragOver,
  menuWidth,
  moveInDeck,
  nameOf,
  isOpen,
  openInDeck,
  placeInDeck,
  openPostNext,
  openEngagementNext,
  openRoute,
  closeSideInDeck,
  setBoxPinned,
  announceDeck,
  reorderOver,
  sameContent,
  setBoxLive,
  setBoxWidth,
  setDrawerOpen,
  setMenuWidth,
  startDrag,
} from '../state/deck'
import {provideContextMenu} from '../state/context-menu'
import {FeedFeedbackContext, takesFeedback} from '../state/feed-feedback'
import {generatorFeed, homeFeed, listFeed} from '../state/home'
import {rawSavedFeeds, type ResolvedFeed, savedFeeds, writeSavedFeeds} from '../state/saved-feeds'
import {moveSavedTo, stepSaved} from '../lib/settings-edits'
import {showError, showMessage} from '../state/interactions'
import type {SavedFeed} from '../types'
import {ColumnBox, InColumnRoute, PostOpener, postUriFromHref} from '../state/open-post'
import {composer, type Target} from '../state/reply'
import {ColumnAlso, ColumnRefresh, LayerSettled, type Refresher, ScrollRoot} from '../state/scroll-root'
import {lensSwitches} from '../state/thread-lens'
import {setThreadPrefs, threadParams} from '../state/threads'
import {settings} from '../state/settings'
import {Avatar} from './Avatar'
import {isGuest} from '../state/guest'
import {LayerTag, LayerTitle, setTabPage, type ShownTag} from '../state/titles'
import {moveTagTo, stepTag, tagFeedPath, unpinTag} from '../lib/tag-feeds'
import {changeTagFeeds, tagFeeds} from '../state/account-prefs'
import {tagDisplay, tagPinItem} from './tag-menu'
import {openContextMenu} from './ContextMenuHost'
import {Menu, type MenuItem} from './Menu'
import {PullToRefresh} from './PullToRefresh'
import {FeedbackDialog} from './FeedbackDialog'
import {FeedHeader, type Generator} from './FeedHeader'
import {FeedList} from './FeedList'
import {reducedMotion, scrollBehavior} from '../lib/motion'
import {umbraeReadable} from '../horizon/umbrae'
import {MenuIcon, BackIcon, BookmarkIcon, GearIcon, PinIcon, RefreshIcon, SlidersIcon, HashIcon, HomeIcon, ListIcon, PeopleIcon, PersonIcon, ShieldIcon} from './Icons'
import {inboxUnreadTotal} from '../state/mod-inbox'
import {canReveal} from '../state/moderate'
import {asterButtonsSwitch, asterLabels, asterSwitch, modWords, revealButtonsSwitch, setAsterButtons, revealModeSwitch, setAster, setRevealButtons, setRevealMode} from '../state/reveal-mode'
import {DEPTH, pinchPath} from '../lib/gutter-mark'

const KryphocronThread = lazy(() => import('../screens/KryphocronThread').then((m) => ({default: m.KryphocronThread})))
const ComposeEditor = lazy(() => import('./Composer').then((m) => ({default: m.ComposeEditor})))
const Search = lazy(() => import('../screens/Search').then((m) => ({default: m.Search})))
const Saved = lazy(() => import('../screens/Saved').then((m) => ({default: m.Saved})))
const chatPages = () => import('../screens/Messages')
const Messages = lazy(() => chatPages().then((m) => ({default: m.Messages})))
const Conversation = lazy(() => chatPages().then((m) => ({default: m.Conversation})))
const People = lazy(() => import('../screens/People').then((m) => ({default: m.People})))
const Quotes = lazy(() => import('../screens/Quotes').then((m) => ({default: m.Quotes})))
const Notifications = lazy(() => import('../screens/Notifications').then((m) => ({default: m.Notifications})))

/*
 * The column layout. On the far left, a menu column that never moves: your
 * feeds, trending topics and the footer links. After it, columns without
 * end. A feed picked in the menu opens in the first empty column; a feed's
 * name can also be dragged from the menu onto any column. Each column is
 * moved by dragging its title bar onto another column (the two swap), or
 * with its Move left and Move right buttons. Away from Home, the page the
 * address shows (a thread, a profile, settings) has a column of its own.
 */

/* A row of the menu's Feeds: a saved feed, or a hashtag pinned as a feed (`tag`, its address in `path`). */
type MenuFeed = Omit<ResolvedFeed, 'type'> & {type: ResolvedFeed['type'] | 'tag'; tagId?: string; tag?: string}

export function contentOf(f: ResolvedFeed | MenuFeed): BoxContent {
  if (f.type === 'tag') return {kind: 'route', path: f.path}
  return f.type === 'timeline' ? {kind: 'following'} : {kind: f.type as 'feed' | 'list', uri: f.uri, name: f.name}
}

export function MenuColumn() {
  const {api, bridge} = useApp()
  const feeds = savedFeeds(api)
  const [feedback, setFeedback] = createSignal(false)
  /* Pinned first, then the hashtags pinned as feeds, then the rest you've saved, each in your order. */
  const tagRows = (): MenuFeed[] =>
    (tagFeeds() ?? []).map((t) => ({id: `tag:${t.id}`, tagId: t.id, tag: t.tag, type: 'tag', uri: tagFeedPath(t), path: tagFeedPath(t), pinned: true, name: tagDisplay(t.tag)}))
  const ordered = (): MenuFeed[] => [...feeds().filter((f) => f.pinned), ...tagRows(), ...feeds().filter((f) => !f.pinned)]
  const moveTag = (op: Parameters<typeof changeTagFeeds>[0], f: MenuFeed) => {
    void changeTagFeeds(op).catch(() => showError('Couldn’t save the new order'))
    const pos = (tagFeeds() ?? []).findIndex((t) => t.id === f.tagId)
    announceDeck(`Moved ${f.name} to place ${pos + 1}`)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.menu-feed[data-reorder-id="${CSS.escape(f.id)}"]`)?.focus())
  }
  /*
   * Trending, read again every three minutes and when you
   * come back to the tab, since topics come and go and an old one's feed
   * runs dry. A failed read keeps the last list rather than hiding it.
   */
  const [trends, setTrends] = createSignal<Trend[]>([])
  const [trendsTick, setTrendsTick] = createSignal(0)
  let trendsReadAt = 0
  let trendsRead = 0
  createEffect(() => {
    trendsTick()
    const prefs = settings.trendingDisabled ? undefined : accountPrefs()
    if (!prefs) return
    const input = {
      interests: (prefs.interests?.tags ?? []) as string[],
      contentLanguages: settings.languages.contentLanguages,
      mutedWords: (prefs.moderationPrefs?.mutedWords ?? []) as unknown[],
      limit: 10,
    }
    trendsReadAt = Date.now()
    const read = ++trendsRead
    getTrends(bridge, input).then(
      (list) => {
        if (read !== trendsRead) return
        rememberTrendPaths(list.map((t) => t.link))
        setTrends(list)
      },
      () => {},
    )
  })
  const TRENDS_EVERY = 3 * 60_000
  const trendsTimer = setInterval(() => {
    if (document.visibilityState === 'visible') setTrendsTick((n) => n + 1)
  }, TRENDS_EVERY)
  const trendsOnShow = () => {
    if (document.visibilityState === 'visible' && Date.now() - trendsReadAt > TRENDS_EVERY) setTrendsTick((n) => n + 1)
  }
  document.addEventListener('visibilitychange', trendsOnShow)
  onCleanup(() => {
    clearInterval(trendsTimer)
    document.removeEventListener('visibilitychange', trendsOnShow)
  })
  const where = (c: BoxContent) => deckSlots().findIndex((s) => sameContent(c, s))
  /* While one is dragged to a new place, the rows between slide aside to open the gap it would fill. */
  const shiftOf = (i: number) => {
    const o = reorderOver()
    const n = o ? reorderShift(i, o.from, o.to) : 0
    return n ? {transform: `translateY(${n * o!.pitch}px)`} : undefined
  }
  /* Unlocked, the feeds can be dragged (or moved with Alt+arrows) into a new order. Locks again on reload. */
  const [locked, setLocked] = createSignal(true)
  const reorder = (next: SavedFeed[], id: string, name: string) => {
    if (next === rawSavedFeeds()) return
    void writeSavedFeeds(next).catch(() => showError('Couldn’t save the new order'))
    const pos = next.filter((s) => s.pinned === next.find((x) => x.id === id)?.pinned).findIndex((s) => s.id === id)
    announceDeck(`Moved ${name} to place ${pos + 1}`)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.menu-feed[data-reorder-id="${CSS.escape(id)}"]`)?.focus())
  }

  return (
    <div class="menu-wrap" style={{'--w': `${shownMenuWidth()}px`}}>
      <nav class="menu-col" aria-label="Menu">
        <GoTo />
        {/* The music player, when it's docked here. */}
        <Show when={ampAllowed()}>
          <MusicDock at="top" />
        </Show>
        {/* Go to stays put at the top; the rest scrolls under it. */}
        <div class="menu-scroll">
        <Drawer
          name="feeds"
          title="Feeds"
          actions={
            <>
              <label class="col-live" title="Uncheck to drag the feeds into a new order">
                <input type="checkbox" checked={locked()} aria-describedby="menu-locked-tip" onChange={(e) => setLocked(e.currentTarget.checked)} />
                <span>Locked</span>
                <span id="menu-locked-tip" class="sr">
                  Uncheck to reorder feeds
                </span>
              </label>
              <A href="/settings/saved-feeds" class="btn icon-btn col-btn" aria-label="Feed settings" title="Feed settings">
                <GearIcon />
              </A>
            </>
          }
        >
          <p id="menu-feeds-tip" class="sr">
            {locked()
              ? 'Opens in the first empty column. You can also drag a feed onto a column.'
              : 'Drag onto another feed to reorder, or press Alt with the up or down arrow. Pinned hashtags move among themselves. Dragging onto a column still opens it there.'}
          </p>
          <ul class="menu-feeds" classList={{unlocked: !locked()}}>
            <For each={ordered()}>
              {(f, index) => {
                const c = () => contentOf(f)
                const at = () => where(c())
                return (
                  <li>
                    <button
                      type="button"
                      class="menu-feed"
                      ref={(el) =>
                        onCleanup(
                          provideContextMenu(el, (x, y) =>
                            openContextMenu({
                              x,
                              y,
                              from: el,
                              label: `${f.name} options`,
                              items: [
                                {label: at() >= 0 ? `Show it in column ${at() + 2}` : 'Open in a column', onSelect: () => openInDeck(c())},
                                {label: 'Close its column', hidden: at() < 0, onSelect: () => closeInDeck(at())},
                                ...(f.type === 'tag'
                                  ? [
                                      'divider' as const,
                                      {
                                        label: `Unpin ${f.name}`,
                                        onSelect: () =>
                                          void changeTagFeeds(unpinTag(f.tag!)).then(
                                            () => showMessage(`${f.name} unpinned`),
                                            () => showError(`Couldn’t unpin ${f.name}`),
                                          ),
                                      },
                                    ]
                                  : []),
                              ],
                            }),
                          ),
                        )
                      }
                      classList={{open: at() >= 0, lifted: reorderOver()?.id === f.id}}
                      style={shiftOf(index())}
                      data-drag
                      data-reorder-id={locked() ? undefined : f.id}
                      data-reorder-group={f.type === 'tag' ? 'tags' : f.pinned ? 'pinned' : 'saved'}
                      aria-describedby="menu-feeds-tip"
                      onPointerDown={(e) =>
                        startDrag(
                          e,
                          {
                            content: c(),
                            reorder: locked()
                              ? undefined
                              : f.type === 'tag'
                                ? {id: f.id, drop: (target, after) => moveTag(moveTagTo(f.tagId!, target.replace(/^tag:/, ''), after), f)}
                                : {id: f.id, drop: (target, after) => reorder(moveSavedTo(rawSavedFeeds(), f.id, target, after), f.id, f.name)},
                          },
                          f.name,
                        )
                      }
                      onKeyDown={(e) => {
                        if (locked() || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                        e.preventDefault()
                        if (f.type === 'tag') return moveTag(stepTag(f.tagId!, e.key === 'ArrowUp' ? -1 : 1), f)
                        reorder(stepSaved(rawSavedFeeds(), f.id, e.key === 'ArrowUp' ? -1 : 1), f.id, f.name)
                      }}
                      onClick={() => {
                        if (consumeDragClick()) return
                        openInDeck(c())
                      }}
                    >
                      <Switch fallback={<Avatar profile={{did: f.uri, handle: f.name, avatar: f.avatar}} size={22} />}>
                        {/* Following: the people you follow, drawn as its own feed picture. */}
                        <Match when={f.type === 'timeline'}>
                          <span class="menu-feed-glyph" aria-hidden="true">
                            <PeopleIcon />
                          </span>
                        </Match>
                        {/* A hashtag pinned as a feed: its sign (the name says it too). */}
                        <Match when={f.type === 'tag'}>
                          <span class="menu-feed-glyph menu-feed-tag" aria-hidden="true">
                            {f.tag!.startsWith('$') ? '$' : '#'}
                          </span>
                        </Match>
                      </Switch>
                      {/* A hashtag's sign is in its glyph; said once, with the name. */}
                      <span class="menu-feed-name">
                        <Show when={f.type === 'tag'} fallback={f.name}>
                          <span class="sr">{f.tag!.startsWith('$') ? '$' : '#'}</span>
                          {f.tag!.replace(/^\$/, '')}
                        </Show>
                      </span>
                      <Show when={at() >= 0}>
                        <span class="sr">, open</span>
                      </Show>
                    </button>
                  </li>
                )
              }}
            </For>
            <li>
              <A href="/feeds" class="menu-more">
                All feeds
              </A>
            </li>
          </ul>
        </Drawer>
        <Show when={!settings.trendingDisabled && trends().length}>
          <Drawer name="trending" title="Trending">
            <ol class="menu-trends">
              <For each={trends()}>
                {(t) => (
                  <li>
                    <A href={trendHref(t.link)} aria-label={`Browse topic ${t.displayName}`}>
                      {t.displayName}
                    </A>
                  </li>
                )}
              </For>
            </ol>
          </Drawer>
        </Show>
        {/* Or at the bottom, above the links. */}
        <Show when={ampAllowed()}>
          <MusicDock at="bottom" />
        </Show>
        <section class="menu-section" aria-label="About">
          <div class="menu-footer">
            <button type="button" class="linklike" onClick={() => setFeedback(true)}>
              Feedback
            </button>
            <A href="/about/support/privacy-policy">Privacy</A>
            <A href="/about/support/tos">Terms</A>
            <A href="/about/support">Help</A>
          </div>
        </section>
        <Show when={feedback()}>
          <FeedbackDialog onClose={() => setFeedback(false)} />
        </Show>
        </div>
      </nav>
      <Resizer label="Resize the menu" name="The menu" range={menuRange()} width={shownMenuWidth} onWidth={setMenuWidth} />
    </div>
  )
}

/*
 * The menu's first section: where to go. Open, each is an icon and its
 * name, one under another; shut, just the icons in a row (each still
 * named, for screen readers and as a tooltip). Remembered.
 */
/**
 * Home: the feed column open the longest (Following, Discover, whichever
 * feed is up) comes into view, with focus on its title; with none open,
 * back to the start. On a phone, the Home tab.
 */
/*
 * Home: the Following feed. Open already, its column comes into view with
 * focus, where it is; otherwise it opens as the leftmost column. On a phone,
 * Following on the Home tab (screens/Phone.tsx).
 */
export function scrollDeckHome() {
  const following = {kind: 'following'} as const
  if (phone() || isOpen(following)) return openInDeck(following)
  placeInDeck(following, 0)
}

/* What's new beside a Go to item (a badge on its icon when folded), and said in its name. */
/* Something new behind a menu link: a dot, no number. */
function NewDot(props: {when?: () => boolean}) {
  return (
    <Show when={props.when?.()}>
      <span class="badge badge-dot menu-link-count" aria-hidden="true" />
      <span class="sr">, new</span>
    </Show>
  )
}

function GoTo() {
  const {bridge} = useApp()
  const open = () => drawerOpen('nav')
  /*
   * `current`: what the column in use must show for this to be where you
   * are (the app's own address always goes back to Home, so it can't say).
   * Home is the whole deck, never one column: it's never marked.
   */
  const path = (s: Box) => (s.kind === 'route' ? s.path.split('?')[0]! : undefined)
  const items = (): Array<{label: string; icon: () => JSX.Element; href?: string; onSelect?: () => void; current?: (s: Box) => boolean; news?: () => boolean}> => [
    /* Home opens Following, or brings its column to the front. */
    {label: 'Home', icon: HomeIcon, href: '/', onSelect: scrollDeckHome},
    {label: 'Feeds', icon: HashIcon, href: '/feeds', current: (s) => path(s) === '/feeds'},
    /* Lists, Saved and your profile are an account's; signed out they aren't shown. */
    ...(isGuest()
      ? []
      : [
          {label: 'Lists', icon: ListIcon, href: '/lists', current: (s: Box) => path(s) === '/lists'},
          {label: 'Saved', icon: BookmarkIcon, onSelect: () => openInDeck({kind: 'saved'}), current: (s: Box) => s.kind === 'saved'},
          /* Umbrae communities, where Umbrae reads for this account. */
          ...(umbraeReadable() ? [{label: 'Communities', icon: PeopleIcon, href: '/communities', current: (s: Box) => path(s) === '/communities'}] : []),
          {label: 'Profile', icon: PersonIcon, href: profilePath(bridge.clients.handle), current: (s: Box) => path(s) === profilePath(bridge.clients.handle)},
          /* On a phone there's no top bar with its shield: Moderation tools are here, with what's new in the inbox. */
          ...(phone() ? [{label: 'Moderation', icon: ShieldIcon, href: '/moderation', current: (s: Box) => !!path(s)?.startsWith('/moderation'), news: () => inboxUnreadTotal() > 0}] : []),
        ]),
    {label: 'Settings', icon: GearIcon, href: '/settings', current: (s) => !!path(s) && inSettings(path(s)!)},
  ]
  return (
    <section class="menu-nav" classList={{compact: !open()}} aria-labelledby="menu-nav-head">
      <h2 id="menu-nav-head" class="menu-head-row">
        <button type="button" class="menu-summary menu-toggle" aria-expanded={open()} aria-controls="menu-nav-list" onClick={() => setDrawerOpen('nav', !open())}>
          <span class="menu-head">Go to</span>
        </button>
      </h2>
      <ul id="menu-nav-list" class="menu-links">
        <For each={items()}>
          {(it) => {
            const here = () => !!it.current && isActiveColumn(it.current)
            return (
            <li>
              <Show
                when={it.href}
                fallback={
                  <button type="button" class="menu-link" classList={{active: here()}} aria-current={here() ? 'page' : undefined} title={open() ? undefined : it.label} onClick={() => it.onSelect?.()}>
                    {it.icon()}
                    <span class="menu-link-label">{it.label}</span>
                  </button>
                }
              >
                {(href) => (
                  /* A plain link (the router still opens it): the router's own link would mark Home as the page forever. */
                  <a href={href()} class="menu-link" classList={{active: here()}} aria-current={here() ? 'page' : undefined} title={open() ? undefined : it.label} onClick={() => it.onSelect?.()}>
                    {it.icon()}
                    <span class="menu-link-label">{it.label}</span>
                    <NewDot when={it.news} />
                  </a>
                )}
              </Show>
            </li>
            )
          }}
        </For>
      </ul>
    </section>
  )
}

/*
 * One of the menu's sections, as a drawer that opens and shuts (a native
 * disclosure, so keyboards and screen readers know it). Remembered.
 */
function Drawer(props: {name: string; title: string; actions?: JSX.Element; children: JSX.Element}) {
  const id = createUniqueId()
  const open = () => drawerOpen(props.name)
  return (
    <section class={`menu-drawer menu-drawer-${props.name}`} classList={{open: open()}} aria-labelledby={`${id}-head`}>
      {/* The title row stays put; only the section's own list below it scrolls. */}
      <div class="menu-drawer-head">
        <h2 id={`${id}-head`} class="menu-head-row">
          <button type="button" class="menu-summary menu-toggle" aria-expanded={open()} aria-controls={id} onClick={() => setDrawerOpen(props.name, !open())}>
            <span class="menu-head">{props.title}</span>
          </button>
        </h2>
        {/* Beside the title, outside its button, so pressing them doesn't open or shut the section. */}
        <Show when={props.actions}>
          <span class="menu-drawer-actions-row">{props.actions}</span>
        </Show>
      </div>
      <div id={id} class="menu-drawer-body" hidden={!open()}>
        {props.children}
      </div>
    </section>
  )
}

/*
 * A column's right edge, to drag wider or narrower. With the keyboard it's
 * a focusable separator: arrow keys step it, Home and End go to the
 * narrowest and widest.
 */
/*
 * The music player docked in the menu needs its width (YouTube's player is
 * never under 200 across): while it's there, the menu is at least that
 * wide, and the width you chose comes back when it leaves.
 */
const DOCKED_MENU_MIN = 242
const menuRange = () => (musicPlace() === 'nav' ? {...MENU, min: DOCKED_MENU_MIN} : MENU)
const shownMenuWidth = () => Math.max(menuWidth(), menuRange().min)

/*
 * Sizes without dragging (WCAG 2.5.7): Wider, Narrower and the usual width,
 * in the right-click menu of the edge and of a column's title bar.
 */
const SIZE_STEP = 80
function sizeItems(what: string, range: {min: number; max: number; initial: number}, width: () => number, onWidth: (w: number) => void): MenuItem[] {
  const to = (w: number) => {
    onWidth(w)
    announceDeck(`${what} is ${width()} pixels wide`)
  }
  return [
    {label: 'Wider', hidden: width() >= range.max, onSelect: () => to(width() + SIZE_STEP)},
    {label: 'Narrower', hidden: width() <= range.min, onSelect: () => to(width() - SIZE_STEP)},
    {label: 'Usual width', hidden: width() === range.initial, onSelect: () => to(range.initial)},
  ]
}

function Resizer(props: {label: string; name: string; range: {min: number; max: number; initial: number}; width: () => number; onWidth: (w: number) => void}) {
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    const sx = e.clientX
    const start = props.width()
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* Pointer already gone. */
    }
    document.documentElement.classList.add('resizing')
    const move = (ev: PointerEvent) => props.onWidth(start + ev.clientX - sx)
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      document.documentElement.classList.remove('resizing')
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 80 : 20
    const next =
      e.key === 'ArrowRight' ? props.width() + step : e.key === 'ArrowLeft' ? props.width() - step : e.key === 'Home' ? props.range.min : e.key === 'End' ? props.range.max : undefined
    if (next === undefined) return
    e.preventDefault()
    props.onWidth(next)
  }
  return (
    <div
      class="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-valuemin={props.range.min}
      aria-valuemax={props.range.max}
      aria-valuenow={props.width()}
      aria-valuetext={`${props.width()} pixels wide`}
      tabIndex={0}
      title="Drag to resize, or right-click for sizes"
      ref={(el) =>
        onCleanup(
          provideContextMenu(el, (x, y) =>
            openContextMenu({x, y, from: el, label: `${props.name} size`, items: sizeItems(props.name, props.range, props.width, props.onWidth)}),
          ),
        )
      }
      onPointerDown={down}
      onKeyDown={key}
    />
  )
}

const [activeColumn, setActiveColumn] = createSignal<string>()

/** The column in use (last clicked, focused or opened), as an element. */
export function activeColumnEl(): HTMLElement | null {
  const id = activeColumn()
  return id ? document.querySelector<HTMLElement>(`[data-box-id="${CSS.escape(id)}"]`) : null
}

/** Whether the column in use passes `test` (to mark where you are in the menus). */
export function isActiveColumn(test: (s: Box) => boolean): boolean {
  const id = activeColumn()
  const s = deckSlots().find((x) => x.id === id)
  return !!s && s.kind !== 'empty' && test(s)
}

/** The page's own title, as the screens set it ("Thread · Zenith" → "Thread"). */
function usePageTitle() {
  const read = () => document.title.replace(/\s*·\s*Zenith Social$/, '') || 'Page'
  const [title, setTitle] = createSignal(read())
  const mo = new MutationObserver(() => setTitle(read()))
  mo.observe(document.head, {subtree: true, childList: true, characterData: true})
  onCleanup(() => mo.disconnect())
  return title
}

export function Columns(props: {page: () => JSX.Element}) {
  const pageTitle = usePageTitle()

  /*
   * The column in use: the last one clicked, focused or opened; until then,
   * the first. The tab is named after it.
   */
  createEffect(() => {
    const ids = deckSlots().filter((x) => x.kind !== 'empty').map((x) => x.id)
    if (!ids.includes(activeColumn() ?? '')) setActiveColumn(ids[0])
  })
  const onUse = (e: Event) => {
    const id = (e.target as Element | null)?.closest?.<HTMLElement>('[data-box-id]')?.dataset.boxId
    if (id && id !== activeColumn()) setActiveColumn(id)
  }
  document.addEventListener('pointerdown', onUse, true)
  document.addEventListener('focusin', onUse, true)
  onCleanup(() => {
    document.removeEventListener('pointerdown', onUse, true)
    document.removeEventListener('focusin', onUse, true)
  })

  /* After an open, move or drop: bring the column into view and put focus in it. */
  createEffect(() => {
    const f = deckFocusId()
    if (!f) return
    setActiveColumn(f.id)
    requestAnimationFrame(() => {
      clearDeckFocus()
      const col = document.querySelector<HTMLElement>(`[data-box-id="${f.id}"]`)
      if (!col) return
      if (!f.stay) col.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: scrollBehavior()})
      const target = (f.sel && col.querySelector<HTMLElement>(`${f.sel}:not(:disabled)`)) || col.querySelector<HTMLElement>('.col-title')
      target?.focus({preventScroll: true})
    })
  })

  return (
    <>
      <For each={deckSlots()}>
        {(slot, index) => (
          <>
            {/* Before every real column, so never after the last one (an empty placeholder column gets none): the first one's sits between it and the menu. */}
            <Show when={slot.kind !== 'empty'}>
              <GutterMark edge={index() === 0} />
            </Show>
            <Show when={slot.kind !== 'empty'} fallback={<EmptyColumn index={index()} />}>
              <Column slot={slot as Exclude<Slot, {kind: 'empty'}>} index={index} page={props.page} pageTitle={pageTitle} />
            </Show>
          </>
        )}
      </For>
      <p class="sr" role="status" aria-live="polite">
        {deckAnnouncement()}
      </p>
      <ComposeEditors />
      <Show when={dragHeld()}>
        {(h) => (
          <div class="drag-ghost" aria-hidden="true" style={{transform: `translate(${h().x + 12}px, ${h().y + 12}px)`}}>
            {h().label}
          </div>
        )}
      </Show>
    </>
  )
}

/*
 * The safe place to grab and pan the deck: a mark at the top and bottom of
 * the gap before a column, in the accent colour. It takes no room in the
 * row (zero wide, pulled back over the gap) and never catches the pointer,
 * so a press there still pans the deck. Decoration only.
 */
const MARK_W = 40
const MARK_PAD = 4
function GutterMark(props: {edge: boolean}) {
  const d = () => pinchPath(props.edge)
  const box = `${-MARK_W / 2} ${-MARK_PAD} ${MARK_W} ${DEPTH + MARK_PAD * 2}`
  return (
    <span class="gutter-mark" aria-hidden="true">
      <For each={['top', 'bottom'] as const}>
        {(at) => (
          <svg class={`gutter-pinch ${at}`} width={MARK_W} height={DEPTH + MARK_PAD * 2} viewBox={box}>
            {/* A ring in the column colour first, then the mark over it. */}
            <path class="ring" d={d()} />
            <path class="fill" d={d()} />
          </svg>
        )}
      </For>
    </span>
  )
}

function EmptyColumn(props: {index: number}) {
  return (
    /* Not a named region (it holds nothing to go to), but still said in reading order. */
    <section class="column empty-col" data-slot={props.index} classList={{over: dragOver() === props.index}}>
      <span class="sr">Column {props.index + 2}, empty</span>
    </section>
  )
}

/*
 * What a column shows on top of its own content after a click inside it:
 * a post's thread or a profile. Each stays mounted underneath the next, so
 * Back returns to exactly where you were, scroll and all, without reloading.
 */
type ViewTarget = {kind: 'post'; uri: string} | {kind: 'profile'; actor: string} | {kind: 'convo'; convo: string} | {kind: 'route'; path: string}
type View = ViewTarget & {id: number}
let viewIds = 0

const PROFILE_HREF = /^\/profile\/([^/?#]+)$/
const CONVO_HREF = /^\/messages\/([^/?#]+)$/
const postCollection = (kryphocron: boolean) => postUri('x', 'x', kryphocron).split('/')[3]!

/** The view an in-app link opens in a column, if it's one a column can show. */
function viewFromHref(href: string): ViewTarget | undefined {
  const uri = postUriFromHref(href, postCollection)
  if (uri) return {kind: 'post', uri}
  try {
    const u = new URL(href, location.origin)
    const m = u.origin === location.origin ? PROFILE_HREF.exec(u.pathname) : null
    if (m) return {kind: 'profile', actor: decodeURIComponent(m[1]!)}
    const c = u.origin === location.origin && !u.search ? CONVO_HREF.exec(u.pathname) : null
    if (c && c[1] !== 'settings') return {kind: 'convo', convo: decodeURIComponent(c[1]!)}
  } catch {
    /* Not a link we read. */
  }
  return undefined
}

/* "See who liked this", "See who reposted this" and a post's quotes: each opens in the column right after. */
const ENGAGEMENT_HREF = /^\/profile\/([^/?#]+)\/(post|ppost)\/([^/?#]+)\/(liked-by|reposted-by|quotes)$/
function engagementFromHref(href: string): {of: Engagement; uri: string} | undefined {
  try {
    const u = new URL(href, location.origin)
    const m = u.origin === location.origin ? ENGAGEMENT_HREF.exec(u.pathname) : null
    if (!m) return undefined
    return {of: m[4] as Engagement, uri: postUri(decodeURIComponent(m[1]!), decodeURIComponent(m[3]!), m[2] === 'ppost')}
  } catch {
    return undefined
  }
}

/* The page column's address is a post's thread. */
const THREAD_PATH = /^\/profile\/[^/]+\/p?post\/[^/]+\/?$/
const THREAD_PARTS = /^\/profile\/([^/]+)\/(post|ppost)\/([^/]+)\/?$/

const viewName = (v: View) =>
  v.kind === 'post' ? 'Post' : v.kind === 'convo' ? 'Chat' : v.kind === 'route' ? routeName(v.path) : v.actor.startsWith('did:') ? 'Profile' : `@${v.actor}`

/*
 * A page of the app inside a column: its own small router over the app's
 * routes, starting at `path`, so several pages can be open side by side.
 */
function RouteView(props: {path: string}) {
  const history = createMemoryHistory()
  history.set({value: props.path, replace: true, scroll: false})
  return (
    <Suspense fallback={<p class="muted pad">Loading…</p>}>
      <MemoryRouter history={history}>
        <AppRoutes />
      </MemoryRouter>
    </Suspense>
  )
}

/*
 * Back slides, as a phone's does: the top layer slides away to the right
 * and the one under it (already drawn) eases back in from the left. Going
 * forward shows the new layer at once (a slide in stuttered while the new
 * view was built). Only position and opacity change, and it's short; none
 * at all when the system asks for reduced motion. `enter` (unused now)
 * would slide a layer in when it opens.
 */
const SLIDE = {duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'}
/*
 * After the new view's first frame is drawn: building it takes the browser a
 * moment, and a slide started during that would skip frames (the jitter).
 */
const afterPaint = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f))
const UNDER_SHIFT = 'translateX(-22%)'
/* Column slides: off when motion is reduced (the Accessibility setting, or the system's). */
export const slidesOn = () => !reducedMotion()

/*
 * A layer covered by the next page stays in the page, only invisible, so its
 * players never see themselves leave the screen: what's playing in it is
 * paused here instead (its videos, and YouTube players through their own
 * pause). A floating player of that layer pauses too: covered, it would be
 * hidden and out of reach (the layer is inert), but still playing.
 */
function pauseMediaIn(layer: HTMLElement) {
  for (const v of layer.querySelectorAll('video')) if (!v.paused) v.pause()
  for (const f of layer.querySelectorAll('iframe')) f.contentWindow?.postMessage({hz: 'yt', cmd: 'pause'}, location.origin)
}

/*
 * One scrolling layer of a column. Layers under the top one keep their
 * place (hidden, not removed), and a column that's moved gets its scroll
 * back. `enter`: it slides in when it opens.
 */
function Layer(props: {index: () => number; under: boolean; /** Pulled down, it refreshes (a phone's pages). */ pull?: boolean; enter?: boolean; onTitle: (t: string | undefined) => void; onTag?: (t: ShownTag | undefined) => void; children: JSX.Element}) {
  let el: HTMLDivElement | undefined
  let top = 0
  /* Hidden only once it has finished sliding under. */
  const [hidden, setHidden] = createSignal(props.under)
  /* Settled once in place (at once when it doesn't slide in). */
  const [settled, setSettled] = createSignal(!(props.enter && slidesOn()))
  onMount(() => {
    if (props.enter && el && slidesOn()) {
      const layer = el
      /* Waits off to the right, drawn, then slides in. */
      layer.style.transform = 'translateX(100%)'
      layer.classList.add('sliding')
      afterPaint(() => {
        layer.style.transform = ''
        layer.animate([{transform: 'translateX(100%)'}, {transform: 'none'}], SLIDE).onfinish = () => {
          layer.classList.remove('sliding')
          setSettled(true)
        }
      })
    }
  })
  /* Only a real change slides it (the column's stack changing otherwise leaves it be). */
  const under = createMemo(() => props.under)
  createEffect(
    on(
      under,
      (under) => {
        if (!el) return setHidden(under)
        /* Going forward shows the new layer at once; only Back slides. */
        if (under) {
          setHidden(true)
          pauseMediaIn(el)
          return
        } else {
          setHidden(false)
          if (slidesOn()) el.animate([{transform: UNDER_SHIFT, opacity: 0.7}, {transform: 'none', opacity: 1}], SLIDE)
        }
      },
      {defer: true},
    ),
  )
  createEffect(
    on(
      props.index,
      () =>
        requestAnimationFrame(() => {
          if (el && el.scrollTop !== top) el.scrollTop = top
        }),
      {defer: true},
    ),
  )
  return (
    <div class="col-layer" classList={{under: hidden()}} ref={el} inert={props.under} onScroll={() => (top = el!.scrollTop)}>
      <ScrollRoot.Provider value={() => el}>
        <LayerSettled.Provider value={settled}>
          <LayerTitle.Provider value={props.onTitle}>
            <LayerTag.Provider value={props.onTag}>
              <Show when={props.pull} fallback={props.children}>
                <PullToRefresh layer={() => el}>{props.children}</PullToRefresh>
              </Show>
            </LayerTag.Provider>
          </LayerTitle.Provider>
        </LayerSettled.Provider>
      </ScrollRoot.Provider>
    </div>
  )
}

function PostView(props: {uri: string}) {
  return (
    <Show when={isKryphocron(props.uri) || isHidden(props.uri)} fallback={<Thread uri={props.uri} />}>
      <Suspense fallback={<p class="muted pad">Loading…</p>}>
        <KryphocronThread uri={props.uri} hidden={isHidden(props.uri)} />
      </Suspense>
    </Show>
  )
}

/*
 * `phone`: one of the phone layout's full-screen pages (a tab, or one of
 * Home's feeds). Everything opened from it opens on top of it, as in a
 * Post column, and each is a step Back undoes; the desktop's column tools
 * (move, pin, close, size) aren't there.
 */
export function Column(props: {slot: Exclude<Slot, {kind: 'empty'}>; index: () => number; page: () => JSX.Element; pageTitle: () => string; phone?: boolean}) {
  const navigate = useNavigate()
  const {bridge} = useApp()
  let body: HTMLDivElement | undefined
  let titleEl: HTMLHeadingElement | undefined
  const [info, setInfo] = createSignal(false)
  const [width, setWidth] = createSignal(props.slot.width ?? COL.initial)
  const setColumnWidth = (w: number) => {
    setBoxWidth(props.slot, w)
    setWidth(props.slot.width!)
  }
  const [live, setLive] = createSignal(!!props.slot.live)
  const [stack, setStack] = createSignal<View[]>([])
  /* What the column's refresh button does, when the column shows a feed. */
  const [refresher, setRefresher] = createSignal<Refresher>()
  const refreshAlso = new Set<() => unknown>()
  const isPage = props.slot.kind === 'page'
  /*
   * Posts open in a new column right after this one, from every column (on
   * trial since 2026-11-22; before, only Notifications did, and the others
   * opened a post on top of themselves with Back). POSTS_BESIDE = false
   * brings the in-column way back.
   */
  const beside = POSTS_BESIDE || props.slot.kind === 'notifications'
  /* A Post column keeps everything it opens inside itself (Back returns); only composing opens a column of its own. */
  const keepIn = !!props.phone || props.slot.kind === 'post'
  /* A Settings column keeps its own pages, Moderation, Help and Chat's settings among them (each opens on top, with Back); anything else opens beside it. */
  const settingsHome = props.slot.kind === 'route' && inSettings(props.slot.path.split('?')[0]!) ? props.slot.path : undefined

  const push = (v: ViewTarget) => {
    /* Opened while Back was still sliding the last one away: that one goes first, so what's dropped is never this. */
    finishBack?.()
    setStack((s) => [...s, {...v, id: ++viewIds} as View])
    if (props.phone) phonePushed(props.slot.id)
    requestAnimationFrame(() => titleEl?.focus({preventScroll: true}))
  }
  /* Back slides the top layer away first (the one under comes back meanwhile), then drops it. */
  const [leaving, setLeaving] = createSignal(false)
  let finishBack: (() => void) | undefined
  const back = () => {
    /* Back again before the slide ends: the first is done at once, then this one. */
    finishBack?.()
    if (!stack().length) return
    const going = stack()[stack().length - 1]!.id
    const done = () => {
      if (finishBack !== done) return
      finishBack = undefined
      /* Both at once: in between, the layer coming back would count as under again and slide away. */
      batch(() => {
        setLeaving(false)
        setStack((s) => s.filter((v) => v.id !== going))
      })
      requestAnimationFrame(() => titleEl?.focus({preventScroll: true}))
    }
    finishBack = done
    const layers = body?.querySelectorAll<HTMLElement>(':scope > .col-layer')
    const topEl = layers?.[layers.length - 1]
    if (!topEl || !slidesOn()) return done()
    setLeaving(true)
    topEl.classList.add('sliding')
    topEl.animate([{transform: 'none'}, {transform: 'translateX(100%)'}], {...SLIDE, fill: 'forwards'}).onfinish = done
  }
  if (props.phone)
    onCleanup(
      registerPhonePage(props.slot.id, {
        back,
        push: (v) => push(v),
        toTop: () => {
          const layers = body?.querySelectorAll<HTMLElement>(':scope > .col-layer')
          layers?.[layers.length - 1]?.scrollTo({top: 0})
        },
        reset: () => {
          finishBack = undefined
          batch(() => {
            setLeaving(false)
            setStack([])
          })
          requestAnimationFrame(() => body?.querySelector<HTMLElement>(':scope > .col-layer')?.scrollTo({top: 0}))
        },
      }),
    )
  /* How many layers are in view on top: the one leaving no longer counts. */
  const shown = () => stack().length - (leaving() ? 1 : 0)
  /*
   * Settings › Zenith › Columns: from these columns, what's turned off opens
   * inside the column (Back returns) instead of in a new one.
   */
  const slotPath = () => (props.slot.kind === 'route' ? props.slot.path : '')
  /* Notifications and Chats, whether opened as their own columns or by their addresses. */
  const isNotifications = () => props.slot.kind === 'notifications' || slotPath().split('?')[0] === '/notifications'
  const isChats = () => props.slot.kind === 'messages' || slotPath().split('?')[0] === '/messages'
  const postsStay = () => {
    const opens = settings.columns
    const k = props.slot.kind
    if (isNotifications()) return !opens.notifications
    /* A trending topic opens as its feed's page (trending.bsky.app's feeds), or as a topic page. */
    const path = slotPath()
    if (isTrendPath(path)) return !opens.trending
    if (k === 'following' || k === 'feed' || k === 'list' || path.startsWith('/feed/') || path.startsWith('/list/')) return !opens.feedPosts
    return false
  }
  /* Anything a notification opens stays with it; from Chats, a chat stays. */
  const linkStays = (path: string) =>
    (isNotifications() && !settings.columns.notifications) || (isChats() && !settings.columns.chats && path.startsWith('/messages/') && !path.startsWith('/messages/settings'))
  const openPost = (uri: string) => (beside && !keepIn && !postsStay() ? openPostNext(props.slot.id, uri) : push({kind: 'post', uri}))

  /* The address of the page this column shows on top, when it's a page column. */
  const topPath = (): string | undefined => {
    const s = stack()
    const top = s[s.length - 1]
    if (top) return top.kind === 'route' ? top.path : undefined
    return props.slot.kind === 'route' ? props.slot.path : undefined
  }

  /*
   * Links inside the column, caught on the way down, before any router's own
   * link handling. In a Post column everything opens on top of it, with
   * Back. Elsewhere only thread navigation stays in the column, and
   * everything else opens in a new column of its own, right after this one.
   * Links to other sites go as usual.
   */
  const onBodyClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]')
    if (!a || a.target === '_blank') return
    const href = a.getAttribute('href')!
    let u: URL
    try {
      u = new URL(href, window.location.origin)
    } catch {
      return
    }
    if (u.origin !== window.location.origin) return
    const path = u.pathname + u.search
    if (path === '/') return
    e.preventDefault()
    e.stopPropagation()
    const eng = engagementFromHref(href)
    /* Liked by, Reposted by and Quotes always open a column of their own beside this one, even from a post column. */
    if (eng) return openEngagementNext(props.slot.id, eng.of, eng.uri)
    if (keepIn) return push(viewFromHref(href) ?? {kind: 'route', path})
    /* The page column showing Settings moves along its own Settings pages, as an address change (Back returns). */
    if (isPage && inSettings(location.pathname) && inSettings(u.pathname)) return navigate(path)
    if (settingsHome && inSettings(u.pathname)) {
      /* Back to where the column started: the pages on top close instead of stacking another. */
      if (path === settingsHome) {
        finishBack?.()
        return stack().length && setStack([])
      }
      return push({kind: 'route', path})
    }
    const v = viewFromHref(href)
    if (v?.kind === 'post') return openPost(v.uri)
    if (linkStays(path)) return push(v ?? {kind: 'route', path})
    openRoute(path, props.slot.id)
  }
  onMount(() => {
    if (!body) return
    body.addEventListener('click', onBodyClick, true)
    onCleanup(() => body?.removeEventListener('click', onBodyClick, true))
  })

  /* What each layer's screen calls itself ('base' for the column's own; stacked views by id). */
  const [titles, setTitles] = createSignal<Record<string, string | undefined>>({})
  const titleSetter = (key: string) => (t: string | undefined) => setTitles((all) => (all[key] === t ? all : {...all, [key]: t}))
  /* The hashtag each layer's screen shows, if any, for Pin as a feed. */
  const [tags, setTags] = createSignal<Record<string, ShownTag | undefined>>({})
  const tagSetter = (key: string) => (t: ShownTag | undefined) => setTags((all) => ({...all, [key]: t}))
  const shownTag = () => {
    const s = stack()
    const top = s[s.length - 1]
    return tags()[top ? String(top.id) : 'base']
  }
  const baseName = () => {
    if (props.slot.kind !== 'compose') return titles().base ?? nameOf(props.slot, props.pageTitle())
    const open = composer.composes().filter((e) => e.col === props.slot.id)
    return open.length === 1 ? titleOf(open[0]!.target) : open.length ? `Writing ${open.length} posts` : 'New post'
  }
  const name = () => {
    const s = stack()
    const top = s[s.length - 1]
    return top ? (titles()[top.id] ?? viewName(top)) : baseName()
  }
  const below = () => {
    const s = stack()
    const under = s[s.length - 2]
    return under ? (titles()[under.id] ?? viewName(under)) : baseName()
  }
  /* While this is the column in use, the tab is named after it. */
  createEffect(() => {
    if (activeColumn() === props.slot.id) setTabPage(name())
  })
  onCleanup(() => activeColumn() === props.slot.id && setTabPage(undefined))
  const titleId = `col-${props.slot.id}`
  const held = () => {
    const h = dragHeld()
    return !!h && 'from' in h.what && h.what.from === props.index()
  }

  const close = () => {
    if (isPage) return navigate('/')
    /* A compose column with something written in it: that editor asks first (save as a draft, keep editing, or discard). */
    if (props.slot.kind === 'compose') {
      const busy = document.querySelector<HTMLElement>(`[data-box-id="${props.slot.id}"] form.cmp[data-has-content] .cmp-close`)
      if (busy) return busy.click()
    }
    closeInDeck(props.index())
  }
  /* Pinned: stays where it is, not moved, swapped or closed until unpinned. */
  const [pinned, setPinned] = createSignal(!!props.slot.pinned)
  const togglePin = () => {
    setBoxPinned(props.slot, !pinned())
    setPinned(!!props.slot.pinned)
    requestAnimationFrame(() => titleEl?.focus({preventScroll: true}))
  }

  /* The column's options: in its right-click menu and its Options button alike. */
  const columnItems = (): MenuItem[] => [
    {label: `Back to ${below()}`, hidden: stack().length === 0, onSelect: back},
    /* A hashtag (not one author's): pin it as a feed of your own. */
    ...((t) => (t && !t.author ? [tagPinItem(t.tag, t.sort), 'divider' as const] : []))(shownTag()),
    {label: pinned() ? 'Unpin column' : 'Pin column', onSelect: () => togglePin()},
    {label: 'Move left', hidden: pinned() || props.index() === 0, onSelect: () => moveInDeck(props.index(), props.index() - 1)},
    {label: 'Move right', hidden: pinned(), onSelect: () => moveInDeck(props.index(), props.index() + 1)},
    'divider',
    /* Tidying up: every unpinned column on that side goes, and what's left closes up to the left. */
    {label: 'Close columns to the left', hidden: props.index() === 0, onSelect: () => closeSideInDeck(props.index(), 'left')},
    {label: 'Close columns to the right', onSelect: () => closeSideInDeck(props.index(), 'right')},
    {label: 'Close other columns', onSelect: () => closeSideInDeck(props.index(), 'others')},
    {label: `Close ${baseName()}`, hidden: pinned(), onSelect: close},
    'divider',
    ...sizeItems(baseName(), COL, width, setColumnWidth),
  ]

  /* A thread on top: its header gets the thread options (view, sort, and the like). */
  const showsThread = () => {
    const s = stack()
    const top = s[s.length - 1]
    if (top) return top.kind === 'post' || (top.kind === 'route' && THREAD_PATH.test(top.path))
    if (props.slot.kind === 'post') return true
    if (props.slot.kind === 'route') return THREAD_PATH.test(props.slot.path)
    return isPage && THREAD_PATH.test(location.pathname)
  }
  /* The post whose thread is shown, for the lens switches (which don't apply to kryphocron posts). */
  const threadAnchor = (): string | undefined => {
    const s = stack()
    const top = s[s.length - 1]
    if (top && top.kind !== 'route') return top.kind === 'post' ? top.uri : undefined
    if (props.slot.kind === 'post') return props.slot.uri
    const p = topPath() ?? (isPage ? location.pathname : undefined)
    const m = p ? THREAD_PARTS.exec(p) : null
    return m ? postUri(decodeURIComponent(m[1]!), decodeURIComponent(m[3]!), m[2] === 'ppost') : undefined
  }
  const threadMenu = (): MenuItem[] => {
    const p = threadParams()
    const lens = lensSwitches(bridge.clients.did, threadAnchor())
    /* Thread Lens and its companion switch, where the account is served them (names from the server). */
    const lensItems: MenuItem[] = lens.served
      ? [
          'divider',
          {label: 'Thread Lens', checked: lens.lens, onSelect: () => lens.setLens(!lens.lens)},
        ]
      : []
    /* Aster, named by its settings: only for members of the moderation team set on Cairn-Mod. */
    const aster = asterLabels()
    /* Its two ways, one at a time: Full (no placeholders) or Buttons (placeholders, each with its own button). */
    const asterItems: MenuItem[] = aster
      ? [
          ...(lens.served ? [] : (['divider'] as MenuItem[])),
          {label: `${aster.setting}: Full`, checked: asterSwitch(), onSelect: () => setAster(!asterSwitch())},
          {label: `${aster.setting}: Buttons`, checked: asterButtonsSwitch(), onSelect: () => setAsterButtons(!asterButtonsSwitch())},
        ]
      : []
    return [
      {label: 'Linear', radio: true, checked: p.view === 'linear', onSelect: () => void setThreadPrefs({lab_treeViewEnabled: false}).catch(() => {})},
      {label: 'Threaded', radio: true, checked: p.view === 'tree', onSelect: () => void setThreadPrefs({lab_treeViewEnabled: true}).catch(() => {})},
      'divider',
      {label: 'Top replies first', radio: true, checked: p.sort === 'top', onSelect: () => void setThreadPrefs({sort: 'top'}).catch(() => {})},
      {label: 'Oldest replies first', radio: true, checked: p.sort === 'oldest', onSelect: () => void setThreadPrefs({sort: 'oldest'}).catch(() => {})},
      {label: 'Newest replies first', radio: true, checked: p.sort === 'newest', onSelect: () => void setThreadPrefs({sort: 'newest'}).catch(() => {})},
      ...lensItems,
      ...asterItems,
      /*
       * Reveal (Cairn-Mod), for holders of the moderation service's reveal role: Full ignores blocks
       * everywhere; Buttons keeps the placeholders, each with its own Reveal. One at a time.
       */
      ...(canReveal()
        ? ([
            'divider',
            {label: `${modWords().action}: Full`, checked: revealModeSwitch(), onSelect: () => setRevealMode(!revealModeSwitch())},
            {label: `${modWords().action}: Buttons`, checked: revealButtonsSwitch(), onSelect: () => setRevealButtons(!revealButtonsSwitch())},
          ] as MenuItem[])
        : []),
    ]
  }

  /*
   * The page column's Back is there only once you've gone somewhere from
   * where it opened; on a page just opened it would only close it, which ×
   * already does. Steps are counted here: a link forward, Back (the
   * browser's too) one back.
   */
  const location = useLocation()
  const [pageSteps, setPageSteps] = createSignal(0)
  let popped = false
  if (isPage) {
    const onPop = () => (popped = true)
    window.addEventListener('popstate', onPop)
    onCleanup(() => window.removeEventListener('popstate', onPop))
    createEffect(
      on(
        () => location.pathname + location.search,
        () => {
          setPageSteps((n) => (popped ? Math.max(0, n - 1) : n + 1))
          popped = false
        },
        {defer: true},
      ),
    )
  }

  return (
    <section
      class="column"
      classList={{over: dragOver() === props.index() && !held(), held: held(), page: isPage, pinned: pinned(), 'phone-page': !!props.phone, stacked: shown() > 0}}
      data-slot={props.index()}
      data-box-id={props.slot.id}
      data-kind={props.slot.kind}
      aria-label={props.phone ? name() : `${name()}, column ${props.index() + 2}`}
      style={{'--w': `${width()}px`}}
    >
      <header
        class="col-head"
        onPointerDown={(e) => !props.phone && !pinned() && startDrag(e, {from: props.index()}, baseName())}
        ref={(el) =>
          !props.phone &&
          onCleanup(
            provideContextMenu(el, (x, y) =>
              openContextMenu({
                x,
                y,
                from: titleEl ?? el,
                label: `${baseName()} options`,
                items: columnItems(),
              }),
            ),
          )
        }
      >
        <Show when={isPage && pageSteps() > 0}>
          <button type="button" class="btn icon-btn" onClick={() => history.back()}>
            <BackIcon />
            <span class="sr">Back</span>
          </button>
        </Show>
        {/* A phone page's own first view: the menu (the drawer) where Back would be. */}
        <Show when={props.phone && stack().length === 0}>
          <button type="button" class="btn icon-btn phone-menu-btn" aria-label="Menu" aria-expanded={phoneDrawerOpen()} onClick={() => setPhoneDrawerOpen(true)}>
            <MenuIcon />
          </button>
        </Show>
        <Show when={stack().length > 0}>
          <button type="button" class="btn icon-btn" data-back onClick={() => (props.phone ? phoneBack() : back())}>
            <BackIcon />
            <span class="sr">Back to {below()}</span>
          </button>
        </Show>
        <h2 id={titleId} class="col-title" tabIndex={-1} ref={titleEl}>
          {name()}
        </h2>
        {/* A feed in the column: back to its top and its newest posts. */}
        <Show when={refresher() && stack().length === 0}>
          <button
            type="button"
            class="btn icon-btn col-btn col-refresh"
            classList={{busy: !!refresher()?.busy()}}
            aria-label={`Refresh ${baseName()}`}
            aria-busy={!!refresher()?.busy()}
            title="Refresh"
            onClick={() => {
              refresher()?.run()
              for (const f of refreshAlso) void f()
            }}
          >
            <RefreshIcon />
          </button>
        </Show>
        <Show when={props.slot.kind === 'feed' && stack().length === 0}>
          <button type="button" class="btn icon-btn col-btn" aria-expanded={info()} aria-controls={`${titleId}-about`} aria-label={`About ${name()}`} onClick={() => setInfo((v) => !v)}>
            <span aria-hidden="true">ⓘ</span>
          </button>
        </Show>
        {/* Not on a phone: there Notifications is always live (Home's feeds have no box). */}
        <Show when={!props.phone && (props.slot.kind === 'notifications' || props.slot.kind === 'following')}>
          <label class="col-live" title={props.slot.kind === 'following' ? 'Load new posts as they come' : 'Load new notifications as they come'}>
            <input
              type="checkbox"
              checked={live()}
              aria-label={props.slot.kind === 'following' ? 'Live: load new posts as they come' : 'Live: load new notifications as they come'}
              onChange={(e) => {
                setLive(e.currentTarget.checked)
                setBoxLive(props.slot, e.currentTarget.checked)
              }}
            />
            <span aria-hidden="true">Live</span>
          </label>
        </Show>
        <Show when={showsThread()}>
          <Menu label="Thread options" class="col-menu" floating button={<SlidersIcon />} items={threadMenu()} />
        </Show>
        {/* Everything the right-click menu has, for keyboards and touch too. */}
        <Show when={!props.phone}>
        <Menu label={`Options for ${baseName()}`} class="col-menu" floating items={columnItems()} />
        </Show>
        {/* Pinned: a stickpin (press to unpin) in place of the move and close buttons. */}
        <Show
          when={!props.phone && !pinned()}
          fallback={
            !props.phone && <button type="button" class="btn icon-btn col-btn col-pin" aria-label={`Unpin ${baseName()}`} title="Pinned: press to unpin" onClick={togglePin}>
              <PinIcon />
            </button>
          }
        >
        <button
          type="button"
          class="btn icon-btn col-btn"
          data-move="left"
          aria-label={`Move ${baseName()} left`}
          disabled={props.index() === 0}
          onClick={() => moveInDeck(props.index(), props.index() - 1, '[data-move="left"]')}
        >
          <span aria-hidden="true">‹</span>
        </button>
        <button
          type="button"
          class="btn icon-btn col-btn"
          data-move="right"
          aria-label={`Move ${baseName()} right`}
          onClick={() => moveInDeck(props.index(), props.index() + 1, '[data-move="right"]')}
        >
          <span aria-hidden="true">›</span>
        </button>
        <button type="button" class="btn icon-btn col-btn" aria-label={`Close ${baseName()}`} onClick={close}>
          <span aria-hidden="true">×</span>
        </button>
        </Show>
      </header>
      <div class="col-body" ref={body}>
        {/* A failure inside a column stays in that column: it says so, with a way to try again, and the rest of the page goes on. */}
        <ErrorBoundary fallback={(err, reset) => <ColumnError error={err} reset={reset} />}>
        <ColumnBox.Provider value={props.slot.id}>
        <InColumnRoute.Provider value={keepIn ? (path: string) => push({kind: 'route', path}) : undefined}>
        <PostOpener.Provider value={isPage ? undefined : openPost}>
          <ColumnRefresh.Provider value={setRefresher}>
          <ColumnAlso.Provider value={refreshAlso}>
          <Layer index={props.index} under={shown() > 0} pull={props.phone} onTitle={titleSetter('base')} onTag={tagSetter('base')}>
            <Switch>
              <Match when={isPage}>{props.page()}</Match>
              <Match when={props.slot.kind === 'following'}>
                <FollowingBody live={live} pauseLive={() => setLive(false)} />
              </Match>
              <Match when={props.slot.kind === 'notifications'}>
                <Suspense fallback={<p class="muted pad">Loading…</p>}>
                  {/* A phone's Notifications: new ones come in at the top, or wait behind Show N new while you're scrolled down. */}
                  <Notifications inColumn live={props.phone ? () => true : live} pauseLive={props.phone ? undefined : () => setLive(false)} />
                </Suspense>
              </Match>
              <Match when={props.slot.kind === 'engagement' && (props.slot as Extract<BoxContent, {kind: 'engagement'}>)}>
                {(c) => (
                  <Suspense fallback={<p class="muted pad">Loading…</p>}>
                    <Show when={c().of !== 'quotes'} fallback={<Quotes uri={c().uri} inColumn />}>
                      <People kind={c().of as 'liked-by' | 'reposted-by'} uri={c().uri} inColumn />
                    </Show>
                  </Suspense>
                )}
              </Match>
              <Match when={props.slot.kind === 'route' && (props.slot as {path: string}).path}>
                {(path) => <RouteView path={path()} />}
              </Match>
              <Match when={props.slot.kind === 'compose'}>
                <ComposeHost index={props.index} boxId={props.slot.id} />
              </Match>
              <Match when={props.slot.kind === 'messages'}>
                <Suspense fallback={<p class="muted pad">Loading…</p>}>
                  <Messages inColumn open={(id) => openRoute(`/messages/${encodeURIComponent(id)}`, props.slot.id)} />
                </Suspense>
              </Match>
              <Match when={props.slot.kind === 'search'}>
                <Suspense fallback={<p class="muted pad">Loading…</p>}>
                  <Search inColumn />
                </Suspense>
              </Match>
              <Match when={props.slot.kind === 'playlists'}>
                <Show when={ampAllowed()}>
                  <PlaylistsColumn />
                </Show>
              </Match>
              <Match when={props.slot.kind === 'video'}>
                <Show when={ampAllowed()}>
                  <VideoColumn />
                </Show>
              </Match>
              <Match when={props.slot.kind === 'saved'}>
                <Suspense fallback={<p class="muted pad">Loading…</p>}>
                  <Saved inColumn />
                </Suspense>
              </Match>
              <Match when={props.slot.kind === 'post' && (props.slot as {uri: string}).uri}>{(uri) => <PostView uri={uri()} />}</Match>
              <Match when={props.slot.kind === 'feed' || props.slot.kind === 'list'}>
                <FeedBody c={props.slot as Extract<BoxContent, {kind: 'feed' | 'list'}>} info={info()} infoId={`${titleId}-about`} />
              </Match>
            </Switch>
          </Layer>
          </ColumnAlso.Provider>
          </ColumnRefresh.Provider>
          <For each={stack()}>
            {(v, i) => (
              <Layer index={props.index} under={i() < shown() - 1} pull={props.phone} onTitle={titleSetter(String(v.id))} onTag={tagSetter(String(v.id))}>
                <Switch>
                  <Match when={v.kind === 'post'}>
                    <PostView uri={(v as {uri: string}).uri} />
                  </Match>
                  <Match when={v.kind === 'route'}>
                    <RouteView path={(v as {path: string}).path} />
                  </Match>
                  <Match when={v.kind === 'profile'}>
                    <Profile actor={(v as {actor: string}).actor} />
                  </Match>
                  <Match when={v.kind === 'convo'}>
                    <Suspense fallback={<p class="muted pad">Loading…</p>}>
                      {/* `convo`, not `id`: a layer's own id would overwrite the chat's (every chat opened in a column showed chat 1). */}
                      <Conversation convoId={(v as {convo: string}).convo} onLeave={back} />
                    </Suspense>
                  </Match>
                </Switch>
              </Layer>
            )}
          </For>
        </PostOpener.Provider>
        </InColumnRoute.Provider>
        </ColumnBox.Provider>
        </ErrorBoundary>
      </div>
      <Show when={!props.phone}>
      <Resizer
        label={`Resize ${baseName()}`}
        name={baseName()}
        range={COL}
        width={width}
        onWidth={setColumnWidth}
      />
      </Show>
    </section>
  )
}

/*
 * The Reply column: the one composer is drawn in here while a reply from a
 * column is being written. Sent or cancelled, the column closes itself.
 */
const POSTS_BESIDE = true

/** What a compose is, for its column's title and the boxes set aside. */
const titleOf = (t: Target) => (t.replyTo ? `Reply to ${displayName(t.replyTo.author)}` : t.quote ? `Quote ${displayName(t.quote.author)}` : 'New post')

/*
 * Each compose's editor is made once, here, and lives as long as the
 * compose does; its compose column takes it in. Moving a compose to another
 * column (or another place in its own) moves the very same editor, so
 * nothing written, attached or chosen in it is lost.
 */
const [editorEls, setEditorEls] = createSignal(new Map<string, HTMLElement>(), {equals: false})

function EditorMount(props: {id: string}) {
  const entry = untrack(() => composer.composes().find((e) => e.id === props.id))
  if (!entry) return null
  const el = (
    <li class="compose-item" data-compose-id={props.id}>
      <Suspense fallback={<p class="muted pad">Loading…</p>}>
        <ComposeEditor entry={entry} />
      </Suspense>
    </li>
  ) as HTMLElement
  setEditorEls((m) => (m.set(props.id, el), m))
  onCleanup(() => {
    el.remove()
    setEditorEls((m) => (m.delete(props.id), m))
  })
  return null
}

/** Every open compose's editor, kept alive whichever column it's in. */
export function ComposeEditors() {
  const ids = createMemo(() => composer.composes().map((e) => e.id), undefined, {equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i])})
  return <For each={ids()}>{(id) => <EditorMount id={id} />}</For>
}

/* `keep`: the phone's full-screen composer, which isn't a column (nothing to close when its last compose goes). */
export function ComposeHost(props: {index: () => number; boxId: string; keep?: boolean}) {
  let list: HTMLOListElement | undefined
  const mine = () => composer.composes().filter((e) => e.col === props.boxId)
  /* Take in this column's editors, in their order. */
  createEffect(() => {
    const els = editorEls()
    for (const e of mine()) {
      const el = els.get(e.id)
      if (el && list) list.appendChild(el)
    }
  })
  /* Its last compose closed or moved away: the column goes. */
  createEffect(
    on(
      () => mine().length,
      (n, was) => {
        if (was && !n && !props.keep) closeInDeck(props.index(), true)
      },
      {defer: true},
    ),
  )
  /* The column closed with composes in it: they close too (Cancel's way: their text is kept as drafts). */
  onCleanup(() => composer.setComposes((all) => all.filter((e) => e.col !== props.boxId)))
  return <ol class="compose-stack" ref={list} aria-label="Posts being written" />
}

function ColumnError(props: {error: unknown; reset: () => void}) {
  console.error('column failed', props.error)
  const text = () => (props.error instanceof Error ? props.error.message : String(props.error))
  /* A piece of an older version of Zenith, gone since an update: loading the page again fixes it. */
  if (isStaleBuild(props.error)) {
    reloadForUpdate()
    return (
      <div class="notice column-error" role="alert">
        <span>Zenith Social has been updated. Reload to finish loading this column.</span>
        <button type="button" class="btn primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    )
  }
  return (
    <div class="notice column-error" role="alert">
      <span>This column ran into a problem: {text()}</span>
      <button type="button" class="btn" onClick={props.reset}>
        Try again
      </button>
    </div>
  )
}

function FollowingBody(props: {live: () => boolean; pauseLive: () => void}) {
  const {bridge} = useApp()
  /* Swaps to the merged feed when kryphocron membership is confirmed. */
  const feed = createMemo(() => homeFeed(bridge))
  return (
    <>
      <Welcome />
      <Show when={feed()} keyed>
        {(f) => <FeedList feed={f} label="Following feed" empty="Follow some accounts to fill your feed." live={props.live} pauseLive={props.pauseLive} />}
      </Show>
    </>
  )
}

function FeedBody(props: {c: Extract<BoxContent, {kind: 'feed' | 'list'}>; info: boolean; infoId: string}) {
  const {api, bridge} = useApp()
  const feed = createMemo(() => (props.c.kind === 'feed' ? generatorFeed(api, bridge, props.c.uri) : listFeed(api, bridge, props.c.uri)))
  /* The header loads the feed's own view, which says whether it takes feedback; it's shown on asking. */
  const [generator, setGenerator] = createSignal<Generator>()
  const feedback = () => {
    const g = generator()
    return props.c.kind === 'feed' && g && g.uri === props.c.uri && takesFeedback(g) ? {uri: g.uri, proxyDid: g.did!} : undefined
  }
  return (
    <>
      <Show when={props.c.kind === 'feed'}>
        <div id={props.infoId} hidden={!props.info}>
          <FeedHeader uri={props.c.uri} onView={setGenerator} />
        </div>
      </Show>
      <FeedFeedbackContext.Provider value={feedback}>
        <Show when={feed()} keyed>
          {(f) => <FeedList feed={f} label={`${props.c.name} feed`} />}
        </Show>
      </FeedFeedbackContext.Provider>
    </>
  )
}

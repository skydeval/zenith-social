import {createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, onMount, Show} from 'solid-js'

import {Avatar} from '../components/Avatar'
import {Column, ComposeEditors, ComposeHost, contentOf, MenuColumn} from '../components/Deck'
import {BellIcon, ChatIcon, HashIcon, HomeIcon, ZenithLogo, MenuIcon, PenIcon, PersonIcon, SearchIcon} from '../components/Icons'
import {Menu, type MenuItem} from '../components/Menu'
import {openContextMenu} from '../components/ContextMenuHost'
import {inApp} from '../lib/app-links'
import {MusicStrip, VideoPage, videoPageShown} from '../components/MusicPlayer'
import {ampAllowed} from '../state/amp'
import type {Box, BoxContent} from '../lib/deck'
import {postPath, profilePath} from '../lib/paths'
import {chatUnread} from '../horizon/chat'
import {useApp} from '../state/api-context'
import {openRoute, setPhoneOpener} from '../state/deck'
import {DISCOVER_FEED, isGuest, setSignInOpen} from '../state/guest'
import {
  drawerOpen,
  goToTab,
  phoneFeed,
  phonePageToTop,
  resetPhonePage,
  phoneTab,
  type PhoneTab,
  hasPhonePage,
  pushOnPhonePage,
  type PhonePushable,
  setDrawerOpen,
  setHomeFeedQuietly,
  showHomeFeed,
  startPhoneNav,
} from '../state/phone-nav'
import {composer, openComposer} from '../state/reply'
import {type ResolvedFeed, savedFeeds} from '../state/saved-feeds'
import {askNotificationsRefresh, unreadAtLeast, unreadCount} from '../state/unread'
import {settings} from '../state/settings'

/*
 * The phone layout (up to 800px wide):
 *
 * - A tab bar along the bottom (Home, Search, Chats, Notifications, your
 *   profile), with Zenith Amp's strip above it. Each tab is one
 *   full-screen page; tapping the tab you're on goes back to its top.
 * - Home is your pinned feeds, as tabs along the top; its bar slides away
 *   as you scroll down and back as you scroll up.
 * - Whatever you open opens on top of the page you're on, with Back; every
 *   step is a step in the browser's history, so the phone's own Back (the
 *   edge swipe) undoes it.
 * - The menu is a drawer, from the menu button at a page's top left.
 * - A new post is written full screen.
 *
 * The columns aren't shown here and aren't changed: they're there again on
 * a wider screen.
 */
export const PHONE_COMPOSE = 'phone-compose'

const TAB_BOX: Record<Exclude<PhoneTab, 'home'>, string> = {
  search: 'phone-search',
  messages: 'phone-messages',
  notifications: 'phone-notifications',
  profile: 'phone-profile',
}
const feedBox = (id: string) => `phone-feed-${id}`

type Me = {did: string; handle: string; avatar?: string; displayName?: string}

export function PhoneLayout(props: {me?: Me; accountItems: () => MenuItem[]; page: () => JSX.Element}) {
  const {api, bridge} = useApp()
  const guest = isGuest()
  onCleanup(startPhoneNav())

  /* Home's feeds: your pinned ones (signed out, Discover). */
  const saved = savedFeeds(api)
  const homeFeeds = createMemo<ResolvedFeed[]>(() => {
    if (guest) return [{id: 'discover', type: 'feed', uri: DISCOVER_FEED, pinned: true, name: 'Discover'} as ResolvedFeed]
    return saved().filter((f) => f.pinned)
  })
  const homeFeedIds = createMemo(() => homeFeeds().map((f) => f.id), undefined, {equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i])})
  createEffect(() => {
    const all = homeFeeds()
    if (all.length && !all.some((f) => f.id === phoneFeed())) setHomeFeedQuietly(all[0]!.id)
  })
  const handle = () => props.me?.handle ?? bridge.clients.handle

  /* The box id of the page in view, where things open on top. */
  const currentBox = () => (phoneTab() === 'home' ? feedBox(phoneFeed() ?? '') : TAB_BOX[phoneTab() as Exclude<PhoneTab, 'home'>])

  /* Pages are made the first time they're shown, then kept (with their place) while you go elsewhere. */
  const [made, setMade] = createSignal(new Set<string>(), {equals: false})
  createEffect(() => {
    const box = currentBox()
    if (!made().has(box)) setMade((m) => (m.add(box), m))
  })

  /*
   * What's opened on Home before its feeds are there (a shared link opened
   * at start) waits for them, then opens on top, with Back to Home.
   */
  const homeReady = () => phoneTab() !== 'home' || (!!phoneFeed() && homeFeeds().some((f) => f.id === phoneFeed()))
  /* Opened on the page in view once it's drawn (a moment after its feed is known). */
  const pushWhenDrawn = (c: PhonePushable, tries = 0) => {
    const box = currentBox()
    if (hasPhonePage(box)) pushOnPhonePage(box, c)
    else if (tries < 100) setTimeout(() => pushWhenDrawn(c, tries + 1), 100)
  }
  let waiting: PhonePushable[] = []
  const pushOn = (c: PhonePushable) => (homeReady() ? pushWhenDrawn(c) : void waiting.push(c))
  createEffect(() => {
    if (!homeReady() || !waiting.length) return
    const queued = waiting
    waiting = []
    for (const c of queued) pushWhenDrawn(c)
  })
  const pushRoute = (path: string) => pushOn({kind: 'route', path})
  const focusIn = (box: string, sel: string) => {
    let tries = 0
    const go = () => {
      const el = document.querySelector<HTMLElement>(`[data-box-id="${box}"] ${sel}`)
      if (el) el.focus()
      else if (++tries < 20) setTimeout(go, 50)
    }
    requestAnimationFrame(go)
  }
  const feedPath = (kind: 'feed' | 'list', uri: string) => {
    const m = /^at:\/\/([^/]+)\/[^/]+\/([^/]+)$/.exec(uri)
    return m ? `/${kind}/${m[1]}/${m[2]}` : undefined
  }

  /* Search, Chats or your profile from elsewhere: on their own page, nothing left open on top. */
  const toTab = (t: Exclude<PhoneTab, 'home'>) => {
    if (phoneTab() !== t) resetPhonePage(TAB_BOX[t])
    goToTab(t)
  }

  /* Anything the app opens, the phone's way. */
  const open = (c: BoxContent, sel?: string) => {
    setDrawerOpen(false)
    switch (c.kind) {
      case 'search':
        toTab('search')
        if (sel) focusIn(TAB_BOX.search, sel)
        return
      case 'notifications':
        return goToTab('notifications')
      case 'messages':
        return toTab('messages')
      case 'following':
      case 'feed':
      case 'list': {
        const f = homeFeeds().find((x) => (c.kind === 'following' ? x.type === 'timeline' : x.uri === c.uri))
        if (f) return showHomeFeed(f.id)
        const path = c.kind === 'following' ? undefined : feedPath(c.kind, c.uri)
        return path ? pushRoute(path) : goToTab('home')
      }
      case 'saved':
        return pushRoute('/saved')
      case 'post':
        return pushOn({kind: 'post', uri: c.uri})
      case 'engagement':
        return pushRoute(`${postPath(c.uri)}/${c.of}`)
      case 'route': {
        const path = c.path
        const bare = path.split('?')[0]
        if (bare === '/notifications') return goToTab('notifications')
        if (bare === '/messages') return toTab('messages')
        if (bare === '/search' && !path.includes('?')) return toTab('search')
        if (!guest && bare === profilePath(handle())) return toTab('profile')
        return pushRoute(path)
      }
      default:
        return
    }
  }
  setPhoneOpener({open, composeId: PHONE_COMPOSE})
  onCleanup(() => setPhoneOpener(undefined))


  /*
   * Tapping the tab you're on: back to the top of that page. Notifications
   * always goes to Notifications itself, however deep you'd gone from it
   * (threads opened from it close), at the top and brought up to date.
   */
  const tapTab = (t: PhoneTab) => {
    if (t === 'notifications') {
      goToTab(t)
      resetPhonePage(TAB_BOX.notifications)
      askNotificationsRefresh()
      return
    }
    /*
     * Home is always the Following feed itself, from anywhere: whatever was
     * opened on top of it closes, and it's shown at its top. (Back still
     * steps back through the way you came.)
     */
    if (t === 'home') {
      const following = homeFeeds().find((f) => f.type === 'timeline')
      if (following) {
        const box = feedBox(following.id)
        const there = phoneTab() === 'home' && phoneFeed() === following.id
        resetPhonePage(box)
        if (!there) showHomeFeed(following.id)
        return
      }
    }
    if (phoneTab() === t) return phonePageToTop(currentBox())
    /*
     * Search, Chats and your profile open on their own page, never on
     * something left open on top of them earlier (Back from that would
     * undo the tab change instead of closing it). Home keeps its place.
     */
    if (t !== 'home') return toTab(t)
    goToTab(t)
  }

  /*
   * Home's bar slides away while you scroll down a feed and comes back as
   * soon as you scroll up (always near the top). By direction, not
   * following the finger.
   */
  const [barHidden, setBarHidden] = createSignal(false)
  const lastY = new WeakMap<Element, number>()
  const onScroll = (e: Event) => {
    const el = e.target as HTMLElement
    if (!el.classList?.contains('col-layer') || phoneTab() !== 'home') return
    const y = el.scrollTop
    const prev = lastY.get(el) ?? y
    lastY.set(el, y)
    if (y < 200 || y < prev - 2) setBarHidden(false)
    else if (y > prev + 2) setBarHidden(true)
  }
  createEffect(on([phoneTab, phoneFeed], () => setBarHidden(false)))

  /* Home's bar's height, for the room at the top of its feeds. */
  let top: HTMLElement | undefined
  let root: HTMLDivElement | undefined
  onMount(() => {
    const ro = new ResizeObserver(() => top && root?.style.setProperty('--phone-top-h', `${top.offsetHeight}px`))
    if (top) ro.observe(top)
    onCleanup(() => ro.disconnect())
  })

  const tabPage = (t: Exclude<PhoneTab, 'home'>): Box | undefined => {
    const id = TAB_BOX[t]
    if (t === 'profile') return guest ? undefined : {id, kind: 'route', path: profilePath(handle())}
    if (guest && (t === 'messages' || t === 'notifications')) return undefined
    return {id, kind: t} as Box
  }

  const composing = () => composer.composes().some((e) => e.col === PHONE_COMPOSE)

  return (
    <div class="phone" ref={root} classList={{'bars-hidden': barHidden(), 'backdrop-sides': settings.backdropSides !== false}}>
      {/* Scrolling doesn't bubble: caught on the way down from every page. */}
      <div class="phone-screens" ref={(el) => (el.addEventListener('scroll', onScroll, {capture: true, passive: true}), onCleanup(() => el.removeEventListener('scroll', onScroll, {capture: true})))}>
        {/* Home: the pinned feeds, one page each, under the bar with their names. */}
        <div class="phone-tab phone-home" hidden={phoneTab() !== 'home'} inert={videoPageShown()}>
          <header class="phone-top" ref={top}>
            <div class="phone-top-row">
              <button type="button" class="btn icon-btn phone-menu-btn" aria-label="Menu" aria-expanded={drawerOpen()} onClick={() => setDrawerOpen(true)}>
                <MenuIcon />
              </button>
              <span class="phone-logo" aria-hidden="true">
                <ZenithLogo />
              </span>
              <button type="button" class="btn icon-btn" aria-label="Feeds" onClick={() => openRoute('/feeds')}>
                <HashIcon />
              </button>
            </div>
            <FeedStrip feeds={homeFeeds()} />
          </header>
          {/* By id: the feeds read again are new objects, and a page kept by object would be made again, losing what's open on it. */}
          <For each={homeFeedIds()}>
            {(id) => {
              const f = () => homeFeeds().find((x) => x.id === id)
              return (
                <Show when={made().has(feedBox(id)) && f()}>
                  {(feed) => (
                    <div class="phone-feed" id={`${feedBox(id)}-panel`} role="tabpanel" aria-labelledby={`${feedBox(id)}-tab`} hidden={phoneFeed() !== id}>
                      <Column phone slot={{id: feedBox(id), ...contentOf(feed())} as Box} index={() => -1} page={props.page} pageTitle={() => feed().name} />
                    </div>
                  )}
                </Show>
              )
            }}
          </For>
        </div>
        <For each={['search', 'messages', 'notifications', 'profile'] as const}>
          {(t) => (
            <Show when={made().has(TAB_BOX[t]) && tabPage(t)}>
              {(slot) => (
                <div class="phone-tab" hidden={phoneTab() !== t} inert={videoPageShown()}>
                  <Column phone slot={slot()} index={() => -1} page={props.page} pageTitle={() => 'Page'} />
                </div>
              )}
            </Show>
          )}
        </For>
        {/* Zenith Amp's video, when it's been opened as a page: over every tab. */}
        <Show when={ampAllowed()}>
          <VideoPage />
        </Show>
      </div>

      <PhoneDock me={props.me} accountItems={props.accountItems} onTab={tapTab} composing={composing()} />

      <PhoneDrawer me={props.me} accountItems={props.accountItems} />

      {/* Writing a post: full screen, over everything. */}
      <Show when={composing()}>
        <div class="phone-compose" role="dialog" aria-modal="true" aria-label="Writing a post">
          <ComposeHost index={() => -1} boxId={PHONE_COMPOSE} keep />
        </div>
      </Show>
      <ComposeEditors />
    </div>
  )
}

/* Home's feeds by name, as tabs; the strip scrolls sideways when they don't fit. */
function FeedStrip(props: {feeds: ResolvedFeed[]}) {
  let strip: HTMLDivElement | undefined
  /* The chosen one is brought into view. */
  createEffect(() => {
    const id = phoneFeed()
    requestAnimationFrame(() => strip?.querySelector<HTMLElement>(`[data-feed="${CSS.escape(id ?? '')}"]`)?.scrollIntoView({block: 'nearest', inline: 'nearest'}))
  })
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = props.feeds.length
    const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (to < 0) return
    e.preventDefault()
    const f = props.feeds[to]!
    showHomeFeed(f.id)
    strip?.querySelector<HTMLElement>(`[data-feed="${CSS.escape(f.id)}"]`)?.focus()
  }
  return (
    <div class="feed-strip" role="tablist" aria-label="Feeds" ref={strip}>
      <For each={props.feeds}>
        {(f, i) => (
          <button
            type="button"
            role="tab"
            id={`${feedBox(f.id)}-tab`}
            class="feed-strip-tab"
            data-feed={f.id}
            aria-selected={phoneFeed() === f.id}
            aria-controls={`${feedBox(f.id)}-panel`}
            tabIndex={phoneFeed() === f.id ? 0 : -1}
            onClick={() => (phoneFeed() === f.id ? phonePageToTop(feedBox(f.id)) : showHomeFeed(f.id))}
            onKeyDown={(e) => onKey(e, i())}
          >
            <span>{f.name}</span>
          </button>
        )}
      </For>
    </div>
  )
}

/* How long a press is held to count as holding (as on posts). */
const HOLD_MS = 500

/*
 * Along the bottom: Zenith Amp's strip, then the tabs, and the new-post
 * button above them on Home.
 */
function PhoneDock(props: {me?: Me; accountItems: () => MenuItem[]; onTab: (t: PhoneTab) => void; composing: boolean}) {
  const guest = isGuest()
  let dock: HTMLDivElement | undefined
  onMount(() => {
    const root = document.documentElement
    const ro = new ResizeObserver(() => dock && root.style.setProperty('--dock-h', `${dock.offsetHeight}px`))
    if (dock) ro.observe(dock)
    onCleanup(() => (ro.disconnect(), root.style.removeProperty('--dock-h')))
  })
  /*
   * In a host's web view, holding your picture opens the account menu (switch, or add
   * one) above it; a tap still opens your profile. A held press doesn't also
   * tap, nor bring up the phone's own menu.
   */
  let holdTimer = 0
  /* The press in progress opened the menu: its release's tap doesn't also open the profile. */
  let heldPress = false
  const accountHold = (on: boolean) =>
    on && inApp()
      ? {
          onPointerDown: (e: PointerEvent) => {
            heldPress = false
            if (e.pointerType !== 'touch') return
            const el = e.currentTarget as HTMLElement
            const x = e.clientX
            const y = e.clientY
            clearTimeout(holdTimer)
            holdTimer = window.setTimeout(() => {
              heldPress = true
              navigator.vibrate?.(25)
              const r = el.getBoundingClientRect()
              openContextMenu({x: r.right, y: r.bottom, alignRight: true, above: r.top, items: props.accountItems(), label: 'Accounts', from: el, held: true})
            }, HOLD_MS)
            const stop = (ev: PointerEvent) => {
              if (ev.type === 'pointermove' && Math.hypot(ev.clientX - x, ev.clientY - y) < 10) return
              clearTimeout(holdTimer)
              window.removeEventListener('pointermove', stop)
              window.removeEventListener('pointerup', stop)
              window.removeEventListener('pointercancel', stop)
            }
            window.addEventListener('pointermove', stop)
            window.addEventListener('pointerup', stop)
            window.addEventListener('pointercancel', stop)
          },
          onContextMenu: (e: MouseEvent) => e.preventDefault(),
        }
      : {}
  const held = () => {
    const was = heldPress
    heldPress = false
    return was
  }
  const Tab = (t: {tab: PhoneTab; label: string; icon: () => JSX.Element; count?: () => number; cap?: number; atLeast?: () => boolean; accounts?: boolean}) => (
    <button
      type="button"
      class="tab"
      classList={{'tab-hold': !!t.accounts && inApp()}}
      aria-current={phoneTab() === t.tab ? 'page' : undefined}
      aria-description={t.accounts && inApp() ? 'Hold to switch accounts' : undefined}
      title={t.label}
      {...accountHold(!!t.accounts)}
      onClick={() => !held() && props.onTab(t.tab)}
    >
      {t.icon()}
      <span class="sr">{t.label}</span>
      <Show when={(t.count?.() ?? 0) > 0}>
        <span class="badge" aria-hidden="true">
          {t.count!() > (t.cap ?? 99) ? `${t.cap ?? 99}+` : `${t.count!()}${t.atLeast?.() ? '+' : ''}`}
        </span>
        <span class="sr">, {t.count!()}{t.atLeast?.() ? ' or more' : ''} unread</span>
      </Show>
    </button>
  )
  return (
    <div class="phone-dock" ref={dock}>
      <Show when={!guest && phoneTab() === 'home' && !props.composing}>
        <button type="button" class="btn primary phone-new" onClick={() => openComposer({})}>
          <PenIcon />
          <span class="sr">New post</span>
        </button>
      </Show>
      <Show when={ampAllowed()}>
        <MusicStrip />
      </Show>
      <nav class="tabbar" aria-label="Main">
        <Tab tab="home" label="Home" icon={HomeIcon} />
        <Tab tab="search" label="Search" icon={SearchIcon} />
        <Show
          when={!guest}
          fallback={
            <button type="button" class="btn primary tab-signin" onClick={() => setSignInOpen(true)}>
              Sign in
            </button>
          }
        >
          <Tab tab="messages" label="Chats" icon={ChatIcon} count={chatUnread} />
          <Tab tab="notifications" label="Notifications" icon={BellIcon} count={unreadCount} cap={999} atLeast={unreadAtLeast} />
          <Tab tab="profile" label="Your profile" accounts icon={() => (props.me ? <Avatar profile={props.me} size={26} noCard /> : <PersonIcon />)} />
        </Show>
      </nav>
    </div>
  )
}

/*
 * The menu, as a drawer from the left: your account (and switching), then
 * the same menu as the desktop's left column. Closes on a tap outside, on
 * Escape, and whenever something opens.
 */
function PhoneDrawer(props: {me?: Me; accountItems: () => MenuItem[]}) {
  let panel: HTMLDivElement | undefined
  let opener: HTMLElement | null = null
  createEffect(
    on(drawerOpen, (open) => {
      if (open) {
        opener = document.activeElement as HTMLElement | null
        requestAnimationFrame(() => panel?.querySelector<HTMLElement>('a[href], button')?.focus())
      } else opener?.focus?.({preventScroll: true})
    }),
  )
  return (
    <Show when={drawerOpen()}>
      <div class="phone-drawer-mask" onClick={() => setDrawerOpen(false)} />
      <div
        class="phone-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        ref={panel}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            setDrawerOpen(false)
          }
        }}
      >
        <div class="phone-drawer-head">
          <Show when={props.me}>
            {(p) => (
              <>
                <Avatar profile={p()} size={40} noCard />
                <Menu
                  label={`Accounts, signed in as @${p().handle}`}
                  class="me-menu menu-start"
                  items={props.accountItems()}
                  button={
                    <>
                      <span class="me-handle">@{p().handle}</span>
                      <span class="me-caret" aria-hidden="true">
                        ▾
                      </span>
                    </>
                  }
                />
              </>
            )}
          </Show>
          <button type="button" class="btn icon-btn phone-drawer-close" aria-label="Close the menu" onClick={() => setDrawerOpen(false)}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <MenuColumn />
      </div>
    </Show>
  )
}

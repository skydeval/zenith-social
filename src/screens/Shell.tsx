import {A, useLocation, useNavigate} from '@solidjs/router'
import {accountLabel} from '../state/handles'
import {createEffect, createResource, lazy, onCleanup, onMount, Show, Suspense, type JSX} from 'solid-js'

import {Avatar} from '../components/Avatar'
import {Menu, type MenuItem} from '../components/Menu'
import {knownAccounts, lostSession, rememberAccount, signIn, switchAccount} from '../auth'
import {SignInDialog} from './SignIn'
import {signUp} from '../auth'
import {DISCOVER_FEED, isGuest, setSignInOpen, signInOpen} from '../state/guest'
import {ContextMenuHost} from '../components/ContextMenuHost'
import {LinkWarningDialog} from '../components/LinkWarning'
import {activeColumnEl, Columns, isActiveColumn, MenuColumn} from '../components/Deck'
import {stepPost} from '../components/FeedList'
import {inSettings} from '../lib/route-name'

import {Backdrop} from '../components/Backdrop'
import {keepFocusClearOfFloating} from '../components/PopOut'
import {Lightbox} from '../components/Lightbox'
import {LabelInfoHost} from '../components/LabelInfo'
/* Its own chunk (the posting path): the feed paints without waiting for it. */
import {composer, draftKey, openComposer} from '../state/reply'
import {BellIcon, ChatIcon, CheckIcon, GearIcon, ShieldIcon, ZenithLogo, SearchIcon} from '../components/Icons'
import {inboxUnreadTotal, startInboxPolling} from '../state/mod-inbox'
import {startTeamWatch} from '../state/moderate'
import {startRevealMode} from '../state/reveal-mode'
import {startSpaceSettings} from '../state/space-settings'
import {phone} from '../lib/phone'
import {PhoneLayout} from './Phone'
import {postPath, profilePath} from '../lib/paths'
import {useApp} from '../state/api-context'
import {loadDeck, openInDeck, openRoute} from '../state/deck'
import {MusicDropHints, MusicStage, MusicStrip, MusicWindow, musicPlace} from '../components/MusicPlayer'
import {announcement, holdToast, interactionError} from '../state/interactions'
import {clearPosted, holdPosted, posted} from '../state/posted'
import {settings} from '../state/settings'
import {askNotificationsRefresh, startUnreadPolling, unreadAtLeast, unreadCount, unreadLabel} from '../state/unread'
import {startServerClock} from '../lib/server-clock'
import {ampAllowed, startAmpAccess} from '../state/amp'
import {tabPage, tabTitle} from '../state/titles'
import {chatUnread, startChatUnreadPolling} from '../horizon/chat'
import {SystemAccountsAnnouncer} from '../components/SystemAccountsAnnouncer'
import {ActAsRoot} from '../components/ActAsRoot'
import {TopSearch} from '../components/TopSearch'

/*
 * Grab the deck itself (an empty column, or the space around and between
 * columns) with the mouse and drag it sideways to scroll the columns, like
 * dragging a canvas. Touch screens already scroll it with a swipe; the
 * keyboard and the scrollbar scroll it as before.
 */
function panDeck(e: PointerEvent) {
  const deck = e.currentTarget as HTMLElement
  const t = e.target as HTMLElement
  if (e.pointerType !== 'mouse' || e.button !== 0) return
  if (t !== deck && !t.classList.contains('empty-col')) return
  if (deck.scrollWidth <= deck.clientWidth) return
  /* A press on the deck's own scrollbar is the scrollbar's: dragging it scrolls as usual, never pans. */
  if (t === deck && e.clientY >= deck.getBoundingClientRect().top + deck.clientTop + deck.clientHeight) return
  e.preventDefault()
  const sx = e.clientX
  const start = deck.scrollLeft
  deck.classList.add('panning')
  const move = (ev: PointerEvent) => {
    deck.scrollLeft = start - (ev.clientX - sx)
  }
  const up = () => {
    deck.classList.remove('panning')
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

/* Settings is current while the column in use shows a Settings page (the app's address itself always goes back to Home). */
const settingsCurrent = () => isActiveColumn((s) => s.kind === 'route' && inSettings(s.path.split('?')[0]!))

export function Shell(props: {children?: JSX.Element}) {
  const {api, bridge} = useApp()
  const guest = isGuest()
  if (!guest) {
    onCleanup(startServerClock())
    onCleanup(startUnreadPolling(bridge))
    onCleanup(startInboxPolling())
    onCleanup(startTeamWatch(() => bridge.clients))
    onCleanup(startRevealMode(() => bridge.clients as never))
    onCleanup(startSpaceSettings(() => bridge.clients as never))
    onCleanup(startChatUnreadPolling(bridge))
  }
  onCleanup(startAmpAccess())
  /* This account's columns, before the first one renders. Signed out, they start with Discover. */
  if (guest) loadDeck('guest', {v: 1, slots: [{kind: 'feed', uri: DISCOVER_FEED, name: 'Discover'}]})
  else loadDeck(api.did)
  /* Kept for the account menu, with its handle and picture. */
  const [me] = createResource(!guest, async () => {
    const p = await api.profile(api.did)
    rememberAccount({did: p.did, handle: p.handle, avatar: p.avatar})
    return p
  })
  /* The account menu: the other signed-in accounts to switch to, then adding one. */
  const accountItems = (): MenuItem[] => {
    const others = (me(), knownAccounts().filter((a) => a.did !== api.did))
    return [
      ...others.map((a) => ({label: `Switch to ${accountLabel(a.did, a.handle)}`, onSelect: () => switchAccount(a.did)})),
      ...(others.length ? (['divider'] as const) : []),
      {label: 'Add another account', onSelect: () => setSignInOpen(true)},
    ]
  }
  /* The tab: the column in use, and unread notifications and chat messages. */
  createEffect(() => {
    document.title = tabTitle(tabPage(), unreadCount() + chatUnread(), unreadAtLeast())
  })
  const location = useLocation()
  const navigate = useNavigate()
  /*
   * Home is the columns alone. Any other address (a link from the menu or
   * the top bar, a typed or shared address) opens its page in a column of
   * its own, at the left with the other system columns, and the address goes
   * back to Home. Opening the same page again shows the column it's in.
   */
  const atHome = () => location.pathname === '/' || location.pathname === '/intent/compose'
  createEffect(() => {
    if (atHome()) return
    openRoute(location.pathname + location.search)
    navigate('/', {replace: true, scroll: false})
  })

  /*
   * The compose intent: /intent/compose?text=… opens the composer
   * with that text, from the Home feed.
   */
  createEffect(() => {
    if (location.pathname !== '/intent/compose') return
    const text = new URLSearchParams(location.search).get('text') ?? ''
    composer.drafts.set(draftKey({}), text)
    navigate('/', {replace: true})
    openComposer({})
  })

  /* Hotkeys: n for a new post, / for search, j and k for the next and previous post. Not while typing. */
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    /* Accessibility: single-key shortcuts can be turned off (WCAG 2.1.4). */
    if (!settings.shortcuts) return
    /* Where the key really went: inside a component's own shadow DOM (the emoji picker's search box) the target is only the component. */
    const t = (e.composedPath()[0] ?? e.target) as HTMLElement | null
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    if (document.querySelector('dialog[open]')) return
    if (e.key === 'n') {
      e.preventDefault()
      openComposer({})
    } else if (e.key === '/') {
      e.preventDefault()
      openInDeck({kind: 'search'}, 'input[type="search"]')
    } else if (e.key === 'j' || e.key === 'k') {
      /* The next or previous post in the column in use (the one focus is in, else the last one used). */
      const active = document.activeElement
      const col = active?.closest<HTMLElement>('[data-box-id]') ?? activeColumnEl()
      const layers = col?.querySelectorAll<HTMLElement>('.col-layer:not(.under)')
      const feed = layers?.[layers.length - 1]?.querySelector<HTMLElement>('[role="feed"]')
      if (!feed) return
      if (stepPost(feed, active && feed.contains(active) ? active : null, e.key === 'j' ? 1 : -1)) e.preventDefault()
    }
  }
  document.addEventListener('keydown', onKey)
  /* Focus never hides under a floating player window (WCAG 2.4.11). */
  onCleanup(keepFocusClearOfFloating())
  onCleanup(() => document.removeEventListener('keydown', onKey))

  return (
    <div class="shell">
      <Backdrop />
      <a class="skip" href="#main">
        Skip to content
      </a>
      {/* The page's one top heading; each column's title is a heading under it. */}
      <h1 class="sr">Zenith Social</h1>
      <Show when={!phone()}>
      <header class="topbar">
        <Show when={!guest} fallback={<GuestNav />}>
        <nav class="topnav" aria-label="Main">
            <Show when={!me.error && me()}>
              {(p) => (
                <span class="me-wrap">
                  <A href={profilePath(p().handle)} class="me">
                    <Avatar profile={p()} size={28} noCard />
                    <span class="sr">Your profile</span>
                  </A>
                  {/* The handle opens the account menu: switch account, add one. */}
                  <Menu
                    label={`Accounts, signed in as @${p().handle}`}
                    class="me-menu menu-start"
                    items={accountItems()}
                    button={
                      <>
                        <span class="me-handle">@{p().handle}</span>
                        <span class="me-caret" aria-hidden="true">▾</span>
                      </>
                    }
                  />
                </span>
              )}
            </Show>
            {/* Chats and Search open (or come into view) as columns of their own. */}
            <button type="button" class="navlink btn-plain" onClick={() => openInDeck({kind: 'messages'})}>
              <ChatIcon />
              <span class="sr">Chats</span>
              <Show when={chatUnread() > 0}>
                <span class="badge" aria-hidden="true">
                  {chatUnread() > 99 ? '99+' : chatUnread()}
                </span>
                <span class="sr">, {chatUnread()} unread</span>
              </Show>
            </button>
            <button type="button" class="navlink btn-plain" onClick={() => openInDeck({kind: 'search'}, 'input[type="search"]')}>
              <SearchIcon />
              <span class="sr">Search</span>
            </button>
            {/* Moderation tools (Settings): the inbox first among them, with what's new in it on the badge. */}
            <button type="button" class="navlink btn-plain" onClick={() => openRoute('/moderation')}>
              <ShieldIcon />
              <span class="sr">Moderation</span>
              {/* A dot, no number: something new in the inbox (a moderator's answer, an action, your standing). */}
              <Show when={inboxUnreadTotal() > 0}>
                <span class="badge badge-dot" aria-hidden="true" />
                <span class="sr">, new</span>
              </Show>
            </button>
            <a href="/settings" class="navlink" classList={{active: settingsCurrent()}} aria-current={settingsCurrent() ? 'page' : undefined}>
              <GearIcon />
              <span class="sr">Settings</span>
            </a>
            {/* Opens (or brings into view) the Notifications column, and brings in what's new. */}
            <button
              type="button"
              class="navlink btn-plain"
              onClick={() => {
                openInDeck({kind: 'notifications'})
                askNotificationsRefresh()
              }}
            >
              <BellIcon />
              <span class="sr">Notifications</span>
              <Show when={unreadCount() > 0}>
                <span class="badge" aria-hidden="true">
                  {unreadLabel(unreadCount(), unreadAtLeast())}
                </span>
                <span class="sr">, {unreadCount()}{unreadAtLeast() ? ' or more' : ''} unread</span>
              </Show>
            </button>
            <button type="button" class="btn primary" onClick={() => openComposer({})}>
              New post
            </button>
          </nav>
        </Show>
        {/*
         * Search, at the bar's right end: what you type opens in a Search
         * column of its own. The music strip may sit over it when it's
         * moved there, as over the logo.
         */}
        <TopSearch />
        {/* The music player, where you put it along the header (unless it's floating or in the left menu). */}
        <Show when={ampAllowed() && musicPlace() === 'header'}>
          <MusicStrip />
        </Show>
        {/* The logo only: not a link, so the music strip in the header can sit over it without hiding anything focusable (WCAG 2.4.11). The page's name is the hidden h1 and the tab title. */}
        <span class="brand" aria-hidden="true">
          <ZenithLogo />
        </span>
      </header>
      </Show>
      {/* This account's sign-in ended while the app was open. */}
      <Show when={!guest && lostSession()?.did === api.did}>
        <div class="session-lost" role="alert">
          <span>Your sign-in ended, so actions like liking and posting won’t go through. Sign in again to keep going; you’ll come straight back.</span>
          <button type="button" class="btn primary" onClick={() => void signIn(bridge.clients.handle).catch(() => {})}>
            Sign in again
          </button>
        </div>
      </Show>
      {/* The playing song's window, once for the whole app, so music carries on everywhere. */}
      <Show when={ampAllowed()}>
        <MusicWindow />
        <MusicStage />
        <MusicDropHints />
      </Show>
      <LinkWarningDialog />
      <SignInDialog open={signInOpen()} onClose={() => setSignInOpen(false)} current={api.did || undefined} />
      {/* A phone: one page at a time, with tabs along the bottom (screens/Phone.tsx). Wider: the columns. */}
      <Show
        when={phone()}
        fallback={
          <div class="deck-row">
            <MenuColumn />
            <main id="main" class="deck" tabIndex={-1} aria-label="Columns" onPointerDown={panDeck}>
              <Columns page={() => props.children} />
            </main>
          </div>
        }
      >
        <main id="main" class="phone-main" tabIndex={-1}>
          <PhoneLayout me={me.error ? undefined : me()} accountItems={accountItems} page={() => props.children} />
        </main>
      </Show>
      <Lightbox />
      <LabelInfoHost />
      <SystemAccountsAnnouncer />
      <Show when={!isGuest()}>
        <ActAsRoot />
      </Show>
      <div class="toast-region" role="status" aria-live="polite">
        <Show when={posted()} keyed>
          {(p) => (
            <div class="toast toast-posted" onMouseEnter={() => holdPosted(true)} onMouseLeave={() => holdPosted(false)} onFocusIn={() => holdPosted(true)} onFocusOut={() => holdPosted(false)}>
              <span class="toast-posted-icon" aria-hidden="true">
                <CheckIcon />
              </span>
              <span class="toast-posted-text">{p.text}</span>
              <Show when={p.uri}>
                {(uri) => (
                  <button
                    type="button"
                    class="btn toast-view"
                    onClick={() => {
                      clearPosted()
                      openRoute(postPath(uri()))
                    }}
                  >
                    View<span class="sr"> your post</span>
                  </button>
                )}
              </Show>
            </div>
          )}
        </Show>
        {/* What screen readers hear: confirmations (never shown) and errors (shown only for a second). */}
        <span class="sr">{announcement()}</span>
        <Show when={interactionError()}>
          {(msg) => (
            <div class="toast" aria-hidden="true" onMouseEnter={() => holdToast(true)} onMouseLeave={() => holdToast(false)} onFocusIn={() => holdToast(true)} onFocusOut={() => holdToast(false)}>
              <span>{msg()}</span>
            </div>
          )}
        </Show>
      </div>
      <ContextMenuHost />
    </div>
  )
}

/* Signed out: search and settings, then signing in or making an account. */
function GuestNav() {
  return (
    <nav class="topnav" aria-label="Main">
      <button type="button" class="navlink btn-plain" onClick={() => openInDeck({kind: 'search'}, 'input[type="search"]')}>
        <SearchIcon />
        <span class="sr">Search</span>
      </button>
      <a href="/settings" class="navlink" classList={{active: settingsCurrent()}} aria-current={settingsCurrent() ? 'page' : undefined}>
        <GearIcon />
        <span class="sr">Settings</span>
      </a>
      <button type="button" class="btn primary" onClick={() => setSignInOpen(true)}>
        Sign in
      </button>
      <button type="button" class="btn" onClick={() => void signUp()}>
        Create account
      </button>
    </nav>
  )
}


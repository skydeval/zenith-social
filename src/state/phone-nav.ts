import {createRoot, createSignal} from 'solid-js'

/*
 * The phone layout's navigation, on a phone browser:
 * a bar of tabs along the bottom, each tab one full-screen page, and
 * whatever you open from a page opening on top of it. Every step (a tab
 * changed, a page opened on top) is a step in the browser's history, so
 * Back (the app's, the browser's, or the phone's edge swipe) undoes the
 * last one: the page on top closes, or the tab you were on comes back.
 *
 * The desktop's columns are untouched: the phone's pages are its own.
 */
export type PhoneTab = 'home' | 'search' | 'messages' | 'notifications' | 'profile'

const KEY = 'hzStep'

type Step = {kind: 'tab'; from: PhoneTab; to: PhoneTab} | {kind: 'feed'; from: string; to: string} | {kind: 'push'; box: string} | {kind: 'over'; hide: () => void; show: () => void}

const nav = createRoot(() => {
  const [tab, setTab] = createSignal<PhoneTab>('home')
  /* Home's feed in view: its saved-feed id. */
  const [feed, setFeed] = createSignal<string>()
  const [drawer, setDrawer] = createSignal(false)
  return {tab, setTab, feed, setFeed, drawer, setDrawer}
})

export const phoneTab = nav.tab
export const phoneFeed = nav.feed
export const drawerOpen = nav.drawer
export const setDrawerOpen = nav.setDrawer

/* The steps taken, by their number in history (history.state[KEY]). */
const steps = new Map<number, Step>()
let at = 0
let started = false

/* The pages, by box id: each opens things on top of itself, and closes the one on top. */
export type PhonePushable = {kind: 'post'; uri: string} | {kind: 'route'; path: string}
type Page = {back: () => void; push: (v: PhonePushable) => void; toTop: () => void; reset: () => void}
const pages = new Map<string, Page>()
/** Open on top of the page with this box id. */
export const pushOnPhonePage = (box: string, v: PhonePushable) => pages.get(box)?.push(v)
/** Whether the page with this box id is drawn (so something can open on top of it). */
export const hasPhonePage = (box: string) => pages.has(box)
/** The page's view on top back to its start (a tab tapped again). */
export const phonePageToTop = (box: string) => (left(), pages.get(box)?.toTop())

/**
 * The page with this box id back to itself, however deep you'd gone: every
 * page opened on top closes at once, and its own view goes to the top.
 * Their history steps go too: the ones last in history are stepped back
 * over, and any further back are forgotten, so Back never closes a page
 * that's no longer there.
 */
export function resetPhonePage(box: string) {
  const mine = (n: number) => {
    const s = steps.get(n)
    return s?.kind === 'push' && s.box === box
  }
  let n = at
  while (n > 0 && mine(n)) n -= 1
  const rewind = at - n
  for (const k of [...steps.keys()]) if (mine(k)) steps.delete(k)
  left()
  pages.get(box)?.reset()
  if (rewind) history.go(-rewind)
}
export function registerPhonePage(box: string, page: Page) {
  pages.set(box, page)
  return () => {
    if (pages.get(box) === page) pages.delete(box)
  }
}

/*
 * A page laid over every tab (Zenith Amp's video page): shown as a step
 * Back undoes, and set aside whenever you go anywhere else (a tab, a page
 * opened, a feed), with what it holds carrying on unseen.
 */
const leaving = new Set<() => void>()
/** Called whenever you go somewhere in the phone layout. Returns the stop. */
export function onPhoneLeave(f: () => void) {
  leaving.add(f)
  return () => void leaving.delete(f)
}
const left = () => leaving.forEach((f) => f())
/** An over-page was shown (Back hides it; Forward shows it again). */
export function phoneOverShown(hide: () => void, show: () => void) {
  nav.setDrawer(false)
  record({kind: 'over', hide, show})
}

const state = () => (history.state && typeof history.state === 'object' ? history.state : {}) as Record<string, unknown>

function record(step: Step) {
  at += 1
  steps.set(at, step)
  /* Anything after it (from going back) is gone, as in the browser. */
  for (const n of [...steps.keys()]) if (n > at) steps.delete(n)
  history.pushState({...state(), [KEY]: at}, '')
}

function undo(step: Step) {
  if (step.kind === 'over') return step.hide()
  if (step.kind === 'tab') nav.setTab(step.from)
  else if (step.kind === 'feed') nav.setFeed(step.from)
  else pages.get(step.box)?.back()
}
function redo(step: Step) {
  if (step.kind === 'over') return step.show()
  if (step.kind === 'tab') nav.setTab(step.to)
  else if (step.kind === 'feed') nav.setFeed(step.to)
  /* A page closed by Back can't be opened again by Forward: it stays closed. */
}

const onPop = (e: PopStateEvent) => {
  const n = (e.state as Record<string, unknown> | null)?.[KEY]
  if (typeof n !== 'number') return
  nav.setDrawer(false)
  while (at > n) {
    const s = steps.get(at)
    if (s) undo(s)
    at -= 1
  }
  while (at < n) {
    at += 1
    const s = steps.get(at)
    if (s) redo(s)
  }
}

/** While the phone layout is on: history steps are followed. Returns the stop. */
export function startPhoneNav(): () => void {
  if (!started) {
    started = true
    const n = state()[KEY]
    at = typeof n === 'number' ? n : 0
    history.replaceState({...state(), [KEY]: at}, '')
  }
  window.addEventListener('popstate', onPop)
  return () => window.removeEventListener('popstate', onPop)
}

/** Go to a tab (a step Back undoes). */
export function goToTab(t: PhoneTab) {
  nav.setDrawer(false)
  left()
  const from = nav.tab()
  if (from === t) return
  record({kind: 'tab', from, to: t})
  nav.setTab(t)
}

/** Show one of Home's feeds (a step Back undoes), on the Home tab. */
export function showHomeFeed(id: string) {
  goToTab('home')
  const from = nav.feed()
  if (!from) return void nav.setFeed(id)
  if (from === id) return
  record({kind: 'feed', from, to: id})
  nav.setFeed(id)
}
export const setHomeFeedQuietly = (id: string) => nav.setFeed(id)

/** A page was opened on top in the page with this box id (Back closes it). */
export function phonePushed(box: string) {
  nav.setDrawer(false)
  left()
  record({kind: 'push', box})
}

/** The app's own Back: the browser's, so both stay in step. */
export const phoneBack = () => history.back()

/**
 * A viewer over everything (an image, a full-screen video): Back closes it
 * instead of leaving the page under it. Returns what to call when it closes
 * some other way, which takes its Back step away again.
 */
export function phoneViewerShown(hide: () => void): () => void {
  let open = true
  phoneOverShown(
    () => {
      if (!open) return
      open = false
      hide()
    },
    () => {},
  )
  return () => {
    if (!open) return
    open = false
    phoneBack()
  }
}

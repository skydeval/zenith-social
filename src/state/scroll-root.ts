import {createContext, createRenderEffect, createSignal, onCleanup, type Setter, type Signal, useContext} from 'solid-js'

/*
 * The element a screen scrolls in. In the column deck each column scrolls
 * on its own; without a column, the window does.
 */
export const ScrollRoot = createContext<() => HTMLElement | undefined>(() => undefined)

export function useScrollRoot() {
  const root = useContext(ScrollRoot)
  return {
    root,
    top: () => root()?.scrollTop ?? window.scrollY,
    scrollTo: (y: number) => {
      const el = root()
      if (el) el.scrollTop = y
      else window.scrollTo(0, y)
    },
  }
}

/*
 * A column's refresh button: the feed shown in the column registers how to
 * go back to its top and read it again (and whether it's at it now).
 */
export type Refresher = {run: () => unknown; busy: () => boolean}
export const ColumnRefresh = createContext<Setter<Refresher | undefined>>()

/**
 * Makes `r` what refreshes here until the calling component goes; then gives
 * back the one it took over (a thread opened over a feed hands the feed's
 * back), unless another has registered since (a profile's tabs swap feeds:
 * the old one's going must not take the new one's button).
 */
export function registerRefresher(register: Setter<Refresher | undefined> | undefined, r: Refresher) {
  if (!register) return
  let before: Refresher | undefined
  register((cur) => {
    before = cur
    return r
  })
  onCleanup(() => register((cur) => (cur === r ? before : cur)))
}

/** The column's refresh button, and what pulling the page down does on a phone. */
export function useColumnRefresher(r: Refresher) {
  registerRefresher(useContext(ColumnRefresh), r)
  registerRefresher(useContext(PullRefresh)?.set, r)
}

/*
 * Whether the layer a screen is in has finished sliding into place. A
 * screen holds back content that arrives during the slide (a thread's
 * replies), so the slide isn't interrupted redrawing it.
 */
export const LayerSettled = createContext<() => boolean>(() => true)

/*
 * A phone page pulled down to refresh (components/PullToRefresh). A page
 * that says how it's read again (usePullRefresher, or a column's refresh
 * button) keeps its place; any other is built again from scratch, with what
 * it chose to keep (keptSignal) put back.
 */
export type PullPage = {set: Setter<Refresher | undefined>; also: Set<() => unknown>; kept: Map<string, unknown>}
export const PullRefresh = createContext<PullPage>()

/** How this page is read again when it's pulled down, with no button for it on the desktop's columns. */
export function usePullRefresher(r: Refresher) {
  registerRefresher(useContext(PullRefresh)?.set, r)
}

/* What a column's refresh button reads again besides its feed (a profile's header). */
export const ColumnAlso = createContext<Set<() => unknown>>()

/** Read again along with whatever the page refreshes (a profile's header, with the feed under it): pulled down, or the column's refresh button. */
export function usePullAlso(f: () => unknown) {
  for (const also of [useContext(PullRefresh)?.also, useContext(ColumnAlso)]) {
    if (!also) continue
    also.add(f)
    onCleanup(() => also.delete(f))
  }
}

/** A signal that keeps its value when the page is built again (which of its tabs is shown). */
export function keptSignal<T>(key: string, initial: T): Signal<T> {
  const kept = useContext(PullRefresh)?.kept
  const s = createSignal<T>(kept?.has(key) ? (kept.get(key) as T) : initial)
  if (kept) createRenderEffect(() => void kept.set(key, s[0]()))
  return s
}

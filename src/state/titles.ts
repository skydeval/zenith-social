import {createContext, createRoot, createSignal, useContext} from 'solid-js'

/*
 * Titles. A screen names what it shows ("Post by @alice.test", "@bob.test",
 * "Settings"); that name heads its column, and while you're working in that
 * column it's the browser tab's title too:
 * "(3) Post by @alice.test — Zenith", the number being unread
 * notifications.
 */

/** Given by each layer of a column: where its screen's title goes. */
export const LayerTitle = createContext<(title: string | undefined) => void>()

/**
 * Name what this screen shows. Call it from the screen's component or from an
 * effect or onMount inside it (it finds its column through the owner tree).
 */
export function setScreenTitle(title: string | undefined) {
  useContext(LayerTitle)?.(title)
}

const state = createRoot(() => {
  const [page, setPage] = createSignal<string>()
  return {page, setPage}
})

/** What the tab is about: the name of the column in use. Reactive. */
export const tabPage = state.page
export const setTabPage = state.setPage

/** The browser tab's title: the page's name, the app's name, and the unread count in front. */
export function tabTitle(page: string | undefined, unread: number, atLeast = false): string {
  const label = unread > 999 ? '999+' : unread > 0 ? `${Math.floor(unread)}${atLeast ? '+' : ''}` : ''
  return `${label ? `(${label}) ` : ''}${page ? `${page} — ` : ''}Zenith Social`
}

/** A hashtag a screen shows, and how: for its column's menu (Pin as a feed). */
export type ShownTag = {tag: string; sort: 'top' | 'latest'; author?: string}
/** Given by each layer of a column: where its screen says which hashtag it shows. */
export const LayerTag = createContext<(t: ShownTag | undefined) => void>()
/** The setter for this screen's column (call while the component is set up). */
export function useShownTag(): ((t: ShownTag | undefined) => void) | undefined {
  return useContext(LayerTag)
}

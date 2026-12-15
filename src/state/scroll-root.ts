import {createContext, onCleanup, type Setter, useContext} from 'solid-js'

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
export type Refresher = {run: () => void; busy: () => boolean}
export const ColumnRefresh = createContext<Setter<Refresher | undefined>>()

/**
 * Makes `r` the column's refresh button until the calling component goes;
 * then gives back the one it took over (a thread opened over a feed hands the
 * feed's back), unless another has registered since (a profile's tabs swap
 * feeds: the old one's going must not take the new one's button).
 */
export function useColumnRefresher(r: Refresher) {
  const register = useContext(ColumnRefresh)
  if (!register) return
  let before: Refresher | undefined
  register((cur) => {
    before = cur
    return r
  })
  onCleanup(() => register((cur) => (cur === r ? before : cur)))
}

/*
 * Whether the layer a screen is in has finished sliding into place. A
 * screen holds back content that arrives during the slide (a thread's
 * replies), so the slide isn't interrupted redrawing it.
 */
export const LayerSettled = createContext<() => boolean>(() => true)

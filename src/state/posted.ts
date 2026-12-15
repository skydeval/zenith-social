import {createRoot, createSignal} from 'solid-js'

/*
 * "Your post was sent", with View, as the shared toast after posting: its own
 * kind, apart from errors and notices. It clears itself after two seconds,
 * but never while the pointer or focus is on it (WCAG 2.2.1).
 */
export type Posted = {id: number; text: string; uri?: string}

const POSTED_MS = 2_000
const state = createRoot(() => {
  const [posted, setPosted] = createSignal<Posted>()
  return {posted, setPosted}
})
let seq = 0
let timer: ReturnType<typeof setTimeout> | undefined
let held = false

function arm() {
  if (timer) clearTimeout(timer)
  timer = undefined
  if (held || !state.posted()) return
  timer = setTimeout(() => state.setPosted(undefined), POSTED_MS)
}

export const posted = state.posted

/** Say a post was sent; `uri` gives it a View button (none for a post with no address back). */
export function showPosted(text: string, uri?: string) {
  /* Only a toast with View; without an address to open it's read out, not shown. */
  if (!uri) {
    void import('./interactions').then((m) => m.showMessage(text))
    return
  }
  state.setPosted({id: ++seq, text, uri})
  arm()
}

export function clearPosted() {
  state.setPosted(undefined)
  held = false
  arm()
}

/** The pointer or focus is on it (true) or has left (false): the timer waits meanwhile. */
export function holdPosted(on: boolean) {
  held = on
  arm()
}

import type {QueryClient} from '@tanstack/query-core'
import {createEffect, createRoot, createSignal, type JSX, onCleanup, onMount, Show} from 'solid-js'

import {PULL_AT, pullKind, pullLength} from '../lib/pull'
import {useApp} from '../state/api-context'
import {announceDeck} from '../state/deck'
import {showMessage} from '../state/interactions'
import {PullRefresh, type Refresher} from '../state/scroll-root'
import {RefreshIcon} from './Icons'

/* Shown at least this long, so a quick refresh is still seen to have happened. */
const SHOWN_MS = 500
/* A refresh that hasn't said it's over by now is left to finish by itself. */
const GIVE_UP_MS = 20_000
/* Where a finger moving down means something else. */
const NOT_HERE = 'dialog, [role="dialog"], [role="slider"], [role="menu"], input[type="range"], iframe'

const idle = (r: Refresher) =>
  new Promise<void>((done) =>
    createRoot((dispose) => {
      const end = () => (clearTimeout(timer), dispose(), done())
      const timer = setTimeout(end, GIVE_UP_MS)
      createEffect(() => !r.busy() && queueMicrotask(end))
    }),
  )

/** Something typed in `layer` and still there, which building the page again would lose. */
function typedIn(layer: HTMLElement | undefined, typed: Set<Element>): boolean {
  return [...typed].some((el) => layer?.contains(el) && !!((el as HTMLInputElement).value ?? el.textContent))
}

/**
 * One phone page, refreshed by pulling it down from its top, or by the
 * Refresh button a screen reader or keyboard finds at its start (a pull is a
 * gesture not everyone can make).
 */
export function PullToRefresh(props: {layer: () => HTMLElement | undefined; children: JSX.Element}) {
  const {bridge} = useApp()
  const [refresher, set] = createSignal<Refresher>()
  const also = new Set<() => unknown>()
  const [round, setRound] = createSignal({n: 0})
  const [pull, setPull] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const typed = new Set<Element>()

  const refresh = async () => {
    if (busy()) return
    const r = refresher()
    if (!r && typedIn(props.layer(), typed)) return showMessage('Not refreshed, so what you’ve typed isn’t lost.')
    setBusy(true)
    announceDeck('Refreshing')
    const shown = new Promise((done) => setTimeout(done, SHOWN_MS))
    try {
      if (r) {
        await Promise.allSettled([r.run(), ...[...also].map((f) => f())])
        await idle(r)
      } else {
        /* Nothing answers from what was read before. */
        void (bridge.clients.queryClient as QueryClient).invalidateQueries({refetchType: 'none'})
        typed.clear()
        setRound({n: round().n + 1})
      }
      await shown
    } finally {
      setBusy(false)
      announceDeck('Refreshed')
    }
  }

  onMount(() => {
    const el = props.layer()
    if (!el) return
    let from: {x: number; y: number} | undefined
    let pulling = false
    const start = (e: TouchEvent) => {
      from = undefined
      pulling = false
      const t = e.target as HTMLElement
      if (busy() || e.touches.length !== 1 || el.scrollTop > 0 || t.closest?.(NOT_HERE)) return
      /* Inside something that scrolls by itself and isn't at its own top. */
      for (let n: HTMLElement | null = t; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return
      from = {x: e.touches[0]!.clientX, y: e.touches[0]!.clientY}
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      if (e.touches.length !== 1) return stop()
      const dx = e.touches[0]!.clientX - from.x
      const dy = e.touches[0]!.clientY - from.y
      if (!pulling) {
        const kind = pullKind(dx, dy)
        if (!kind) return
        if (kind === 'other') return void (from = undefined)
        pulling = true
      }
      if (e.cancelable) e.preventDefault()
      setPull(pullLength(dy))
    }
    const stop = () => {
      from = undefined
      pulling = false
      setPull(0)
    }
    const end = () => {
      const go = pulling && pull() >= PULL_AT
      stop()
      if (go) void refresh()
    }
    /*
     * The move listener can hold up a scroll while it decides, so it's only
     * there while the page is at its top: scrolling anywhere else never waits.
     */
    let watching = false
    const watch = () => {
      const top = el.scrollTop <= 0
      if (top === watching) return
      watching = top
      if (top) el.addEventListener('touchmove', move, {passive: false})
      else el.removeEventListener('touchmove', move)
    }
    const onInput = (e: Event) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || t.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"])')) typed.add(t)
    }
    watch()
    el.addEventListener('scroll', watch, {passive: true})
    el.addEventListener('touchstart', start, {passive: true})
    el.addEventListener('touchend', end, {passive: true})
    el.addEventListener('touchcancel', stop, {passive: true})
    el.addEventListener('input', onInput)
    onCleanup(() => {
      el.removeEventListener('scroll', watch)
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', stop)
      el.removeEventListener('input', onInput)
    })
  })

  const length = () => (busy() ? PULL_AT : pull())
  return (
    <>
      <button type="button" class="btn pull-btn" aria-disabled={busy()} onClick={() => void refresh()}>
        Refresh this page
      </button>
      <div
        class="pull-sign"
        classList={{pulling: pull() > 0, busy: busy(), ready: pull() >= PULL_AT}}
        style={{'--pull': `${length()}px`, '--turn': `${length() * 3}deg`, opacity: Math.min(1, length() / 30)}}
        aria-hidden="true"
      >
        <RefreshIcon />
      </div>
      <PullRefresh.Provider value={{set, also, kept: new Map()}}>
        <Show when={round()} keyed>
          {(_) => props.children}
        </Show>
      </PullRefresh.Provider>
    </>
  )
}

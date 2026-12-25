import {batch, createSignal, type JSX, onCleanup, onMount, Show} from 'solid-js'
import {Dynamic} from 'solid-js/web'

/*
 * One row of a long list that only keeps its content while it's near the
 * screen. Scrolled well away, its content is taken out of the page and a box
 * of the same height stands in, so nothing moves; coming back near, it's put
 * back. A list a long way down keeps the page light, however far you go.
 *
 * - The stand-in holds the row's words in a `hidden="until-found"` box, so
 *   the browser's find-in-page still finds them and brings the row back.
 *   Where the browser can't search such a box, rows are always kept.
 * - A row is kept while it holds keyboard focus, an open menu or dialog, or
 *   a video that's playing or popped out (taking it out would stop it).
 * - `articles`: how many posts the stand-in counts for, so the feed's
 *   numbering (aria-posinset) stays right.
 * - `as="li"` makes the row a list item itself (in a list), with `classList`
 *   on it.
 */

/* How far beyond the column's visible part rows are kept, above and below. */
const KEEP_MARGIN = '2500px 0px'

/* Whether find-in-page searches hidden="until-found" content; without it, stand-ins would hide words from it. */
const untilFound = typeof document !== 'undefined' && 'onbeforematch' in document.body

/* A row's answer to coming near or going: measured first, then (if it goes) what to do once every row has been measured. */
type Near = (near: boolean) => (() => void) | void
type Watcher = {io: IntersectionObserver; rows: Map<Element, Near>}
const watchers = new Map<Element | null, Watcher>()

/*
 * One observer per scrolling root, shared by its rows. Every row that goes
 * is measured before any is taken out: measuring after a change lays the
 * whole page out again, once per row.
 */
function watch(root: Element | null, el: Element, on: Near): () => void {
  let w = watchers.get(root)
  if (!w) {
    const rows = new Map<Element, Near>()
    const io = new IntersectionObserver(
      (entries) => {
        const after = entries.map((e) => rows.get(e.target)?.(e.isIntersecting))
        batch(() => after.forEach((f) => f?.()))
      },
      {root, rootMargin: KEEP_MARGIN},
    )
    w = {io, rows}
    watchers.set(root, w)
  }
  w.rows.set(el, on)
  w.io.observe(el)
  const mine = w
  return () => {
    mine.io.unobserve(el)
    mine.rows.delete(el)
    if (!mine.rows.size) {
      mine.io.disconnect()
      if (watchers.get(root) === mine) watchers.delete(root)
    }
  }
}

/** Whether taking this row's content out now would interrupt something. */
function busy(el: HTMLElement): boolean {
  const active = document.activeElement
  if (active && active !== document.body && el.contains(active)) return true
  if (el.querySelector('[data-popped], dialog[open], [aria-expanded="true"]')) return true
  return [...el.querySelectorAll('video')].some((v) => !v.paused)
}

export function VirtualRow(props: {root: () => Element | null | undefined; children: JSX.Element; as?: 'div' | 'li'; classList?: Record<string, boolean>}) {
  const [shown, setShown] = createSignal(true)
  let el: HTMLElement | undefined
  let height = 0
  let text = ''
  let articles = 0

  const near = (isNear: boolean): (() => void) | void => {
    if (!el) return
    if (isNear) {
      if (!shown()) return () => setShown(true)
      return
    }
    if (!shown() || !untilFound || busy(el)) return
    const h = el.offsetHeight
    /* Not laid out (a hidden column): nothing to measure, so it stays. */
    if (!h) return
    const t = el.innerText
    const a = el.querySelectorAll('article.post').length
    return () => {
      height = h
      text = t
      articles = a
      setShown(false)
    }
  }

  onMount(() => {
    if (!el || !untilFound) return
    onCleanup(watch(props.root() ?? null, el, near))
  })

  return (
    <Dynamic component={props.as ?? 'div'} ref={(e: HTMLElement) => (el = e)} class="vrow" classList={props.classList} data-articles={shown() ? undefined : String(articles)}>
      <Show
        when={shown()}
        fallback={
          <div class="vrow-stand-in" style={{height: `${height}px`}}>
            {/* Found by find-in-page: the row comes back, and the browser scrolls to the match in it. */}
            <div
              ref={(box) => {
                box.setAttribute('hidden', 'until-found')
                box.addEventListener('beforematch', () => setShown(true), {once: true})
              }}
            >
              {text}
            </div>
          </div>
        }
      >
        {props.children}
      </Show>
    </Dynamic>
  )
}

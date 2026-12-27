import {routeName} from '../lib/route-name'
import {isHidden, postPath} from '../lib/paths'
import {createRoot, createSignal} from 'solid-js'
import {scrollBehavior} from '../lib/motion'

import {
  type BoxContent,
  clampWidth,
  COL,
  MENU,
  savedClosed,
  savedMenuWidth,
  closeBox,
  closeSide,
  composeSlot,
  insertBox,
  insertCompose,
  makeBox,
  reorderTarget,
  contentKey,
  fromSaved,
  indexOf,
  moveBox,
  openBox,
  openNext,
  placeBox,
  type Slot,
  type SavedDeck,
  toSaved,
  withPage,
  type Engagement,
} from '../lib/deck'

/*
 * The column deck for the signed-in account, kept in this browser (the
 * app's own storage). Changes announce
 * themselves for screen readers.
 */
const key = (did: string) => `zenith:deck:${did}`

const store = createRoot(() => {
  const [slots, setSlots] = createSignal<Slot[]>(fromSaved(undefined))
  const [announce, setAnnounce] = createSignal('')
  /** Which column should take focus and scroll into view next. */
  const [menuWidth, setMenuWidth] = createSignal(MENU.initial)
  const [closed, setClosed] = createSignal<string[]>([])
  const [focusId, setFocusId] = createSignal<{id: string; sel?: string; stay?: boolean}>()
  return {slots, setSlots, announce, setAnnounce, focusId, setFocusId, menuWidth, setMenuWidth, closed, setClosed}
})

let did: string | undefined

export const deckSlots = store.slots
export const deckAnnouncement = store.announce
export const deckFocusId = store.focusId
export const clearDeckFocus = () => store.setFocusId(undefined)

export function loadDeck(account: string, fallback?: SavedDeck) {
  did = account
  let saved: unknown
  try {
    const raw = localStorage.getItem(key(account))
    saved = raw ? JSON.parse(raw) : undefined
  } catch {
    saved = undefined
  }
  store.setSlots(fromSaved(saved, fallback))
  store.setMenuWidth(savedMenuWidth(saved))
  store.setClosed(savedClosed(saved))
}

/** The menu's drawers: open unless shut. */
export const drawerOpen = (name: string) => !store.closed().includes(name)
export function setDrawerOpen(name: string, open: boolean) {
  const rest = store.closed().filter((n) => n !== name)
  store.setClosed(open ? rest : [...rest, name])
  persist()
}

export const menuWidth = store.menuWidth

function commit(next: Slot[]) {
  store.setSlots(next)
  persist()
}

/*
 * An Umbrae thread's column is kept as its link (`/profile/<author>/hpost/<rkey>`),
 * never its hidden address, so it comes back on reload without its group
 * being written to the device.
 */
function keepable(s: Slot): Slot {
  if (s.kind !== 'post' || !isHidden(s.uri)) return s
  const {uri, ...rest} = s
  return {...rest, kind: 'route', path: postPath(uri)} as Slot
}

function persist() {
  if (!did) return
  try {
    localStorage.setItem(key(did), JSON.stringify(toSaved(store.slots().map(keepable), store.menuWidth(), store.closed())))
  } catch {
    /* Storage full or blocked: the layout still works for this visit. */
  }
}

/* Widths change while dragging; they're kept once the drag or key press ends. */
let widthTimer: ReturnType<typeof setTimeout> | undefined
const persistSoon = () => {
  clearTimeout(widthTimer)
  widthTimer = setTimeout(persist, 250)
}

export function setMenuWidth(w: number) {
  store.setMenuWidth(clampWidth(w, MENU))
  persistSoon()
}

/** Kept on the box itself, so the column isn't re-created (and reloaded) when it changes. */
export function setBoxWidth(box: Slot, w: number) {
  if (box.kind === 'empty') return
  box.width = clampWidth(w, COL)
  persistSoon()
}

export function setBoxLive(box: Slot, live: boolean) {
  if (box.kind === 'empty') return
  if (live) box.live = true
  else delete box.live
  persist()
}

export function setBoxPinned(box: Slot, pinned: boolean) {
  if (box.kind === 'empty') return
  if (pinned) box.pinned = true
  else delete box.pinned
  persist()
  say(`${nameOf(box)} ${pinned ? 'pinned' : 'unpinned'}`)
}

/** Close every unpinned column to one side of column `i` (or every other one); the rest closes up to the left. */
export function closeSideInDeck(i: number, side: 'left' | 'right' | 'others') {
  const before = store.slots()
  const next = closeSide(before, i, side)
  if (next === before) return
  commit(next)
  const box = before[i]
  if (box) store.setFocusId({id: box.id})
  say(side === 'others' ? 'Closed the other columns' : `Closed the columns to the ${side}`)
}

export const nameOf = (c: BoxContent | Slot, pageTitle = 'Page') =>
  c.kind === 'feed' || c.kind === 'list'
    ? c.name
    : c.kind === 'page'
      ? pageTitle
      : c.kind === 'engagement'
        ? ENGAGEMENT_NAMES[c.of]
        : c.kind === 'route'
          ? routeName(c.path)
          : FIXED_NAMES[c.kind]

const ENGAGEMENT_NAMES = {'liked-by': 'Liked by', 'reposted-by': 'Reposted by', quotes: 'Quotes'} as const

const FIXED_NAMES = {
  following: 'Following',
  notifications: 'Notifications',
  messages: 'Chats',
  search: 'Search',
  saved: 'Saved posts',
  playlists: 'Playlists',
  video: 'Video',
  compose: 'Reply',
  post: 'Post',
  empty: 'Empty column',
} as const

/** Read out through the deck's live region. */
export const announceDeck = (text: string) => say(text)

const say = (text: string) => {
  /* Same words twice still announce: clear first. */
  store.setAnnounce('')
  queueMicrotask(() => store.setAnnounce(text))
}

export function isOpen(c: BoxContent) {
  return indexOf(store.slots(), c) >= 0
}

/** Open in the first empty column (or show it where it's already open). `sel`: what in it gets focus, rather than its title. */
/*
 * While the phone layout is on, opening anything goes to its pages instead
 * of the columns (screens/Phone.tsx), and new posts to its full-screen
 * composer. The columns stay as they were for a wider screen.
 */
type PhoneOpener = {open: (c: BoxContent, sel?: string) => void; composeId: string}
let phoneOpener: PhoneOpener | undefined
export const setPhoneOpener = (o: PhoneOpener | undefined) => void (phoneOpener = o)

export function openInDeck(c: BoxContent, sel?: string) {
  if (phoneOpener) return phoneOpener.open(c, sel)
  const r = openBox(store.slots(), c)
  const already = r.slots === store.slots()
  if (!already) commit(r.slots)
  store.setFocusId({id: r.slots[r.index]!.id, sel})
  say(already ? `${nameOf(c)} is open in column ${r.index + 2}` : `Opened ${nameOf(c)} in column ${r.index + 2}`)
}

/** A post opened from the column with this box id, in the column after it. */
export function openPostNext(fromId: string, uri: string) {
  if (phoneOpener) return phoneOpener.open({kind: 'post', uri})
  const from = store.slots().findIndex((s) => s.id === fromId)
  if (from < 0) return
  const r = openNext(store.slots(), from, {kind: 'post', uri})
  if (r.slots !== store.slots()) commit(r.slots)
  store.setFocusId({id: r.slots[r.index]!.id})
  say(`Opened the post in column ${r.index + 2}`)
}

/** A page of the app in a column of its own: beside the column it came from, or (from the menu or the top bar) at the left. */
export function openRoute(path: string, fromId?: string) {
  if (phoneOpener) return phoneOpener.open({kind: 'route', path})
  const from = fromId ? store.slots().findIndex((s) => s.id === fromId) : -1
  const c = {kind: 'route' as const, path, ...(from >= 0 ? {from: fromId} : {})}
  const r = from >= 0 ? openNext(store.slots(), from, c) : openBox(store.slots(), c)
  if (r.slots !== store.slots()) commit(r.slots)
  store.setFocusId({id: r.slots[r.index]!.id})
  say(`Opened ${nameOf(c)} in column ${r.index + 2}`)
}

/** Where the column with box id `id` sits now; -1 when it isn't open. */
export function columnIndexOf(id: string | undefined): number {
  return id ? store.slots().findIndex((s) => s.id === id) : -1
}

/*
 * Open `path` where a column was: beside it while it's still open, else in
 * its place (slot `at`, where it was when it was noted). On a phone, as any
 * page opens.
 */
export function openRouteWhere(path: string, colId: string | undefined, at: number) {
  if (phoneOpener || at < 0) return openRoute(path, colId)
  if (columnIndexOf(colId) >= 0) return openRoute(path, colId)
  const c = {kind: 'route' as const, path}
  const r = insertBox(store.slots(), at, c)
  commit(r.slots)
  store.setFocusId({id: r.id})
  say(`Opened ${nameOf(c)} in column ${r.index + 2}`)
}

/*
 * A sent reply's place: a "Loading…" column put where its composer was
 * (slot `at`), so the column never goes away, then swapped for the reply
 * once it's posted (or dropped if sending failed).
 */
export function holdPlace(at: number): string {
  const r = insertBox(store.slots(), at, {kind: 'route', path: '/sending'})
  commit(r.slots)
  return r.id
}

/** What the column `id` shows, swapped for `path`, in the same place. Opens it as usual if that column has gone. */
export function swapRoute(id: string, path: string) {
  const at = columnIndexOf(id)
  if (at < 0) return openRoute(path)
  const box = makeBox({kind: 'route', path})
  const next = [...store.slots()]
  next[at] = box
  commit(next)
  store.setFocusId({id: box.id})
  say(`Opened ${nameOf({kind: 'route', path})} in column ${at + 2}`)
}

/** Take the column `id` away without a word (a held place no longer needed). */
export function dropPlace(id: string) {
  const at = columnIndexOf(id)
  if (at >= 0) closeInDeck(at, true)
}

/** The compose column a new compose goes in (see composeSlot): its box id. */
export function composeColumnFor(fromId?: string): string {
  if (phoneOpener) return phoneOpener.composeId
  const r = composeSlot(store.slots(), fromId)
  if (r.slots !== store.slots()) commit(r.slots)
  /* The new editor puts focus in its own text box once it's drawn. */
  store.setFocusId({id: r.id})
  return r.id
}

/** A new compose column at slot `at`; its box id. */
export function insertComposeColumn(at: number): string {
  const r = insertCompose(store.slots(), at)
  commit(r.slots)
  return r.id
}

/** Who liked or reposted a post, or its quotes, opened from the column with this box id, in the column after it. */
export function openEngagementNext(fromId: string, of: Engagement, uri: string) {
  if (phoneOpener) return phoneOpener.open({kind: 'engagement', of, uri})
  const from = store.slots().findIndex((s) => s.id === fromId)
  if (from < 0) return
  const c = {kind: 'engagement' as const, of, uri}
  const r = openNext(store.slots(), from, c)
  if (r.slots !== store.slots()) commit(r.slots)
  store.setFocusId({id: r.slots[r.index]!.id})
  say(`Opened ${nameOf(c)} in column ${r.index + 2}`)
}

/** `sel`: the control inside the moved column to keep focus on (its Move buttons). */
export function moveInDeck(from: number, to: number, sel?: string) {
  const s = store.slots()
  const box = s[from]
  if (!box || box.kind === 'empty' || to < 0 || from === to) return
  commit(moveBox(s, from, to))
  store.setFocusId({id: box.id, sel})
  say(`Moved ${nameOf(box)} to column ${to + 2}`)
}

export function placeInDeck(c: BoxContent, to: number) {
  const r = placeBox(store.slots(), c, to)
  commit(r.slots)
  store.setFocusId({id: r.slots[to]!.id})
  say(r.replaced ? `${nameOf(c)} replaced ${nameOf(r.replaced)} in column ${to + 2}` : `Opened ${nameOf(c)} in column ${to + 2}`)
}

/** `quiet`: a column closing by itself (its last editor sent or closed), which that already said. */
export function closeInDeck(i: number, quiet = false) {
  const box = store.slots()[i]
  if (!box || box.kind === 'empty') return
  /*
   * Which way the deck moves depends on which side of the view the column was
   * closed on. On the right half, the columns after it slide in from the right
   * and the deck stays put. On the left half, the deck moves left by one
   * column's step (the closed column's left edge to the one before it), so
   * that column comes into view. Aimed at a place, not moved by an amount:
   * closing near the end, the browser has already pulled the deck back some
   * way by itself.
   */
  const col = document.querySelector<HTMLElement>(`[data-box-id="${box.id}"]`)
  const deck = col?.closest<HTMLElement>('.deck')
  const r = col?.getBoundingClientRect()
  const view = deck?.getBoundingClientRect()
  const leftSide = !!(r && view && r.left + r.width / 2 < view.left + view.width / 2)
  const prev = deck && leftSide ? [...deck.querySelectorAll<HTMLElement>(':scope > [data-box-id]')].filter((c) => c.getBoundingClientRect().left < r!.left).pop() : undefined
  const from = deck?.scrollLeft ?? 0
  const shift = prev && from > 0 ? r!.left - prev.getBoundingClientRect().left : 0
  const next = closeBox(store.slots(), i)
  commit(next)
  if (shift) deck!.scrollTo({left: Math.max(0, from - shift), behavior: scrollBehavior()})
  /*
   * Focus goes to the column the deck moved to (the one before it), or on the
   * right side to the one that moved into its place; else whichever is left.
   */
  const land = (leftSide ? [next[i - 1], next[i]] : [next[i], next[i - 1]]).find((s) => s && s.kind !== 'empty')
  /* `stay`: the deck is already moving; focusing doesn't scroll it again. */
  if (land) store.setFocusId({id: land.id, ...(shift ? {stay: true} : {})})
  if (!quiet) say(`Closed ${nameOf(box)}`)
}

/** The address's page has a column while it's away from Home. */
export function showPage(shown: boolean) {
  const before = store.slots()
  const next = withPage(before, shown)
  if (next === before) return
  /* The page isn't saved, but trimming empties is. */
  commit(next)
}

export const sameContent = (a: BoxContent, b: Slot) => b.kind !== 'empty' && contentKey(a) === contentKey(b)

/*
 * Dragging, with pointer events so a mouse, pen or finger all work. What's
 * held is a column (by its index) or a feed from the menu; `over` is the
 * column under the pointer.
 */
/*
 * What's being dragged: a column (`from`), or something from the menu to
 * open in one (`content`). A menu feed can also carry `reorder`: then
 * dropping it on another of the menu's feeds (`[data-reorder-id]`) puts it
 * before or after that one instead.
 */
export type Reorder = {id: string; drop: (targetId: string, after: boolean) => void}
export type Held = {from: number} | {content: BoxContent; reorder?: Reorder} | {drop: (to: number, x: number, y: number) => void}
const drag = createRoot(() => {
  const [held, setHeld] = createSignal<{what: Held; label: string; x: number; y: number}>()
  const [over, setOver] = createSignal<number>()
  const [listOver, setListOver] = createSignal<Spot>()
  return {held, setHeld, over, setOver, listOver, setListOver}
})
export const dragHeld = drag.held
export const dragOver = drag.over

const THRESHOLD = 6
let suppressClick = false

/** A drag of something else (the music player) ended: the press that began it doesn't also click. */
export function suppressNextClick() {
  suppressClick = true
  setTimeout(() => (suppressClick = false), 0)
}

/** True once after a drag ends, so the press that began it doesn't also click. */
export function consumeDragClick() {
  const s = suppressClick
  suppressClick = false
  return s
}

function slotAt(x: number, y: number): number | undefined {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]')
  return el ? Number(el.dataset.slot) : undefined
}

/*
 * A reordering drag in the menu's feed list: the held row's place (`from`)
 * and where it would land (`to`), and the row pitch, so the rows between
 * can slide aside to show the gap. `targetId`/`after`: the same, as the
 * row it lands next to.
 */
export type Spot = {id: string; from: number; to: number; pitch: number; targetId: string; after: boolean}
type Rows = {ids: string[]; mids: number[]; groups: (string | undefined)[]; box: DOMRect; pitch: number}

function measureRows(handle: HTMLElement): Rows | undefined {
  const list = handle.closest('ul, ol')
  if (!list) return undefined
  const els = [...list.querySelectorAll<HTMLElement>('[data-reorder-id]')]
  const rects = els.map((el) => el.getBoundingClientRect())
  return {
    ids: els.map((el) => el.dataset.reorderId!),
    mids: rects.map((r) => r.top + r.height / 2),
    groups: els.map((el) => el.dataset.reorderGroup),
    box: list.getBoundingClientRect(),
    pitch: rects.length > 1 ? rects[1]!.top - rects[0]!.top : (rects[0]?.height ?? 0),
  }
}

function spotIn(rows: Rows, id: string, x: number, y: number): Spot | undefined {
  const from = rows.ids.indexOf(id)
  const b = rows.box
  if (from < 0 || x < b.left - 24 || x > b.right + 24 || y < b.top - 40 || y > b.bottom + 40) return undefined
  const to = reorderTarget(rows.mids, rows.groups, from, y)
  return {id, from, to, pitch: rows.pitch, targetId: rows.ids[to]!, after: to > from}
}

/** The reordering drag under way in the menu's feed list, for the rows to slide aside. */
export const reorderOver = () => drag.listOver()

/** Wire on a handle's pointerdown. Only primary-button presses, and only after a little movement. */
export function startDrag(e: PointerEvent, what: Held, label: string) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button:not([data-drag]), a:not([data-drag]), label, input, select, textarea')) return
  const handle = e.currentTarget as HTMLElement
  const sx = e.clientX
  const sy = e.clientY
  let active = false
  let raf = 0
  let lastX = sx
  /* The columns scroll on their own on wide screens; on a phone the whole row does. */
  const deck = [...document.querySelectorAll<HTMLElement>('.deck, .deck-row')].find((el) => el.scrollWidth > el.clientWidth)

  /* Near the deck's edges, scroll it so far columns can be reached. */
  const edgeScroll = () => {
    if (!deck || !active) return
    const r = deck.getBoundingClientRect()
    const edge = 64
    if (lastX > r.right - edge) deck.scrollLeft += 14
    else if (lastX < r.left + edge) deck.scrollLeft -= 14
    raf = requestAnimationFrame(edgeScroll)
  }

  let rows: Rows | undefined
  const move = (ev: PointerEvent) => {
    lastX = ev.clientX
    if (!active) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < THRESHOLD) return
      active = true
      try {
        handle.setPointerCapture(ev.pointerId)
      } catch {
        /* Pointer already gone. */
      }
      document.documentElement.classList.add('dragging')
      raf = requestAnimationFrame(edgeScroll)
      if ('reorder' in what && what.reorder) rows = measureRows(handle)
    }
    ev.preventDefault()
    drag.setHeld({what, label, x: ev.clientX, y: ev.clientY})
    const spot = rows && 'reorder' in what && what.reorder ? spotIn(rows, what.reorder.id, ev.clientX, ev.clientY) : undefined
    drag.setListOver(spot)
    drag.setOver(spot ? undefined : slotAt(ev.clientX, ev.clientY))
  }
  const end = (drop: boolean) => (ev?: PointerEvent) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key)
    cancelAnimationFrame(raf)
    document.documentElement.classList.remove('dragging')
    const to = ev ? slotAt(ev.clientX, ev.clientY) : undefined
    const spot = drag.listOver()
    drag.setHeld(undefined)
    drag.setOver(undefined)
    drag.setListOver(undefined)
    if (!active) return
    suppressClick = true
    setTimeout(() => (suppressClick = false), 0)
    if (drop && spot && 'reorder' in what && what.reorder) return spot.to === spot.from ? undefined : what.reorder.drop(spot.targetId, spot.after)
    if ('drop' in what) return drop && to !== undefined && ev ? what.drop(to, ev.clientX, ev.clientY) : undefined
    if (!drop || to === undefined) return
    if ('from' in what) moveInDeck(what.from, to)
    else placeInDeck(what.content, to)
  }
  const up = end(true)
  const cancel = end(false)
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && active) {
      ev.preventDefault()
      cancel()
      say('Move cancelled')
    }
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key)
}

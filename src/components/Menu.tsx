import {createSignal, createUniqueId, For, type JSX, onCleanup, onMount, Show} from 'solid-js'
import {Portal} from 'solid-js/web'

import {provideContextMenu} from '../state/context-menu'
import {consumeDragClick} from '../state/deck'
import {isGuest} from '../state/guest'

/*
 * A menu button, as the ARIA menu pattern: the button opens a list of
 * items; arrow keys, Home and End move between them, Enter or Space runs
 * one, Escape or a click elsewhere closes it, and focus returns to the
 * button.
 *
 * `contextOf`: the element whose right-click (or menu key) opens this same
 * menu where the pointer is, in place of the browser's menu.
 */
/**
 * `checked`: a choice that's on or off; with `radio`, one of a set (only one on). They're announced as such and
 * show a tick when on.
 */
/**
 * `needsAccount`: hidden when signed out. `icon`: drawn before the label.
 * `keepOpen`: choosing it leaves the menu open (ticking several boxes).
 * `tickAfter`: an on/off item whose tick comes after its label, so it lines up with plain items.
 * `ariaLabel`: its name for screen readers, when the label is only a symbol.
 * `{section}`: a small heading over the items after it.
 */
export type MenuItem =
  | {label: string; onSelect: () => void; danger?: boolean; hidden?: boolean; checked?: boolean; radio?: boolean; needsAccount?: boolean; icon?: () => JSX.Element; keepOpen?: boolean; tickAfter?: boolean; ariaLabel?: string}
  | {section: string; hidden?: boolean}
  | 'divider'

/** `onDragStart`: the button is also a drag handle (pressed and moved, it drags; a click still opens the menu). */
export function Menu(props: {
  label: string
  items: MenuItem[]
  button?: JSX.Element
  class?: string
  contextOf?: (menu: HTMLElement) => Element | null
  onDragStart?: (e: PointerEvent) => void
  /** Drawn over the whole page under its button, so nothing in a column (or a neighbouring column) can cover or clip it. */
  floating?: boolean
}) {
  const id = createUniqueId()
  const [open, setOpen] = createSignal<false | 'below' | MenuPoint>(false)
  /* Below the button, its right edge under the button's (up above it when there's no room below). */
  const openBelow = () => {
    if (!props.floating || !button) return setOpen('below')
    const r = button.getBoundingClientRect()
    setOpen({x: r.right, y: r.bottom + 4, alignRight: true, above: r.top - 4})
  }
  const [fromEnd, setFromEnd] = createSignal(false)
  let wrap: HTMLDivElement | undefined
  let button: HTMLButtonElement | undefined
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) button?.focus({preventScroll: true})
  }
  onMount(() => {
    const at = props.contextOf && wrap ? props.contextOf(wrap) : null
    if (at) onCleanup(provideContextMenu(at, (x, y) => (setOpen({x, y}), true)))
  })
  return (
    <div class={`menu ${props.class ?? ''}`} ref={wrap}>
      <button
        ref={button}
        type="button"
        class="btn menu-btn"
        aria-haspopup="menu"
        aria-expanded={!!open()}
        aria-controls={id}
        aria-label={props.label}
        data-drag={props.onDragStart ? '' : undefined}
        onPointerDown={(e) => props.onDragStart?.(e)}
        onClick={() => {
          /* The press that ended a drag doesn't also open the menu. */
          if (props.onDragStart && consumeDragClick()) return
          setFromEnd(false)
          open() ? close() : openBelow()
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            /* Up opens at the last item, Down at the first. */
            setFromEnd(e.key === 'ArrowUp')
            openBelow()
          }
        }}
      >
        {props.button ?? <span aria-hidden="true">⋯</span>}
      </button>
      <Show when={open()} keyed>
        {(o) =>
          o === 'below' ? (
            <MenuList id={id} label={props.label} items={props.items} onClose={close} keep={button} fromEnd={fromEnd()} />
          ) : (
            /* At the pointer: out of the column, so nothing clips it. */
            <Portal>
              <MenuList id={id} label={props.label} items={props.items} at={o} onClose={close} keep={button} fromEnd={fromEnd()} />
            </Portal>
          )
        }
      </Show>
    </div>
  )
}

/** Where a menu opens over the page: the pointer, or (`alignRight`) a button's bottom-right corner, with `above` its top for when there's no room below. */
export type MenuPoint = {x: number; y: number; alignRight?: boolean; above?: number}

/* The box the list can be seen in: the window, narrowed by every ancestor that clips its overflow. */
function visibleBox(el: Element) {
  const b = {left: 0, top: 0, right: innerWidth, bottom: innerHeight}
  for (let p = el.parentElement?.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
    /* What it shows: inside its borders and scroll bars, which cover anything drawn under them. */
    const r = p.getBoundingClientRect()
    const left = r.left + p.clientLeft
    const top = r.top + p.clientTop
    const right = p.clientWidth ? left + p.clientWidth : r.right
    const bottom = p.clientHeight ? top + p.clientHeight : r.bottom
    if (s.overflowX !== 'visible') (b.left = Math.max(b.left, left), (b.right = Math.min(b.right, right)))
    if (s.overflowY !== 'visible') (b.top = Math.max(b.top, top), (b.bottom = Math.min(b.bottom, bottom)))
  }
  return b
}

function keepInside(list: HTMLElement) {
  /* Measured afresh each time (its items can change its width once it's open). */
  for (const k of ['left', 'right', 'top', 'bottom', 'transform', 'maxHeight', 'overflowX', 'overflowY'] as const) list.style[k] = ''
  const box = visibleBox(list)
  const button = list.parentElement?.getBoundingClientRect()
  let r = list.getBoundingClientRect()
  if (r.left < box.left + 4) {
    list.style.left = '0'
    list.style.right = 'auto'
    r = list.getBoundingClientRect()
  } else if (r.right > box.right - 4) {
    list.style.left = 'auto'
    list.style.right = '0'
    r = list.getBoundingClientRect()
  }
  /* Still too wide for where it is: slid back in. */
  const shift = r.right > box.right - 4 ? box.right - 4 - r.right : r.left < box.left + 4 ? box.left + 4 - r.left : 0
  if (shift) list.style.transform = `translateX(${Math.round(Math.max(box.left + 4 - r.left, shift))}px)`
  /*
   * Cut off below (by the window, or by what it scrolls in: on a phone, the
   * page ends at the player and tabs): up, when there's more room above.
   * Taller than either side: it scrolls, in the larger one.
   */
  if (button && r.bottom > box.bottom - 4) {
    const above = button.top - box.top - 8
    const below = box.bottom - button.bottom - 8
    if (above > below) {
      list.style.top = 'auto'
      list.style.bottom = 'calc(100% + 4px)'
    }
    const room = Math.max(above, below)
    if (r.height > room) {
      list.style.maxHeight = `${Math.max(120, Math.floor(room))}px`
      /* Up and down only: a long item wraps rather than the list scrolling sideways. */
      list.style.overflowY = 'auto'
      list.style.overflowX = 'hidden'
    }
  }
}

/*
 * The open list itself, shared by menu buttons and right-click menus.
 * `at`: where the pointer was, for a right-click menu (kept on screen);
 * without it the list drops below its button. `keep`: an element whose
 * presses don't count as a click elsewhere (its own button).
 */
export function MenuList(props: {
  id?: string
  label: string
  items: MenuItem[]
  at?: MenuPoint
  onClose: (refocus: boolean) => void
  keep?: Element
  /**
   * The button held to open it. The rest of that press (the right-click a
   * phone's long press sends, and the tap its release can send) lands on
   * the button and doesn't close the menu; the next press does.
   */
  opener?: Element
  /** Opened with Up: focus starts on the last item. */
  fromEnd?: boolean
}) {
  let list: HTMLUListElement | undefined
  /* Shown items, with no divider at either end or two together. */
  const items = () => {
    const shown = props.items.filter((i) => i === 'divider' || !(i.hidden || ('needsAccount' in i && i.needsAccount && isGuest())))
    return shown.filter((i, n) => i !== 'divider' || (n > 0 && n < shown.length - 1 && shown[n + 1] !== 'divider'))
  }
  const buttons = () => [...(list?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])]
  const focusAt = (i: number) => {
    const all = buttons()
    if (!all.length) return
    all[(i + all.length) % all.length]!.focus({preventScroll: true})
  }
  const [pos, setPos] = createSignal(props.at)
  onMount(() => {
    /* Dropped below its button: kept across inside whatever clips it (a column, a chat); up only at the bottom of the window. */
    if (!props.at && list) {
      keepInside(list)
      /* Its items settle after it opens (a name read, a choice shown): placed again when its width changes. */
      const el = list
      let width = el.offsetWidth
      const watch = new ResizeObserver(() => {
        if (el.offsetWidth === width) return
        width = el.offsetWidth
        keepInside(el)
      })
      watch.observe(el)
      onCleanup(() => watch.disconnect())
    }
    if (props.at && list) {
      const el = list
      /* In the browser's top layer, so nothing on the page (a header, sticky tabs, an embed's picture) can ever cover it. */
      try {
        el.showPopover?.()
      } catch {
        /* Already shown, or no popovers in this browser: the z-index alone. */
      }
      place(el)
      /* Its items settle after it opens: placed again when its size changes, so it stays inside the window. */
      let size = `${el.offsetWidth}x${el.offsetHeight}`
      const watch = new ResizeObserver(() => {
        const now = `${el.offsetWidth}x${el.offsetHeight}`
        if (now === size) return
        size = now
        place(el)
      })
      watch.observe(el)
      onCleanup(() => watch.disconnect())
    }
    queueMicrotask(() => focusAt(props.fromEnd ? -1 : 0))
  })
  /* A menu over the page: inside the window, and up above its button when there's no room below it. */
  function place(list: HTMLElement) {
    const at = props.at!
    let r = list.getBoundingClientRect()
    /* Taller than the window: it scrolls. */
    if (r.height > innerHeight - 8) {
      list.style.maxHeight = `${innerHeight - 8}px`
      list.style.overflowY = 'auto'
      r = list.getBoundingClientRect()
    }
    const x = at.alignRight ? at.x - r.width : at.x
    /* Under a button with no room below: above it instead. */
    const y = at.above !== undefined && at.y + r.height > innerHeight - 4 && at.above - r.height >= 4 ? at.above - r.height : at.y
    setPos({x: Math.max(4, Math.min(x, innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, innerHeight - r.height - 4))})
  }
  const onDoc = (e: Event) => {
    const t = e.target as Node
    if (list?.contains(t) || props.keep?.contains(t)) return
    if (sameHold && props.opener?.contains(t)) return
    props.onClose(false)
  }
  /* Until a new press starts, what lands on the held button is still the hold's. */
  let sameHold = !!props.opener
  const onPress = () => (sameHold = false)
  document.addEventListener('pointerdown', onPress, true)
  document.addEventListener('mousedown', onDoc, true)
  document.addEventListener('contextmenu', onDoc, true)
  /* At a point, it's left behind by a scroll; its own list scrolling (a tall menu) doesn't count. */
  const onScroll = (e: Event) => props.at && !list?.contains(e.target as Node) && props.onClose(false)
  document.addEventListener('scroll', onScroll, {capture: true, passive: true})
  onCleanup(() => {
    document.removeEventListener('mousedown', onDoc, true)
    document.removeEventListener('contextmenu', onDoc, true)
    document.removeEventListener('pointerdown', onPress, true)
    document.removeEventListener('scroll', onScroll, {capture: true})
  })
  const onKey = (e: KeyboardEvent) => {
    const all = buttons()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    /* Left and Right too, for a menu laid out in a row. */
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') focusAt(at + 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') focusAt(at - 1)
    else if (e.key === 'Home') focusAt(0)
    else if (e.key === 'End') focusAt(all.length - 1)
    else if (e.key.length === 1 && e.key.trim() && !e.altKey && !e.ctrlKey && !e.metaKey) {
      /* Type-ahead: the next item whose name starts with that letter. */
      const ch = e.key.toLocaleLowerCase()
      const name = (b: HTMLElement) => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/^[\s✓]+/, '').toLocaleLowerCase()
      for (let k = 1; k <= all.length; k++) {
        const j = (at + k + all.length) % all.length
        if (name(all[j]!).startsWith(ch)) {
          focusAt(j)
          break
        }
      }
    }
    else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault()
      /* Tab too: focus goes back to what opened it first, so Tab moves on from there (a menu at the pointer sits at the end of the page). */
      props.onClose(true)
      return
    } else return
    e.preventDefault()
  }
  type Choice = Exclude<MenuItem, 'divider' | {section: string}>
  /* Items after a section heading, up to the next divider or heading, are its group. */
  const grouped = () => {
    const out: Array<'divider' | Choice | {group: string; items: Choice[]}> = []
    let open: {group: string; items: Choice[]} | undefined
    for (const i of items()) {
      if (i === 'divider') {
        open = undefined
        out.push(i)
      } else if ('section' in i) {
        open = {group: i.section, items: []}
        out.push(open)
      } else if (open) open.items.push(i)
      else out.push(i)
    }
    return out
  }
  const itemRow = (item: Choice) => (
    <li role="none">
      <button
        type="button"
        role={item.checked === undefined ? 'menuitem' : item.radio ? 'menuitemradio' : 'menuitemcheckbox'}
        aria-checked={item.checked === undefined ? undefined : item.checked}
        aria-label={item.ariaLabel}
        tabindex="-1"
        class="menu-item"
        classList={{danger: !!item.danger, choice: item.checked !== undefined && !item.tickAfter}}
        onClick={() => {
          if (!item.keepOpen) props.onClose(true)
          item.onSelect()
        }}
      >
        <Show when={item.icon}>{(ic) => <span class="menu-icon">{ic()()}</span>}</Show>
        <Show when={item.checked !== undefined && !item.tickAfter}>
          <span class="menu-tick" aria-hidden="true">
            {item.checked ? '✓' : ''}
          </span>
        </Show>
        {item.label}
        <Show when={item.checked && item.tickAfter}>
          <span class="menu-tick-after" aria-hidden="true">
            ✓
          </span>
        </Show>
      </button>
    </li>
  )
  return (
    <ul
      ref={list}
      id={props.id}
      role="menu"
      aria-label={props.label}
      class="menu-list"
      classList={{'at-point': !!props.at}}
      popover={props.at ? 'manual' : undefined}
      style={pos() ? {left: `${pos()!.x}px`, top: `${pos()!.y}px`} : undefined}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      <For each={grouped()}>
        {(entry) =>
          entry === 'divider' ? (
            <li role="separator" class="menu-divider" />
          ) : 'group' in entry ? (
            /* A section: its heading names the group of items under it. */
            <li role="none">
              <ul role="group" aria-label={entry.group} class="menu-group">
                <li role="none" class="menu-heading" aria-hidden="true">
                  {entry.group}
                </li>
                <For each={entry.items}>{(item) => itemRow(item)}</For>
              </ul>
            </li>
          ) : (
            itemRow(entry)
          )
        }
      </For>
    </ul>
  )
}

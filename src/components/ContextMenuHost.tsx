import {createSignal, onCleanup, Show} from 'solid-js'
import {Portal} from 'solid-js/web'

import {toShareUrl} from '#/lib/strings/url-helpers'

import {readableLink} from '../lib/paths'
import {phone} from '../lib/phone'
import {openRoute} from '../state/deck'
import {leaveToBrowser, providerOf} from '../state/context-menu'
import {showError, showMessage} from '../state/interactions'
import {MenuList, type MenuItem} from './Menu'
import {tagDisplay, tagMenuItems} from './tag-menu'

/*
 * Catches right-clicks (and the menu key, or Shift+F10) across the app and
 * opens Zenith's menu for whatever was clicked: the nearest thing that
 * registered one, or for a plain link, Open, Open in a new tab and Copy
 * link. Anything else, and anything with Shift held, gets the browser's.
 * An app link inside a column can also open in a new column, right after it.
 */
const PROFILE = /^\/profile\/([^/?#]+)$/

const copy = (text: string) =>
  void navigator.clipboard?.writeText(text).then(
    () => showMessage('Copied to clipboard'),
    () => showError('Couldn’t copy'),
  )

function linkItems(a: HTMLAnchorElement): MenuItem[] {
  const href = a.getAttribute('href') ?? ''
  let url: URL
  try {
    url = new URL(href, location.origin)
  } catch {
    return []
  }
  const inApp = url.origin === location.origin
  const profile = inApp ? PROFILE.exec(url.pathname)?.[1] : undefined
  const handle = profile && !decodeURIComponent(profile).startsWith('did:') ? decodeURIComponent(profile) : undefined
  const box = inApp && !phone() ? a.closest<HTMLElement>('[data-box-id]')?.dataset.boxId : undefined
  return [
    {label: profile ? 'Open profile' : 'Open', onSelect: () => a.click()},
    {label: 'Open in new column', hidden: !box, onSelect: () => openRoute(url.pathname + url.search, box)},
    {label: 'Open in a new tab', onSelect: () => window.open(url.href, '_blank', 'noopener')},
    'divider',
    {label: 'Copy link', onSelect: () => copy(inApp ? readableLink(toShareUrl(url.pathname + url.search)) : url.href)},
    {label: 'Copy handle', hidden: !handle, onSelect: () => copy(`@${handle}`)},
  ]
}

/* `alignRight` and `above`: opened from a button (its bottom-right corner, and its top for when there's no room below), as MenuPoint. */
/** `held`: opened by holding `from` (see MenuList's `opener`). */
type Open = {x: number; y: number; alignRight?: boolean; above?: number; items: MenuItem[]; label: string; from: Element; held?: boolean}
const [menu, setMenu] = createSignal<Open>()

/** Open a right-click menu with these items where the pointer was. For a provider to call; returns true. */
export function openContextMenu(o: Open): true {
  setMenu(o)
  return true
}

export function ContextMenuHost() {
  const onContext = (e: MouseEvent) => {
    if (e.defaultPrevented || leaveToBrowser(e)) return
    const target = e.target as Element
    /* From the keyboard there's no pointer: open at the focused thing. */
    let {clientX: x, clientY: y} = e
    if (x === 0 && y === 0) {
      const r = target.getBoundingClientRect()
      x = r.left + 8
      y = r.bottom
    }
    for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
      const p = providerOf(el)
      if (p && p(x, y)) {
        e.preventDefault()
        return
      }
      if (el instanceof HTMLAnchorElement && el.dataset.tag) {
        e.preventDefault()
        const box = phone() ? undefined : el.closest<HTMLElement>('[data-box-id]')?.dataset.boxId
        setMenu({x, y, items: tagMenuItems(el.dataset.tag, {authorHandle: el.dataset.author, from: box}), label: `${tagDisplay(el.dataset.tag)} options`, from: el})
        return
      }
      if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) {
        const items = linkItems(el)
        if (!items.length) return
        e.preventDefault()
        setMenu({x, y, items, label: 'Link options', from: el})
        return
      }
    }
  }
  document.addEventListener('contextmenu', onContext)
  onCleanup(() => document.removeEventListener('contextmenu', onContext))
  return (
    <Show when={menu()} keyed>
      {(m) => (
        /*
         * Inside an open modal (the image viewer) the menu has to be in it to show and take clicks.
         * The portal's own wrapper is kept out of the layout, so nothing in the modal moves to make room for it.
         */
        <Portal mount={m.from.closest('dialog[open]') ?? document.body} ref={(el: HTMLDivElement) => el.classList.add('menu-portal')}>
        <MenuList
          label={m.label}
          items={m.items}
          at={{x: m.x, y: m.y, alignRight: m.alignRight, above: m.above}}
          opener={m.held ? m.from : undefined}
          onClose={(refocus) => {
            setMenu(undefined)
            if (refocus && m.from instanceof HTMLElement) m.from.focus({preventScroll: true})
          }}
        />
        </Portal>
      )}
    </Show>
  )
}

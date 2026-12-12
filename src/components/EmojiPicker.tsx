import {createSignal, createUniqueId, onCleanup, Show} from 'solid-js'
import {Portal} from 'solid-js/web'

import emojiData from 'emoji-picker-element-data/en/emojibase/data.json?url'

import en from 'emoji-picker-element/i18n/en'

import {emojiPicture, favoriteEmoji, toggleFavoriteEmoji} from '../lib/emoji-extras'
import {provideContextMenu} from '../state/context-menu'
import {openContextMenu} from './ContextMenuHost'
import {SmileIcon} from './Icons'

/*
 * The emoji picker: every current Unicode emoji, searchable, by category,
 * with a skin-tone choice it remembers and the ones used most first
 * (emoji-picker-element, made to work with keyboards and screen readers).
 * Its data comes from Zenith's own address, not a third party's, and it
 * loads the first time it's opened. Emoji the device can't draw are left
 * out.
 */
type PickerEl = HTMLElement & {
  dataSource: string
  shadowRoot: ShadowRoot | null
  i18n: object
  customEmoji: Array<{name: string; shortcodes: string[]; url: string; category: string}>
  customCategorySorting: (a?: string, b?: string) => number
}

/*
 * Zenith's own section: Favorites, the emoji you pin. Each entry's name is
 * what screen readers say for it (and what search finds); the text it puts
 * in the post is looked up by that name.
 */
const FAVORITES = '★ Favorites'
const textByName = new Map<string, string>()
const textOf = (idOrName: string) => textByName.get(idOrName) ?? idOrName
function extras() {
  textByName.clear()
  return favoriteEmoji().map((text) => {
    const name = `Favorite: ${text}`
    textByName.set(name, text)
    return {name, shortcodes: ['favorite'], url: emojiPicture(text), category: FAVORITES}
  })
}

export function EmojiButton(props: {onPick: (emoji: string) => void; class?: string}) {
  const [open, setOpen] = createSignal(false)
  let button: HTMLButtonElement | undefined
  return (
    <>
      <button
        ref={button}
        type="button"
        class={props.class ?? 'tool'}
        aria-label="Add emoji"
        title="Emoji"
        aria-haspopup="dialog"
        aria-expanded={open()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <SmileIcon />
      </button>
      <Show when={open() && button}>
        {(b) => <EmojiPopover anchor={b()} onPick={props.onPick} onClose={() => setOpen(false)} />}
      </Show>
    </>
  )
}

/*
 * The full picker, opened beside `anchor` (below it when there's room, else
 * above; kept on screen). Picking one, Escape, or a click elsewhere closes
 * it; focus goes back to `anchor` unless the click was elsewhere.
 */
export function EmojiPopover(props: {anchor: HTMLElement; onPick: (emoji: string) => void; onClose: () => void; label?: string}) {
  const id = createUniqueId()
  const [at, setAt] = createSignal<{x: number; y: number}>()
  let pop: HTMLDivElement | undefined
  /* Held once: the anchor can come from a <Show> that's gone by the time this closes. */
  const anchor = props.anchor
  const {onPick, onClose} = props
  let closed = false
  let picking = false
  const close = (refocus = true) => {
    if (closed) return
    closed = true
    onClose()
    if (refocus && anchor.isConnected) anchor.focus({preventScroll: true})
  }
  void import('emoji-picker-element').then(() => {
    const r = anchor.getBoundingClientRect()
    const w = Math.min(352, innerWidth - 16)
    const h = Math.min(420, innerHeight - 16)
    const x = Math.max(8, Math.min(r.left, innerWidth - w - 8))
    const y = r.bottom + 6 + h <= innerHeight ? r.bottom + 6 : Math.max(8, r.top - 6 - h)
    setAt({x, y})
  })
  anchor.setAttribute('aria-controls', id)
  onCleanup(() => anchor.removeAttribute('aria-controls'))
  const mountPicker = (host: HTMLDivElement) => {
    const picker = document.createElement('emoji-picker') as PickerEl
    picker.dataSource = emojiData
    picker.className = isDark() ? 'dark' : 'light'
    /* Its own most-used row, under a clearer name. */
    picker.i18n = {...en, favoritesLabel: 'Frequently used'}
    picker.customEmoji = extras()
    picker.addEventListener('emoji-click', (e) => {
      const d = (e as CustomEvent<{unicode?: string; name?: string}>).detail
      const text = d.unicode ?? (d.name ? textOf(d.name) : undefined)
      if (text) {
        /* Picking may move focus on purpose (into the text box): that isn't leaving. */
        picking = true
        onPick(text)
        picking = false
        /* Focus still in here (a reaction, say): back to the button. */
        close(!!pop && pop.contains(document.activeElement))
      }
    })
    host.appendChild(picker)
    /* Right-click an emoji to pin it to Favorites, or unpin it. */
    onCleanup(
      provideContextMenu(host, (x, y) => {
        const hit = picker.shadowRoot?.elementFromPoint(x, y)?.closest<HTMLElement>('[id^="emo-"]')
        if (!hit) return false
        /* A favourite is a picture: its text is looked up by name. Any other emoji is shown as text, with the skin tone chosen (its id is always the untoned one). */
        const shown = hit.querySelector('img') ? undefined : hit.textContent?.trim()
        const text = shown || textOf(hit.id.slice(4))
        if (!text) return false
        const pinned = favoriteEmoji().includes(text)
        return openContextMenu({
          x,
          y,
          from: hit,
          label: 'Emoji options',
          items: [
            {
              label: pinned ? 'Remove from Favorites' : 'Add to Favorites',
              onSelect: () => {
                toggleFavoriteEmoji(text)
                picker.customEmoji = extras()
              },
            },
          ],
        })
      }),
    )
    /* Straight to its search box. */
    const focusSearch = () => picker.shadowRoot?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
    requestAnimationFrame(focusSearch)
    setTimeout(focusSearch, 150)
  }
  const onDoc = (e: Event) => {
    const t = e.target as Node
    if (pop?.contains(t) || anchor.contains(t)) return
    /* Its own right-click menu (pinning to Favorites) doesn't close it. */
    if (t instanceof Element && t.closest('.menu-list')) return
    close(false)
  }
  document.addEventListener('pointerdown', onDoc, true)
  onCleanup(() => document.removeEventListener('pointerdown', onDoc, true))

  return (
    <Show when={at()}>
      {(p) => (
        <Portal mount={anchor.closest('dialog[open]') ?? document.body}>
          <div
            ref={(el) => {
              pop = el
              mountPicker(el)
            }}
            id={id}
            class="emoji-pop"
            role="dialog"
            aria-label={props.label ?? 'Emoji'}
            style={{left: `${p().x}px`, top: `${p().y}px`}}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                close()
              }
            }}
            onFocusOut={(e) => {
              /*
               * Tabbing out of it closes it, and focus goes back to its button
               * (it sits at the end of the page, away from that button). Its
               * own right-click menu doesn't count as leaving.
               */
              if (picking) return
              const to = e.relatedTarget as Node | null
              if (to &&(pop?.contains(to) || (to instanceof Element && to.closest('.menu-list')))) return
              close(true)
            }}
          />
        </Portal>
      )}
    </Show>
  )
}

function isDark() {
  const t = document.documentElement.dataset.theme
  if (t === 'dark' || t === 'dim') return true
  if (t === 'light') return false
  return matchMedia('(prefers-color-scheme: dark)').matches
}

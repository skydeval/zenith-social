import {createMemo, createSignal, createUniqueId, For, onCleanup, Show, type JSX} from 'solid-js'

import {app} from '../lexicons'
import {highlightPieces} from '../lib/compose-highlight'
import {BOLD, CODE, CODEBLOCK, ITALIC, STRIKE, UNDERLINE} from '../lib/marks'
import {suggestActors} from '../lib/handle-query'
import {mentionAt} from '../lib/mention-query'
import {displayName} from '../lib/paths'
import {useApp} from '../state/api-context'
import type {ProfileBasic} from '../types'
import {Avatar} from './Avatar'

/*
 * The composer's text box. It stays a real text box (typing, spelling,
 * undo, screen readers and keyboards all work as they do anywhere), and the
 * same text is drawn behind it with links, mentions and hashtags coloured
 * and anything past the limit marked. It grows with what's written.
 *
 * Images pasted or dropped onto it are handed to `onFiles`.
 *
 * Typing @ and the start of a handle opens a dropdown of matching accounts
 * under the caret, found as Search finds them (so a blocked account only
 * shows once its whole handle is typed). Arrow keys move through it, Enter
 * or Tab puts the handle in, Escape closes it.
 */
export function ComposeField(props: {
  id: string
  value: string
  onInput: (value: string) => void
  limit: number
  placeholder?: string
  ref?: (el: HTMLTextAreaElement) => void
  onFocus?: (el: HTMLTextAreaElement) => void
  describedBy?: string
  invalid?: boolean
  onFiles?: (files: File[]) => void
  /** Smaller text, for the thread's later posts. */
  small?: boolean
}): JSX.Element {
  const pieces = createMemo(() => highlightPieces(props.value, props.limit))
  const mention = mentionBox(props)
  const images = (list: FileList | null | undefined) => [...(list ?? [])].filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'))
  return (
    <div class="cf" classList={{small: !!props.small}}>
      <div class="cf-mirror" aria-hidden="true">
        <For each={pieces()}>
          {(p) =>
            p.kind || p.over || p.style ? (
              <span
                class={p.kind ? `cf-${p.kind}` : undefined}
                classList={{
                  'cf-over': !!p.over,
                  'cf-bold': !!(p.style! & BOLD),
                  'cf-strike': !!(p.style! & STRIKE),
                  'cf-under': !!(p.style! & UNDERLINE),
                  'cf-code': !!(p.style! & CODE),
                  'cf-codeblock': !!(p.style! & CODEBLOCK),
                }}
              >
                {p.style! & ITALIC ? <Slanted text={p.text} /> : p.text}
              </span>
            ) : (
              p.text
            )
          }
        </For>
        {/* Keeps a last empty line its height. */}
        {'​'}
      </div>
      {mention.list()}
      {mention.status()}
      <textarea
        ref={(el) => props.ref?.(el)}
        id={props.id}
        class="cf-input"
        data-style-menu
        rows={1}
        spellcheck
        placeholder={props.placeholder}
        value={props.value}
        aria-describedby={props.describedBy}
        aria-invalid={props.invalid}
        aria-autocomplete="list"
        aria-controls={mention.shown() ? mention.listId : undefined}
        /* No aria-expanded: a text box doesn't take it (WCAG 4.1.2); the status below says when suggestions are open. */
        aria-activedescendant={mention.activeId()}
        onInput={(e) => {
          props.onInput(e.currentTarget.value)
          mention.check(e.currentTarget)
        }}
        onKeyDown={(e) => mention.onKey(e)}
        onKeyUp={(e) => {
          if (/^Arrow(Left|Right)$|^(Home|End)$/.test(e.key)) mention.check(e.currentTarget)
        }}
        onClick={(e) => mention.check(e.currentTarget)}
        onBlur={() => mention.close()}
        onFocus={(e) => props.onFocus?.(e.currentTarget)}
        onPaste={(e) => {
          const files = images(e.clipboardData?.files)
          if (!files.length || !props.onFiles) return
          e.preventDefault()
          props.onFiles(files)
        }}
        onDragOver={(e) => {
          if (props.onFiles && [...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file')) e.preventDefault()
        }}
        onDrop={(e) => {
          const files = images(e.dataTransfer?.files)
          if (!files.length || !props.onFiles) return
          e.preventDefault()
          props.onFiles(files)
        }}
      />
    </div>
  )
}

/** Put `text` where the caret is in `field` (replacing any selection), as typing would. */
export function insertAtCaret(field: HTMLTextAreaElement, text: string) {
  field.focus()
  /* As typed, so Undo takes it back; setRangeText where the browser has no insertText. */
  if (document.execCommand?.('insertText', false, text)) return
  field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
  field.dispatchEvent(new Event('input', {bubbles: true}))
}

/*
 * The @ dropdown: what's being typed, the accounts found for it, where it
 * sits (just under the caret's line), and picking one.
 */
function mentionBox(props: {value: string; onInput: (value: string) => void}) {
  const {bridge} = useApp()
  const listId = createUniqueId()
  const [at, setAt] = createSignal<{start: number; term: string; el: HTMLTextAreaElement} | undefined>()
  const [found, setFound] = createSignal<ProfileBasic[]>([])
  const [active, setActive] = createSignal(0)
  const [place, setPlace] = createSignal({top: 0, left: 0})
  let timer = 0
  let asked = 0
  onCleanup(() => clearTimeout(timer))
  const close = () => {
    clearTimeout(timer)
    asked++
    setAt(undefined)
    setFound([])
  }
  const shown = () => !!at() && found().length > 0
  /* Where the caret's line ends, measured on a copy of the mirror holding the text up to the @. */
  const measure = (el: HTMLTextAreaElement, start: number) => {
    const mirror = el.parentElement?.querySelector<HTMLElement>('.cf-mirror')
    if (!mirror) return
    const probe = mirror.cloneNode(false) as HTMLElement
    probe.style.visibility = 'hidden'
    probe.style.position = 'absolute'
    probe.style.inset = '0 0 auto 0'
    probe.textContent = el.value.slice(0, start)
    const mark = document.createElement('span')
    mark.textContent = '@'
    probe.append(mark)
    mirror.parentElement!.append(probe)
    const box = mirror.parentElement!.getBoundingClientRect()
    const r = mark.getBoundingClientRect()
    probe.remove()
    setPlace({top: r.bottom - box.top + 4, left: Math.max(0, Math.min(r.left - box.left, box.width - 280))})
  }
  const check = (el: HTMLTextAreaElement) => {
    const m = el.selectionStart === el.selectionEnd ? mentionAt(el.value, el.selectionStart) : undefined
    if (!m) return close()
    const same = at()?.term === m.term && at()?.start === m.start
    setAt({...m, el})
    if (same) return
    measure(el, m.start)
    clearTimeout(timer)
    const ask = ++asked
    timer = window.setTimeout(async () => {
      const av = bridge.clients.appviewClient
      const list = await suggestActors<ProfileBasic>(
        (n, p) => av.call(n as never, p as never) as Promise<unknown>,
        {getProfile: app.bsky.actor.getProfile, typeahead: app.bsky.actor.searchActorsTypeahead},
        m.term,
        6,
      ).catch(() => [] as ProfileBasic[])
      if (ask !== asked) return
      setFound(list)
      setActive(0)
    }, 120)
  }
  const pick = (p: ProfileBasic) => {
    const m = at()
    if (!m) return
    const el = m.el
    el.focus()
    el.setSelectionRange(m.start, el.selectionStart)
    const text = `@${p.handle} `
    /* As typed, so Undo takes it back. */
    if (!document.execCommand?.('insertText', false, text)) {
      el.setRangeText(text, m.start, el.selectionEnd, 'end')
      props.onInput(el.value)
    }
    close()
  }
  const onKey = (e: KeyboardEvent) => {
    if (!shown()) return
    const n = found().length
    if (e.key === 'ArrowDown') setActive((i) => (i + 1) % n)
    else if (e.key === 'ArrowUp') setActive((i) => (i <= 0 ? n - 1 : i - 1))
    else if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) pick(found()[active()])
    else if (e.key === 'Escape') close()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const optionId = (i: number) => `${listId}-${i}`
  const list = () => (
    <Show when={shown()}>
      <ul id={listId} role="listbox" aria-label="Accounts to mention" class="typeahead-list mention-list" style={{top: `${place().top}px`, left: `${place().left}px`}}>
        <For each={found()}>
          {(p, i) => (
            <li
              id={optionId(i())}
              role="option"
              aria-selected={active() === i()}
              class="typeahead-option"
              classList={{active: active() === i()}}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i())}
              onClick={() => pick(p)}
            >
              <Avatar profile={p} size={28} noCard />
              <span class="typeahead-names">
                <b>{displayName(p)}</b>
                <span class="handle">@{p.handle}</span>
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
  const status = () => (
    <span class="sr" role="status">
      {shown() ? `${found().length === 1 ? '1 account' : `${found().length} accounts`} found, arrow keys to choose, Enter to mention` : ''}
    </span>
  )
  return {listId, shown, activeId: () => (shown() ? optionId(active()) : undefined), check, onKey, close, list, status}
}

/*
 * Italic behind the text box: each word slanted on its own (a transform only
 * works on a box, and a word's box wraps where the text box's word does), so
 * every letter keeps its width and the caret stays on it. A real italic face
 * is narrower and would pull the caret off.
 */
function Slanted(props: {text: string}): JSX.Element {
  return <For each={props.text.split(/(\s+)/)}>{(w) => (w && !/^\s+$/.test(w) ? <span class="cf-italic">{w}</span> : w)}</For>
}

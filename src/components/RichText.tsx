import {A} from '@solidjs/router'
import {createMemo, For, type JSX, Match, Switch} from 'solid-js'
import {Dynamic} from 'solid-js/web'

import {linkRequiresWarning} from '#/lib/strings/url-helpers'

import {BOLD, CODE, codeBlocks, ITALIC, markRuns, type Marks, mayHaveMarks, parseMarks, type Run, STRIKE} from '../lib/marks'
import {safeHref, segments} from '../lib/richtext'
import {profilePath} from '../lib/paths'
import {showError, showMessage} from '../state/interactions'
import {HoverCard} from './HoverCard'
import {CopyIcon} from './Icons'
import type {Facet} from '../types'
import {warnBeforeOpening} from './LinkWarning'

/** One run of text in its styles. */
function Styled(props: {run: Run}): JSX.Element {
  const s = () => props.run.style
  let out: JSX.Element = props.run.text
  if (s() & CODE) out = <code class="post-code">{out}</code>
  if (s() & STRIKE) out = <s>{out}</s>
  if (s() & BOLD) out = <strong>{out}</strong>
  if (s() & ITALIC) out = <em>{out}</em>
  return out
}

/* A code block, as its own block, with a button to copy it. */
function CodeBlock(props: {text: string}): JSX.Element {
  return (
    <span class="post-codeblock">
      <button
        type="button"
        class="post-codeblock-copy"
        aria-label="Copy code"
        title="Copy code"
        onClick={(e) => {
          e.stopPropagation()
          e.preventDefault()
          void navigator.clipboard?.writeText(props.text).then(
            () => showMessage('Copied to clipboard'),
            () => showError('Couldn’t copy'),
          )
        }}
      >
        <CopyIcon />
      </button>
      <code>{props.text}</code>
    </span>
  )
}

type Item = ReturnType<typeof segments>[number] & {start: number}

/**
 * `inline` draws a span inside other text (spoiler parts) instead of a paragraph.
 * `marks`: post text, where *italic* or _italic_, **bold**, ~~strikethrough~~, `code` and ```code blocks``` are shown styled.
 */
/** `authorHandle`: whose post this is, for a tag's "posts by user". */
export function RichText(props: {text: string; facets?: Facet[]; class?: string; inline?: boolean; marks?: boolean; authorHandle?: string}) {
  const read = createMemo(() => {
    const parts = segments(props.text, props.facets)
    const whole = parts.map((p) => p.text).join('')
    let marks: Marks | undefined
    const starts: number[] = []
    let at = 0
    for (const p of parts) {
      starts.push(at)
      at += p.text.length
    }
    if (props.marks && mayHaveMarks(whole)) {
      /* Links, mentions and hashtags hold no markers. */
      const opaque = new Uint8Array(whole.length)
      parts.forEach((p, i) => p.kind !== 'text' && opaque.fill(1, starts[i]!, starts[i]! + p.text.length))
      marks = parseMarks(whole, opaque)
    }
    /* Code blocks are cut out of the parts and drawn whole, links inside them left as text. */
    const blocks = marks ? codeBlocks(marks) : []
    const items: (Item | {kind: 'codeblock'; text: string; start: number})[] = []
    const drawn = new Set<number>()
    parts.forEach((p, i) => {
      const end = starts[i]! + p.text.length
      let a = starts[i]!
      while (a < end) {
        const b = blocks.findIndex(([f, t]) => f <= a && a < t)
        if (b >= 0) {
          if (!drawn.has(b)) {
            drawn.add(b)
            items.push({kind: 'codeblock', text: whole.slice(blocks[b]![0], blocks[b]![1]), start: blocks[b]![0]})
          }
          a = Math.min(blocks[b]![1], end)
          continue
        }
        const next = blocks.find(([f]) => f > a && f < end)
        const to = next ? next[0] : end
        items.push({...p, text: whole.slice(a, to), start: a} as Item)
        a = to
      }
    })
    return {parts: items, whole, marks}
  })
  /* A part's text, styled where marked. */
  const shown = (p: {text: string; start: number}): JSX.Element => {
    const {whole, marks} = read()
    if (!marks) return p.text
    return <For each={markRuns(whole, marks, p.start, p.start + p.text.length)}>{(r) => <Styled run={r} />}</For>
  }
  return (
    <Dynamic component={props.inline ? 'span' : 'p'} class={props.inline ? props.class : (props.class ?? 'post-text')}>
      <For each={read().parts}>
        {(s) => (
          <Switch fallback={shown(s)}>
            <Match when={s.kind === 'codeblock'}>
              <CodeBlock text={s.text} />
            </Match>
            <Match when={s.kind === 'link' && safeHref((s as {uri: string}).uri)}>
              {(href) => (
                <a
                  href={href()}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  onClick={(e) => {
                    e.stopPropagation()
                    /* Link text that names another site asks first. */
                    if (linkRequiresWarning(href(), s.text)) {
                      e.preventDefault()
                      warnBeforeOpening({href: href(), displayText: s.text})
                    }
                  }}
                >
                  {shown(s)}
                  <span class="sr">, opens in a new tab</span>
                </a>
              )}
            </Match>
            <Match when={s.kind === 'mention' && s}>
              {(m) => (
                <HoverCard actor={(m() as {did: string}).did}>
                  <A class="mention" href={profilePath((m() as {did: string}).did)}>{shown(s)}</A>
                </HoverCard>
              )}
            </Match>
            <Match when={s.kind === 'tag' && s}>
              {(t) => (
                /* data-tag: its right-click (or menu key) opens the tag's menu (ContextMenuHost). */
                <A
                  class="tag"
                  href={`/hashtag/${encodeURIComponent((t() as {tag: string}).tag)}`}
                  data-tag={(t() as {tag: string}).tag}
                  data-author={props.authorHandle}
                  onClick={(e) => e.stopPropagation()}
                >
                  {shown(s)}
                </A>
              )}
            </Match>
          </Switch>
        )}
      </For>
    </Dynamic>
  )
}

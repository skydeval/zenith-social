/*
 * Text formatting written into a post's text, read as it's shown:
 * *italic*, **bold**, ***bold italic***, ~~strikethrough~~, `code`, and
 * code blocks between ``` (a language word may follow the opening ```, on
 * its line, and isn't shown).
 * The markers stay in the post (other apps show them as typed); here they're
 * hidden and the text between them is styled. Formatting nests (`**a *b***`
 * aside); code holds no formatting inside it. A `\` before a marker shows it
 * as typed. Markers never sit inside a link, mention or hashtag.
 *
 * Older forms work too, unannounced: _italic_ and /italic/, __bold__,
 * ___bold italic___ and ~strikethrough~. These never sit inside a word
 * (snake_case_name, and/or, he/him and ~5 stay as typed), a `\` before
 * them stays shown (so ¯\_(ツ)_/¯ is untouched), and a /italic/ holds no
 * other slash.
 */

export const ITALIC = 1
export const BOLD = 2
export const STRIKE = 4
export const CODE = 8
/** A code block (```); its own block, with nothing else inside. */
export const CODEBLOCK = 16

export type Marks = {
  /** Per UTF-16 unit: the styles on it. */
  style: Uint8Array
  /** Per UTF-16 unit: 1 for a marker (or escaping backslash) that isn't shown. */
  hidden: Uint8Array
}

export type Run = {text: string; style: number}

const MARKERS: [string, number][] = [
  ['***', ITALIC | BOLD],
  ['___', ITALIC | BOLD],
  ['**', BOLD],
  ['__', BOLD],
  ['~~', STRIKE],
  ['*', ITALIC],
  ['_', ITALIC],
  ['~', STRIKE],
  ['/', ITALIC],
]
const MARK_CHARS = new Set(['*', '~', '_', '/', '`', '\\'])
/** Markers a `\` hides itself before; before `_` and `/` it stays shown. */
const ESCAPABLE = new Set(['*', '~', '`', '\\'])
/** Characters whose runs may hold a shorter marker inside (`***` opening `**` or `*`). */
const NESTABLE = new Set(['*', '_'])
/* A letter or digit: a marker next to one on the outside is part of a word, not a marker. */
const WORDY = /[\p{L}\p{N}]/u
/** The older markers, which never sit inside a word. */
const strict = (m: string) => m[0] === '_' || m === '~' || m === '/'

/** `opaque[i]`: unit i is inside a link, mention or hashtag (no markers there). */
export function parseMarks(text: string, opaque?: Uint8Array): Marks {
  const n = text.length
  const style = new Uint8Array(n)
  const hidden = new Uint8Array(n)
  const free = (i: number) => !opaque || !opaque[i]
  /* How many of `ch` run from i. */
  const runAt = (i: number, ch: string, hi: number) => {
    let k = i
    while (k < hi && text[k] === ch && free(k)) k++
    return k - i
  }
  const apply = (from: number, to: number, s: number) => {
    for (let i = from; i < to; i++) style[i] |= s
  }

  function parse(lo: number, hi: number) {
    let i = lo
    while (i < hi) {
      const c = text[i]!
      if (!free(i) || !MARK_CHARS.has(c)) {
        i++
        continue
      }
      /* An escaped marker shows as typed. */
      if (c === '\\') {
        const next = text[i + 1]
        if (i + 1 < hi && next && next !== '\\' && ESCAPABLE.has(next) && free(i + 1)) {
          hidden[i] = 1
          i += 2
        } else i++
        continue
      }
      if (c === '`' && runAt(i, '`', hi) >= 3) {
        const block = findFence(i, hi)
        if (block) {
          const [contentFrom, contentTo, end] = block
          for (let k = i; k < contentFrom; k++) hidden[k] = 1
          for (let k = contentTo; k < end; k++) hidden[k] = 1
          /* A line break just before the block isn't shown: the block starts its own line. */
          if (i > lo && text[i - 1] === '\n') hidden[i - 1] = 1
          apply(contentFrom, contentTo, CODEBLOCK)
          i = end
        } else i += runAt(i, '`', hi)
        continue
      }
      if (c === '`' && runAt(i, '`', hi) === 2) {
        i += 2
        continue
      }
      if (c === '`') {
        const close = findCode(i + 1, hi)
        if (close !== undefined) {
          hidden[i] = hidden[close] = 1
          apply(i + 1, close, CODE)
          i = close + 1
        } else i++
        continue
      }
      const run = runAt(i, c, hi)
      const before = i > 0 ? text[i - 1]! : ''
      let matched = false
      for (const [m, s] of MARKERS) {
        if (m[0] !== c || m.length > run) continue
        /* Only the whole run opens (so `**` never opens as `*`), save `***` opening `**` or `*` around another. */
        if (m.length !== run && !(run === 3 && NESTABLE.has(c))) continue
        if (strict(m) && (WORDY.test(before) || before === '\\')) continue
        const close = findClose(i + m.length, hi, m)
        if (close === undefined) continue
        for (let k = 0; k < m.length; k++) hidden[i + k] = hidden[close + k] = 1
        apply(i + m.length, close, s)
        parse(i + m.length, close)
        i = close + m.length
        matched = true
        break
      }
      if (!matched) i += run
    }
  }

  /*
   * A code block from the ``` at `at`: [content from, content to, end], where
   * end is past the closing ``` and one line break after it. The opening line
   * may carry a language word; the line breaks next to the markers aren't
   * content. Undefined when it's never closed or holds nothing.
   */
  function findFence(at: number, hi: number): [number, number, number] | undefined {
    let from = at + 3
    const lang = /^[\w+#.-]*\n/.exec(text.slice(from, Math.min(hi, from + 40)))
    if (lang) from += lang[0].length
    const close = text.indexOf('```', from)
    if (close < 0 || close + 3 > hi || !free(close)) return undefined
    let to = close
    if (to > from && text[to - 1] === '\n') to--
    if (!text.slice(from, to).trim()) return undefined
    let end = close + 3
    if (end < hi && text[end] === '\n') end++
    return [from, to, end]
  }

  /* The closing backtick on the same line, with something between. */
  function findCode(from: number, hi: number): number | undefined {
    for (let k = from; k < hi; k++) {
      if (text[k] === '\n') return undefined
      if (text[k] === '`' && free(k)) return k > from ? k : undefined
    }
    return undefined
  }

  /*
   * The closing marker: a run of exactly the marker, after text that doesn't
   * start or end with a space (so "2 * 3 * 4" stays as typed). Code spans and
   * escapes between are stepped over.
   */
  function findClose(from: number, hi: number, m: string): number | undefined {
    const ch = m[0]!
    if (from >= hi || /\s/.test(text[from]!)) return undefined
    let k = from
    while (k < hi) {
      const c = text[k]!
      if (!free(k)) {
        k++
        continue
      }
      if (c === '\\') {
        k += 2
        continue
      }
      if (c === '`') {
        const fence = runAt(k, '`', hi) >= 3 ? findFence(k, hi) : undefined
        if (fence) {
          k = fence[2]
          continue
        }
        const close = findCode(k + 1, hi)
        k = close !== undefined ? close + 1 : k + 1
        continue
      }
      if (c === ch) {
        const run = runAt(k, ch, hi)
        const fits = run === m.length || (NESTABLE.has(ch) && run > m.length && run <= 3)
        const wordAfter = strict(m) && k + run < text.length && WORDY.test(text[k + run]!)
        if (fits && !wordAfter && k > from && !/\s/.test(text[k - 1]!)) {
          /* For a longer run, the marker closes at its end (`**a *b***`: the `*` closes first). */
          return k + run - m.length
        }
        /* A /italic/ holds no other slash (paths and and/or stay as typed). */
        if (m === '/') return undefined
        k += run
        continue
      }
      k++
    }
    return undefined
  }

  parse(0, n)
  return {style, hidden}
}

/** The shown text of [from, to) in runs of one style, markers left out. */
export function markRuns(text: string, marks: Marks, from: number, to: number): Run[] {
  const out: Run[] = []
  let cur: Run | undefined
  for (let i = from; i < to; i++) {
    if (marks.hidden[i]) continue
    const s = marks.style[i]!
    if (cur && cur.style === s) cur.text += text[i]
    else out.push((cur = {text: text[i]!, style: s}))
  }
  return out
}

/** The code blocks' spans in the text, [from, to) over their shown content. */
export function codeBlocks(marks: Marks, from = 0, to = marks.style.length): [number, number][] {
  const out: [number, number][] = []
  let start = -1
  for (let i = from; i <= to; i++) {
    const inBlock = i < to && !!(marks.style[i]! & CODEBLOCK)
    if (inBlock && start < 0) start = i
    else if (!inBlock && start >= 0) {
      out.push([start, i])
      start = -1
    }
  }
  return out
}

/** Whether the text could hold any formatting (a quick check before parsing). */
export function mayHaveMarks(text: string): boolean {
  return /[*~_/`]/.test(text)
}

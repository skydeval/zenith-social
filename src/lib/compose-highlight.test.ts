import {describe, expect, it} from 'vitest'

import {highlightPieces, mirrorGroups, overflowAt} from './compose-highlight'

const join = (ps: {text: string}[]) => ps.map((p) => p.text).join('')

describe('composer highlighting', () => {
  it('finds links, mentions, hashtags and spoiler markers, keeping the text exact', () => {
    const text = 'see example.com and https://a.test/x, hi @bob.test #art ||secret||'
    const ps = highlightPieces(text, 300)
    expect(join(ps)).toBe(text)
    expect(ps.filter((p) => p.kind).map((p) => [p.kind, p.text])).toEqual([
      ['link', 'example.com'],
      ['link', 'https://a.test/x'],
      ['mention', '@bob.test'],
      ['tag', '#art'],
      ['marker', '||'],
      ['marker', '||'],
    ])
  })

  it('marks what goes past the limit, by graphemes', () => {
    expect(overflowAt('abc', 3)).toBeUndefined()
    expect(overflowAt('👍🏽👍🏽x', 2)).toBe('👍🏽👍🏽'.length)
    const ps = highlightPieces('hello world', 5)
    expect(join(ps)).toBe('hello world')
    expect(ps.filter((p) => p.over).map((p) => p.text).join('')).toBe(' world')
  })

  it('splits a link that runs past the limit', () => {
    const ps = highlightPieces('ab example.com', 6)
    expect(ps.map((p) => [p.text, p.kind ?? '', !!p.over])).toEqual([
      ['ab ', '', false],
      ['exa', 'link', false],
      ['mple.com', 'link', true],
    ])
  })

  it('colours formatting markers, not loose ones', () => {
    const ps = highlightPieces('a **b** 2 * 3', 300)
    expect(ps.map((p) => [p.text, p.kind ?? ''])).toEqual([
      ['a ', ''],
      ['**', 'marker'],
      ['b', ''],
      ['**', 'marker'],
      [' 2 * 3', ''],
    ])
  })
})

describe('mirrorGroups: italic never wraps apart from its marks', () => {
  const I = 2
  it('keeps "*supposed*" one unbroken group, and spaces apart', () => {
    const pieces = [
      {text: 'the latter is '},
      {text: '*', kind: 'marker' as const},
      {text: 'supposed', style: I},
      {text: '*', kind: 'marker' as const},
      {text: ' to take'},
    ]
    const g = mirrorGroups(pieces, I)
    expect(g.map((x) => [x.pieces.map((p) => p.text).join(''), x.run])).toEqual([
      ['the', false], [' ', false], ['latter', false], [' ', false], ['is', false], [' ', false],
      ['*supposed*', true], [' ', false], ['to', false], [' ', false], ['take', false],
    ])
  })
  it('cuts several slanted words at their spaces', () => {
    const g = mirrorGroups([{text: '*', kind: 'marker' as const}, {text: 'a b', style: I}, {text: '*', kind: 'marker' as const}], I)
    expect(g.map((x) => [x.pieces.map((p) => p.text).join(''), x.run])).toEqual([['*a', true], [' ', false], ['b*', true]])
  })
})

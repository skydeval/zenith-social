import {describe, expect, it} from 'vitest'

import {BOLD, CODE, CODEBLOCK, codeBlocks, ITALIC, markRuns, parseMarks, STRIKE, UNDERLINE} from './marks'

const runs = (text: string, opaque?: Uint8Array) => markRuns(text, parseMarks(text, opaque), 0, text.length)

describe('text formatting', () => {
  it('reads each marker', () => {
    expect(runs('a *b* c')).toEqual([{text: 'a ', style: 0}, {text: 'b', style: ITALIC}, {text: ' c', style: 0}])
    expect(runs('**b**')).toEqual([{text: 'b', style: BOLD}])
    expect(runs('***b***')).toEqual([{text: 'b', style: BOLD | ITALIC}])
    expect(runs('~~b~~')).toEqual([{text: 'b', style: STRIKE}])
    expect(runs('`b`')).toEqual([{text: 'b', style: CODE}])
  })

  it('underlines with _ and __, never inside a word', () => {
    expect(runs('the labs _know_.')).toEqual([{text: 'the labs ', style: 0}, {text: 'know', style: UNDERLINE}, {text: '.', style: 0}])
    expect(runs('__b__')).toEqual([{text: 'b', style: UNDERLINE}])
    expect(runs('_two words_')).toEqual([{text: 'two words', style: UNDERLINE}])
    expect(runs('snake_case_name')).toEqual([{text: 'snake_case_name', style: 0}])
    expect(runs('a _b_c d')).toEqual([{text: 'a _b_c d', style: 0}])
    expect(runs('x_y _z_')).toEqual([{text: 'x_y ', style: 0}, {text: 'z', style: UNDERLINE}])
    expect(runs('_ a _')).toEqual([{text: '_ a _', style: 0}])
    expect(runs('\\_a_')).toEqual([{text: '_a_', style: 0}])
    expect(runs('*_a_*')).toEqual([{text: 'a', style: ITALIC | UNDERLINE}])
    expect(runs('~~_a_~~')).toEqual([{text: 'a', style: STRIKE | UNDERLINE}])
  })

  it('nests', () => {
    expect(runs('**a *b***')).toEqual([{text: 'a ', style: BOLD}, {text: 'b', style: BOLD | ITALIC}])
    expect(runs('*a **b***')).toEqual([{text: 'a ', style: ITALIC}, {text: 'b', style: BOLD | ITALIC}])
    expect(runs('~~a **b**~~')).toEqual([{text: 'a ', style: STRIKE}, {text: 'b', style: STRIKE | BOLD}])
  })

  it('keeps code as typed inside', () => {
    expect(runs('`*a*`')).toEqual([{text: '*a*', style: CODE}])
  })

  it('leaves loose markers as typed', () => {
    expect(runs('2 * 3 * 4')).toEqual([{text: '2 * 3 * 4', style: 0}])
    expect(runs('**open')).toEqual([{text: '**open', style: 0}])
    expect(runs('a ~ b ~~')).toEqual([{text: 'a ~ b ~~', style: 0}])
    expect(runs('``')).toEqual([{text: '``', style: 0}])
    expect(runs('`a\nb`')).toEqual([{text: '`a\nb`', style: 0}])
  })

  it('shows escaped markers as typed', () => {
    expect(runs('\\*a\\*')).toEqual([{text: '*a*', style: 0}])
  })

  it('finds no markers inside links', () => {
    const text = '*x.com/~~a~~*'
    const opaque = new Uint8Array(text.length)
    opaque.fill(1, 1, text.length - 1)
    expect(runs(text, opaque)).toEqual([{text: 'x.com/~~a~~', style: ITALIC}])
  })

  it('reads code blocks, with or without a language', () => {
    expect(runs('a\n```js\nlet x = *1*\n```\nb')).toEqual([
      {text: 'a', style: 0},
      {text: 'let x = *1*', style: CODEBLOCK},
      {text: 'b', style: 0},
    ])
    expect(runs('```one line```')).toEqual([{text: 'one line', style: CODEBLOCK}])
    expect(codeBlocks(parseMarks('x ```a``` y ```b```'))).toEqual([
      [5, 6],
      [15, 16],
    ])
  })

  it('leaves an unclosed or empty block as typed', () => {
    expect(runs('```open')).toEqual([{text: '```open', style: 0}])
    expect(runs('``````')).toEqual([{text: '``````', style: 0}])
  })
})


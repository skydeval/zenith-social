import {describe, expect, it} from 'vitest'

import {BOLD, CODE, CODEBLOCK, codeBlocks, ITALIC, markRuns, parseMarks, STRIKE} from './marks'

const runs = (text: string, opaque?: Uint8Array) => markRuns(text, parseMarks(text, opaque), 0, text.length)

describe('text formatting', () => {
  it('reads each marker', () => {
    expect(runs('a *b* c')).toEqual([{text: 'a ', style: 0}, {text: 'b', style: ITALIC}, {text: ' c', style: 0}])
    expect(runs('**b**')).toEqual([{text: 'b', style: BOLD}])
    expect(runs('***b***')).toEqual([{text: 'b', style: BOLD | ITALIC}])
    expect(runs('~~b~~')).toEqual([{text: 'b', style: STRIKE}])
    expect(runs('`b`')).toEqual([{text: 'b', style: CODE}])
  })

  it('reads the older forms, never inside a word', () => {
    expect(runs('the labs _know_.')).toEqual([{text: 'the labs ', style: 0}, {text: 'know', style: ITALIC}, {text: '.', style: 0}])
    expect(runs('_two words_')).toEqual([{text: 'two words', style: ITALIC}])
    expect(runs('__b__')).toEqual([{text: 'b', style: BOLD}])
    expect(runs('___b___')).toEqual([{text: 'b', style: BOLD | ITALIC}])
    expect(runs('__a _b___')).toEqual([{text: 'a ', style: BOLD}, {text: 'b', style: BOLD | ITALIC}])
    expect(runs('a ~b~ c')).toEqual([{text: 'a ', style: 0}, {text: 'b', style: STRIKE}, {text: ' c', style: 0}])
    expect(runs('so /very/ old')).toEqual([{text: 'so ', style: 0}, {text: 'very', style: ITALIC}, {text: ' old', style: 0}])
    expect(runs('**_a_**')).toEqual([{text: 'a', style: BOLD | ITALIC}])
    expect(runs('~~_a_~~')).toEqual([{text: 'a', style: STRIKE | ITALIC}])
  })

  it('leaves words, paths, numbers and shrugs as typed', () => {
    for (const t of [
      'snake_case_name',
      'a _b_c d',
      '_ a _',
      'and/or he/him w/o they/them / it/its',
      'see /usr/bin/ now',
      'lol /s',
      'about ~5 to ~10 min',
      'a~b~c',
      '¯\\_(ツ)_/¯',
      'x/y/z',
    ]) {
      expect(runs(t)).toEqual([{text: t, style: 0}])
    }
    expect(runs('x_y _z_')).toEqual([{text: 'x_y ', style: 0}, {text: 'z', style: ITALIC}])
    expect(runs('\\*a*')).toEqual([{text: '*a*', style: 0}])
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


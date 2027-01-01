import {describe, expect, it} from 'vitest'

import {latestStates} from './VirtualRow'

describe('rows reported while scrolling', () => {
  it('count only their latest state, so a row that went and came back stays', () => {
    const got = latestStates([
      {target: 'a', isIntersecting: false},
      {target: 'b', isIntersecting: false},
      {target: 'a', isIntersecting: true},
    ])
    expect([...got]).toEqual([
      ['a', true],
      ['b', false],
    ])
  })
})

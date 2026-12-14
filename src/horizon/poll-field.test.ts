import {describe, expect, it} from 'vitest'

import {POLL_KEY, setComposePoll, withComposePoll} from '#/horizon/poll-field'

describe('a poll on each post of a thread', () => {
  it('goes on its own post only, and clears for the next compose', () => {
    setComposePoll(undefined)
    setComposePoll({uri: 'at://a/app.nearhorizon.poll/1'}, 0)
    setComposePoll({uri: 'at://a/app.nearhorizon.poll/3'}, 2)
    expect(withComposePoll({text: 'one'}, 0)).toEqual({text: 'one', [POLL_KEY]: {uri: 'at://a/app.nearhorizon.poll/1'}})
    expect(withComposePoll({text: 'two'}, 1)).toEqual({text: 'two'})
    expect(withComposePoll({text: 'three'}, 2)).toEqual({text: 'three', [POLL_KEY]: {uri: 'at://a/app.nearhorizon.poll/3'}})
    setComposePoll(undefined)
    expect(withComposePoll({text: 'three'}, 2)).toEqual({text: 'three'})
  })
  it('with no place given, is the first post’s', () => {
    setComposePoll({options: ['a', 'b']})
    expect(withComposePoll({}, 0)).toEqual({[POLL_KEY]: {options: ['a', 'b']}})
    expect(withComposePoll({}, 1)).toEqual({})
    setComposePoll(undefined)
  })
})

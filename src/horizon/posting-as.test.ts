import {describe, expect, it} from 'vitest'

import {nextFrontMembers} from './posting-as'

const front = (members: {id: string; status?: string}[]) => ({members}) as never

describe('the front after a post', () => {
  it('makes the chosen members the ones fronting', () => {
    expect(nextFrontMembers(front([{id: 'a', status: 'engaging'}]), ['b'])).toEqual([{id: 'b', status: 'engaging'}])
  })
  it('clears who is fronting when everyone was deselected', () => {
    expect(nextFrontMembers(front([{id: 'a', status: 'engaging'}]), [])).toEqual([])
  })
  it('writes nothing when nobody was fronting and nobody is chosen', () => {
    expect(nextFrontMembers(front([]), [])).toBeUndefined()
    expect(nextFrontMembers(undefined, [])).toBeUndefined()
  })
})

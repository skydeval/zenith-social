import {expect, it} from 'vitest'

import {PULL_AT, pullKind, pullLength} from './pull'

it('tells a pull from a sideways drag, a scroll and a resting finger', () => {
  expect(pullKind(2, 3)).toBeUndefined()
  expect(pullKind(3, 20)).toBe('pull')
  expect(pullKind(20, 12)).toBe('other')
  expect(pullKind(0, -20)).toBe('other')
})

it('comes down at half the finger’s speed, never up, and stops past the point it refreshes', () => {
  expect(pullLength(40)).toBe(20)
  expect(pullLength(-30)).toBe(0)
  expect(pullLength(5000)).toBeGreaterThan(PULL_AT)
  expect(pullLength(5000)).toBe(pullLength(6000))
})

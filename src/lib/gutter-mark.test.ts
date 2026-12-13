import {describe, expect, it} from 'vitest'

import {CLEAR, GAP, pinchPath, RADIUS, STROKE} from './gutter-mark'

const nums = (p: string) => (p.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

describe('the gutter mark', () => {
  it('is symmetric between two columns', () => {
    const [x0, , x1] = nums(pinchPath())
    expect(x0).toBeCloseTo(-x1, 5)
  })
  it('stays clear of the columns once stroked', () => {
    /* The top corners sit on the corner curves, STROKE/2 inside the clearance: the stroke brings them out to CLEAR. */
    const [, , right] = nums(pinchPath())
    const cx = GAP / 2 + RADIUS
    const rr = RADIUS + CLEAR + STROKE / 2
    expect(Math.hypot(right - cx, 0 - RADIUS)).toBeCloseTo(rr, 1)
  })
  it('runs straight down the menu on the first column', () => {
    const p = pinchPath(true)
    expect(nums(p)[0]).toBeCloseTo(-GAP / 2 + CLEAR + STROKE / 2, 5)
    expect(p).not.toBe(pinchPath())
  })
})

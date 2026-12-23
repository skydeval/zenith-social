import {describe, expect, it} from 'vitest'

import {opChain, opNext, opNumbers} from './op-thread'

const A = 'did:plc:aaaa'
const B = 'did:plc:bbbb'
const item = (uri: string, depth: number, author: string, parent?: string, extra: Record<string, unknown> = {}) => ({
  uri,
  depth,
  value: {opThread: author === A, post: {author: {did: author}, record: parent ? {reply: {parent: {uri: parent}}} : {}}, ...extra},
})

describe('op thread', () => {
  const lens = [item('a1', 0, A), item('a2', 1, A, 'a1'), item('b1', 2, B, 'a2'), item('b2', 1, B, 'a1')]
  it('follows the author down from the first post', () => {
    expect(opChain(lens)).toEqual(['a1', 'a2'])
    expect(opNext(lens, 'a1')).toBe('a2')
    expect(opNext(lens, 'a2')).toBeUndefined()
  })
  it('numbers a thread that came without numbers', () => {
    expect(Object.fromEntries(opNumbers(lens))).toEqual({a1: {index: 1, count: 2}, a2: {index: 2, count: 2}})
  })
  it('keeps the numbers the answer gives', () => {
    const given = [item('a1', 0, A, undefined, {opThreadPostIndex: 1, opThreadPostCount: 3}), item('a2', 1, A, 'a1', {opThreadPostIndex: 2, opThreadPostCount: 3})]
    expect(opNumbers(given).get('a2')).toEqual({index: 2, count: 3})
  })
  it('numbers nothing for a single post, or when the first post is missing', () => {
    expect(opNumbers([item('a1', 0, A), item('b1', 1, B, 'a1')]).size).toBe(0)
    expect(opNumbers([item('a2', 0, A, 'a1'), item('a3', 1, A, 'a2')]).size).toBe(0)
  })
})

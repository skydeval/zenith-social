/*
 * A thread's own posts (the author replying to themself from the first
 * post down): their 1/N numbers, and which post continues which.
 *
 * Bluesky's thread answer numbers them (opThreadPostIndex/Count); an answer
 * without the numbers (Thread Lens) is numbered here from the chain itself.
 */

import type {PostNumber} from '../components/PostCard'

type Item = {uri: string; depth: number; value?: {opThread?: boolean; opThreadPostIndex?: number; opThreadPostCount?: number; post?: {author?: {did?: string}; record?: {reply?: {parent?: {uri?: string}}}}}}

/** The author's own chain from the first post, in order (empty when the first post isn't in the answer). */
export function opChain(items: Item[]): string[] {
  const posts = items.filter((i) => i.value?.post)
  const root = posts.find((i) => !i.value!.post!.record?.reply)
  const author = root?.value?.post?.author?.did
  if (!root || !author) return []
  const chain = [root.uri]
  for (;;) {
    const last = chain[chain.length - 1]
    const next = posts.find((i) => i.value!.post!.author?.did === author && i.value!.post!.record?.reply?.parent?.uri === last && i.value?.opThread !== false)
    if (!next || chain.includes(next.uri)) break
    chain.push(next.uri)
  }
  return chain
}

/** Each post's number in its thread, Bluesky's own where given, else counted here; only threads of 2 or more. */
export function opNumbers(items: Item[]): Map<string, PostNumber> {
  const out = new Map<string, PostNumber>()
  for (const i of items) {
    const v = i.value
    if (v && Number.isInteger(v.opThreadPostIndex) && Number.isInteger(v.opThreadPostCount)) out.set(i.uri, {index: v.opThreadPostIndex!, count: v.opThreadPostCount!})
  }
  if (out.size) return out
  const chain = opChain(items)
  if (chain.length >= 2) chain.forEach((uri, n) => out.set(uri, {index: n + 1, count: chain.length}))
  return out
}

/** The post that continues this one in its author's own thread, if it's in the answer. */
export function opNext(items: Item[], uri: string): string | undefined {
  const chain = opChain(items)
  const at = chain.indexOf(uri)
  return at >= 0 ? chain[at + 1] : undefined
}

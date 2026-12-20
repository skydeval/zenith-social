/*
 * What prism's `refract.*` answers are put through before they stand in for
 * Bluesky's. The AppView client checks a whole answer against its lexicon and
 * throws all of it away for one bad part, so a page is only ever made of
 * parts that pass: a missing union tag is put back, and what still doesn't
 * pass is left out by itself.
 */

import {jsonToLex} from '@atproto/lex'

import {app} from '#/lexicons'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const POST_VIEW = 'app.bsky.feed.defs#postView'

/** Put back the tag a feed item's root and parent need (they are unions), in place. */
export function tagReplies(value: unknown, depth = 0): void {
  if (depth > 40) return
  if (Array.isArray(value)) return value.forEach(v => tagReplies(v, depth + 1))
  if (!isObj(value)) return
  if (isObj(value.post) && isObj(value.reply)) {
    for (const key of ['root', 'parent']) {
      const ref = value.reply[key]
      if (isObj(ref) && ref.$type === undefined && isObj(ref.author) && isObj(ref.record)) ref.$type = POST_VIEW
    }
  }
  for (const [k, v] of Object.entries(value)) if (k !== 'record' && k !== 'value') tagReplies(v, depth + 1)
}

type Check = {safeParse: (v: unknown, o?: {strict?: boolean}) => {success: boolean}}
const passes = (schema: unknown, v: Obj) => {
  try {
    return (schema as Check).safeParse(jsonToLex(v as never, {strict: false}), {strict: false}).success
  } catch {
    return false
  }
}

export const validProfile = (v: Obj) => passes(app.bsky.actor.defs.profileViewDetailed, v)
export const validActor = (v: Obj) => passes(app.bsky.actor.defs.profileView, v)
export const validPost = (v: Obj) => passes(app.bsky.feed.defs.postView, v)

export const validNotification = (v: Obj) => passes(app.bsky.notification.listNotifications.notification, v)

/** The items that pass. One whose thread context is what's wrong is kept without it. */
export function validItems(items: Obj[]): Obj[] {
  return items.flatMap(item => {
    if (passes(app.bsky.feed.defs.feedViewPost, item)) return [item]
    if (!item.reply) return []
    const {reply: _, ...bare} = item
    return passes(app.bsky.feed.defs.feedViewPost, bare) ? [bare] : []
  })
}

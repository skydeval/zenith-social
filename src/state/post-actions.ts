import {type Client} from '@atproto/lex'
import {type AtUriString} from '@atproto/syntax'
import {deletePost, upsertProfile} from '@bsky/sdk'
import {createRoot} from 'solid-js'
import {createStore} from 'solid-js/store'

import {deletePrivatePost} from '#/horizon/private/api/writes'
import {mirrorThreadMute, muteThreadOnPrism} from '#/horizon/private/api/thread-mute'
import {isPrivatePostUri, isPrivateRead} from '#/horizon/private/uri'

import {app} from '../lexicons'
import type {PostView} from '../types'
import {isHiddenDisplay} from '#/horizon/umbrae/post-uri'
import {deleteHidden} from '#/horizon/umbrae/writes'
import {deletePrivateSpaceRecord, isPrivateSpaceRecord} from '#/horizon/umbrae/private-writes'
import {getCurrentDid} from '#/horizon/routing/current-clients'
import {noteThreadMute} from '../lib/app-push'

/*
 * The post menu's writes, with what each changes shown at once:
 * - delete: a kryphocron post through its own procedure, else the record;
 * - mute thread: a kryphocron root on prism, a public root on the AppView
 *   and mirrored to prism for members;
 * - pin: the profile record's pinnedPost.
 */
const state = createRoot(() => {
  const [s, set] = createStore<{deleted: Record<string, true>; threadMuted: Record<string, boolean>; pinned?: string | null}>({deleted: {}, threadMuted: {}})
  return {s, set}
})

export const isDeleted = (uri: string) => !!state.s.deleted[uri]

export async function removePost(pdsClient: Client, uri: string) {
  /* A hidden post (Umbrae) is deleted from its group, as the shared delete mutation does. */
  if (isHiddenDisplay(uri)) await deleteHidden(pdsClient, uri)
  else if (isPrivateSpaceRecord(uri)) await deletePrivateSpaceRecord(pdsClient, uri)
  else if (isPrivatePostUri(uri)) await deletePrivatePost(pdsClient, uri)
  else await pdsClient.call(deletePost, uri as AtUriString)
  state.set('deleted', uri, true)
}

export function isThreadMuted(post: PostView, rootUri: string) {
  const local = state.s.threadMuted[rootUri]
  return local ?? !!(post.viewer as {threadMuted?: boolean} | undefined)?.threadMuted
}

export async function setThreadMute(appviewClient: Client, post: PostView, rootUri: string, mute: boolean) {
  const before = state.s.threadMuted[rootUri]
  state.set('threadMuted', rootUri, mute)
  try {
    if (isPrivateRead(rootUri)) {
      await muteThreadOnPrism(rootUri, mute)
    } else {
      if (mute) await appviewClient.call(app.bsky.graph.muteThread, {root: rootUri as never})
      else await appviewClient.call(app.bsky.graph.unmuteThread, {root: rootUri as never})
      mirrorThreadMute(rootUri, mute)
      const did = getCurrentDid()
      if (did) noteThreadMute(did, rootUri, mute)
    }
  } catch (e) {
    state.set('threadMuted', rootUri, before as boolean)
    throw e
  }
}

export function isPinned(post: PostView) {
  if (state.s.pinned !== undefined) return state.s.pinned === post.uri
  return !!(post.viewer as {pinned?: boolean} | undefined)?.pinned
}

export async function setPinned(pdsClient: Client, post: PostView, pin: boolean) {
  const before = state.s.pinned
  state.set('pinned', pin ? post.uri : null)
  try {
    await pdsClient.call(upsertProfile, (existing) => {
      const next = {...(existing ?? {})} as Record<string, unknown>
      if (pin) next.pinnedPost = {uri: post.uri, cid: post.cid}
      else delete next.pinnedPost
      return next as never
    })
  } catch (e) {
    state.set('pinned', before)
    throw e
  }
}

import {applyDraftVisibility, captureDraftVisibility, isPrivateDraft, recordDraftVisibility} from '#/horizon/private/composer/drafts'

import {threadgateAllowUISettingToAllowRecordValue} from '#/state/queries/threadgate/util'

import {app} from '../lexicons'
import type {AllowSetting} from '../lib/settings-edits'
import type {Bridge} from './bridge'

/*
 * Saved drafts, kept by Bluesky's drafts service
 * (`app.bsky.draft.*` through the AppView), with the core record of
 * which drafts were kryphocron and their audience, kept on this device. A
 * draft with no such record opens as kryphocron with no audience chosen,
 * so nothing goes public by mistake.
 *
 * Text, labels and reply and quote settings are saved; media isn't yet.
 */
export type DraftText = {text: string; labels?: string[]}

export type DraftSummary = {
  id: string
  posts: DraftText[]
  updatedAt?: string
  kryphocron: boolean
}

type DraftPost = {$type?: string; text: string; labels?: {values: Array<{val: string}>}}
type DraftView = {id: string; draft: {posts: DraftPost[]}; createdAt?: string; updatedAt?: string}

function deviceName() {
  const ua = navigator.userAgent
  const browser = /Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `Zenith Social on ${browser}`.slice(0, 100)
}

/**
 * The composer's reply choice as the drafts service wants it: threadgate
 * rules, each with its `$type`. Anyone is left out (undefined), Nobody is [].
 * The composer's own `{type: …}` shape is refused by the service.
 */
export function draftThreadgate(allow: AllowSetting[]): unknown[] | undefined {
  return threadgateAllowUISettingToAllowRecordValue(allow as never) as unknown[] | undefined
}

export function toServerDraft(posts: DraftText[], threadgateAllow: unknown[] | undefined, quotesOff: boolean) {
  return {
    $type: 'app.bsky.draft.defs#draft',
    deviceName: deviceName(),
    posts: posts.map((p) => ({
      $type: 'app.bsky.draft.defs#draftPost',
      text: p.text,
      ...(p.labels?.length ? {labels: {$type: 'com.atproto.label.defs#selfLabels', values: p.labels.map((val) => ({val}))}} : {}),
    })),
    ...(threadgateAllow ? {threadgateAllow} : {}),
    ...(quotesOff ? {postgateEmbeddingRules: [{$type: 'app.bsky.feed.postgate#disableRule'}]} : {}),
  }
}

export function fromServerDraft(view: DraftView): DraftSummary {
  return {
    id: view.id,
    posts: view.draft.posts.map((p) => ({text: p.text, labels: p.labels?.values.map((v) => v.val)})),
    updatedAt: view.updatedAt ?? view.createdAt,
    kryphocron: isPrivateDraft(view.id),
  }
}

/** Save (or update) a draft. The visibility is taken before any await. */
export async function saveDraft(
  bridge: Bridge,
  input: {posts: DraftText[]; threadgateAllow?: unknown[]; quotesOff?: boolean; id?: string},
): Promise<string> {
  const visibility = captureDraftVisibility()
  const draft = toServerDraft(input.posts, input.threadgateAllow, !!input.quotesOff)
  const av = bridge.clients.appviewClient
  let id = input.id
  if (id) {
    await av.call(app.bsky.draft.updateDraft, {draft: {id, draft}} as never)
  } else {
    id = ((await av.call(app.bsky.draft.createDraft, {draft} as never)) as unknown as {id: string}).id
  }
  recordDraftVisibility(id, visibility)
  return id
}

export async function listDrafts(bridge: Bridge, cursor?: string): Promise<{drafts: DraftSummary[]; cursor?: string}> {
  const r = (await bridge.clients.appviewClient.call(app.bsky.draft.getDrafts, {cursor} as never)) as unknown as {drafts: DraftView[]; cursor?: string}
  return {drafts: r.drafts.map(fromServerDraft), cursor: r.cursor}
}

export async function deleteDraft(bridge: Bridge, id: string) {
  await bridge.clients.appviewClient.call(app.bsky.draft.deleteDraft, {id} as never)
}

/** Put the draft's saved visibility into the compose store. */
export const restoreDraftVisibility = applyDraftVisibility

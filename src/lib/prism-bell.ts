/*
 * The bell for an account Bluesky withholds (one prism serves): Bluesky never
 * tells you of its posts, so the bell is kept at prism, in the same place as
 * Bluesky's own bell (prism's answer to Bluesky's requests, through your own
 * server). Used only for those accounts.
 */

import type {Client} from '@atproto/lex'

import {PRISM_SERVICE} from '#/horizon/routing/prism'
import {pdsProcedure, pdsQuery} from '#/horizon/umbrae/pds'

import {type Flags, OFF} from './activity'

export type PrismBellProfile = {did: string; viewer?: {activitySubscription?: {post?: boolean; reply?: boolean}}; associated?: {activitySubscription?: {allowSubscriptions?: string}}}

const flagsOf = (f: {post?: boolean; reply?: boolean} | undefined): Flags => ({post: !!f?.post, reply: !!f?.reply})

export async function putPrismBell(pds: Client, subject: string, flags: Flags): Promise<void> {
  await pdsProcedure(pds, 'app.bsky.notification.putActivitySubscription', {subject, activitySubscription: {post: flags.post, reply: flags.reply}}, {proxy: PRISM_SERVICE})
}

export async function listPrismBells(pds: Client, cursor?: string): Promise<{subscriptions: PrismBellProfile[]; cursor?: string}> {
  const page = await pdsQuery<{subscriptions?: PrismBellProfile[]; cursor?: string}>(pds, 'app.bsky.notification.listActivitySubscriptions', {limit: '100', ...(cursor ? {cursor} : {})}, {proxy: PRISM_SERVICE})
  return {subscriptions: page.subscriptions ?? [], cursor: page.cursor}
}

/** Your prism-kept bell for `subject` (a few pages of your list at most). */
export async function readPrismBell(pds: Client, subject: string): Promise<Flags> {
  let cursor: string | undefined
  for (let i = 0; i < 10; i++) {
    const page = await listPrismBells(pds, cursor)
    const row = page.subscriptions.find((p) => p.did === subject)
    if (row) return flagsOf(row.viewer?.activitySubscription)
    if (!page.cursor) break
    cursor = page.cursor
  }
  return OFF
}

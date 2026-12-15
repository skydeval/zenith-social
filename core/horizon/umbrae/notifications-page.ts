/*
 * One page of the reader's hidden notifications in the stock grouped shape
 * (Umbrae parity stage 1d), so the stock notification rows draw them as
 * kryphocron's are drawn (`private/notifications/page.ts`).
 *
 * prism lists replies, likes, reposts, quotes and mentions on the reader's
 * hidden posts (A-145), and, when the reader turned it on, new posts in
 * their groups and communities. Each becomes a stock notification:
 * - the author merged with their public profile, so stock moderation sees
 *   the AppView's mute and block state;
 * - a like or repost carries a stock like or repost record naming the
 *   reader's hidden post, which is how the stock grouping finds its subject;
 * - a reply, quote or mention carries a stock post record.
 * The page is grouped by the stock grouping and its posts read through the
 * adapter: hidden ones from prism, public ones from the AppView.
 *
 * Hidden addresses are group record URIs, not plain at-URIs, so items are
 * built here rather than checked against the stock notification schema.
 */

import {type LoadedGroupedNotificationsPage} from '#/state/queries/notifications/grouped'
import {type Notification} from '#/state/queries/notifications/types'
import {buildGroupedPage} from '#/horizon/notifications/grouped-fallback'
import {fetchPublicAuthors} from '#/horizon/private/adapt/profiles'
import {requireCurrentClients} from '#/horizon/routing/current-clients'
import {type app} from '#/lexicons'
import {fetchPostViews} from './adapt'
import {
  type CommunityInviteNotification,
  type HiddenNotification,
  listHiddenNotifications,
} from './read'

type ProfileViewBasic = app.bsky.actor.defs.ProfileViewBasic

/** Notifications per prism request. */
export const HIDDEN_NOTIFICATIONS_PAGE_SIZE = 50

const REASONS = new Set(['reply', 'like', 'repost', 'quote', 'mention', 'post'])

/**
 * prism's `post` (a new post in a group or community you're in) is drawn as
 * the stock new-post row, the one for accounts whose posts notify you.
 */
const STOCK_REASON: Record<string, string> = {post: 'subscribed-post'}

/**
 * A hidden notification as a stock one, or `undefined` for a reason the
 * stock rows don't draw, or a like or repost with no subject.
 */
export function toStockNotification(
  item: HiddenNotification,
  profile: ProfileViewBasic | undefined,
): Notification | undefined {
  if (!REASONS.has(item.reason)) return undefined
  const createdAt = item.record.createdAt ?? item.indexedAt
  let record: Record<string, unknown>
  if (item.reason === 'like' || item.reason === 'repost') {
    if (!item.subject) return undefined
    record = {
      $type:
        item.reason === 'like' ? 'app.bsky.feed.like' : 'app.bsky.feed.repost',
      subject: {uri: item.subject, cid: ''},
      createdAt,
    }
  } else {
    record = {
      $type: 'app.bsky.feed.post',
      text: item.record.text ?? '',
      ...(item.record.facets ? {facets: item.record.facets} : {}),
      createdAt,
    }
  }
  const {$type: _type, ...rest} = profile ?? ({} as Partial<ProfileViewBasic>)
  return {
    uri: item.uri,
    cid: item.cid,
    author: {
      ...rest,
      did: item.author.did,
      handle: rest.handle ?? item.author.handle ?? 'handle.invalid',
    },
    reason: STOCK_REASON[item.reason] ?? item.reason,
    ...(item.subject ? {reasonSubject: item.subject} : {}),
    record,
    isRead: item.isRead,
    indexedAt: item.indexedAt,
    labels: [],
  } as Notification
}

/** One load of the hidden notifications from `cursor`, grouped and hydrated. */
export async function fetchHiddenNotificationsPage({
  cursor,
  viewerDid,
  requestedAt,
}: {
  cursor: string | undefined
  viewerDid: string | undefined
  requestedAt: number
}): Promise<
  LoadedGroupedNotificationsPage & {
    invites: Array<CommunityInviteNotification & {profile?: ProfileViewBasic}>
    /** Poll notifications, beside the page (the stock grouping has no kind for them). */
    polls: Record<string, unknown>[]
  }
> {
  const clients = requireCurrentClients()
  const page = await listHiddenNotifications(clients.pdsClient, {
    ...(cursor ? {cursor} : {}),
    limit: HIDDEN_NOTIFICATIONS_PAGE_SIZE,
  })
  const profiles = await fetchPublicAuthors(clients.appviewClient, [
    ...page.notifications.map(n => n.author.did),
    ...page.invites.flatMap(n => (n.author ? [n.author.did] : [])),
  ]).catch(() => new Map<string, ProfileViewBasic>())
  const notifications = page.notifications.flatMap(
    n => toStockNotification(n, profiles.get(n.author.did)) ?? [],
  )
  /* Invitations aren't stock notifications: they go beside the page, with their inviter's profile. */
  const invites = page.invites.map(n => ({
    ...n,
    profile: n.author ? profiles.get(n.author.did) : undefined,
  }))
  const grouped = await buildGroupedPage({
    client: clients.appviewClient,
    notifications,
    readPosts: uris =>
      fetchPostViews(clients.pdsClient, clients.appviewClient, uris),
    cursor: page.cursor,
    seenAt: page.seenAt,
    viewerDid,
    requestedAt,
  })
  return {...grouped, invites, polls: page.polls}
}

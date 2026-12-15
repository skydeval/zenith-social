import type {Client} from '@atproto/lex'

/*
 * Poll notifications from prism (`app.nearhorizon.poll.*`), for polls on
 * public posts: votes on your poll, a poll ending within the hour (yours, or
 * one you voted on), and a poll that has ended. Quiet by design: no one is
 * ever named, so a vote is only "your poll has new votes". Kryphocron and
 * Umbrae polls come on their own notification feeds with the same reasons,
 * and turn into the same rows with `pollRow`.
 */

export const POLL_REASONS = ['poll-vote', 'poll-ending', 'poll-ended'] as const
export type PollReason = (typeof POLL_REASONS)[number]
export const isPollReason = (r: unknown): r is PollReason => POLL_REASONS.includes(r as PollReason)

/** The row's type for each reason. */
export const POLL_TYPES: Record<PollReason, 'pollVote' | 'pollEnding' | 'pollEnded'> = {
  'poll-vote': 'pollVote',
  'poll-ending': 'pollEnding',
  'poll-ended': 'pollEnded',
}

export type PollNote = {
  /** The poll, as getPolls takes it. */
  uri: string
  /** The post to open; undefined when prism doesn't know it (the row then doesn't open anything). */
  postUri?: string
  question?: string
  /** You made the poll (else you voted on it). */
  isCreator: boolean
  /** New votes in this group, when prism gives it. */
  count?: number
}

export type PollRow = {id: string; type: 'pollVote' | 'pollEnding' | 'pollEnded'; isRead: boolean; indexedAt: string; poll: PollNote}

const POST_URI = /^at:(\/\/|space\/).+\/(app\.bsky\.feed\.post|tools\.umbrae\.post|tools\.kryphocron\.feed\.postPrivate)\/[^/]+$/

/** A row from one of prism's poll notifications, or undefined when it isn't one. */
export function pollRow(n: unknown): PollRow | undefined {
  const x = n as {
    uri?: unknown
    reason?: unknown
    reasonSubject?: unknown
    poll?: unknown
    question?: unknown
    isCreator?: unknown
    voterCount?: unknown
    indexedAt?: unknown
    isRead?: unknown
  } | null
  if (!x || !isPollReason(x.reason) || typeof x.indexedAt !== 'string') return undefined
  const subject = typeof x.reasonSubject === 'string' ? x.reasonSubject : undefined
  const poll = typeof x.poll === 'string' ? x.poll : subject
  if (!poll) return undefined
  /* A vote is only ever on your own poll. */
  const isCreator = x.reason === 'poll-vote' ? true : x.isCreator === true
  return {
    /* Not the item's uri: on every feed that is the post (or poll), the same for each reason. */
    id: `${x.reason} ${poll} ${x.indexedAt}`,
    type: POLL_TYPES[x.reason],
    isRead: x.isRead === true,
    indexedAt: x.indexedAt,
    poll: {
      uri: poll,
      ...(subject && POST_URI.test(subject) ? {postUri: subject} : {}),
      ...(typeof x.question === 'string' && x.question.trim() ? {question: x.question.trim()} : {}),
      isCreator,
      ...(typeof x.voterCount === 'number' && x.voterCount > 0 ? {count: x.voterCount} : {}),
    },
  }
}

/** Rows from a feed's poll items, leaving out any that aren't. */
export const pollRows = (items: unknown[] | undefined): PollRow[] => (items ?? []).flatMap((n) => pollRow(n) ?? [])

/** The row's line: what happened. */
export function pollRowText(type: PollRow['type'], isCreator: boolean): string {
  if (type === 'pollVote') return 'Your poll has new votes'
  if (type === 'pollEnding') return isCreator ? 'Your poll ends within the hour' : 'A poll you voted on ends within the hour'
  return isCreator ? 'Your poll has ended' : 'A poll you voted on has ended'
}

type Call = (nsid: string, opts: {method: 'GET' | 'POST'; params?: Record<string, unknown>; body?: Record<string, unknown>}) => Promise<unknown>

/** prism's poll calls, through the prism client (lenient: these aren't in the app's lexicons). */
function prismCall(prism: Client): Call {
  return (nsid, {method, params, body}) =>
    (prism as unknown as {fetchHandler: (path: string, init: RequestInit) => Promise<Response>})
      .fetchHandler(`/xrpc/${nsid}${params ? `?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}` : ''}`, {
        method,
        headers: body ? {'content-type': 'application/json'} : {},
        ...(body ? {body: JSON.stringify(body)} : {}),
      })
      .then(async (r) => {
        if (!r.ok) throw new Error(`${nsid}: ${r.status}`)
        return r.status === 200 ? r.json().catch(() => ({})) : {}
      })
}

/** A page of public polls' notifications. */
export async function listPollNotifications(prism: Client, cursor?: string, limit = 30): Promise<{rows: PollRow[]; cursor?: string; seenAt?: string}> {
  const out = (await prismCall(prism)('app.nearhorizon.poll.listNotifications', {method: 'GET', params: {limit, cursor}})) as {notifications?: unknown[]; cursor?: unknown; seenAt?: unknown}
  return {
    rows: pollRows(out.notifications),
    ...(typeof out.cursor === 'string' ? {cursor: out.cursor} : {}),
    ...(typeof out.seenAt === 'string' ? {seenAt: out.seenAt} : {}),
  }
}

export async function pollUnreadCount(prism: Client): Promise<number> {
  const out = (await prismCall(prism)('app.nearhorizon.poll.getUnreadCount', {method: 'GET'})) as {count?: unknown}
  return typeof out.count === 'number' ? out.count : 0
}

export async function markPollNotificationsSeen(prism: Client, seenAt: string): Promise<void> {
  await prismCall(prism)('app.nearhorizon.poll.updateSeen', {method: 'POST', body: {seenAt}})
}

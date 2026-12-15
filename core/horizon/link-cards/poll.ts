/*
 * A post's poll on its link card: prism's view of it, as a signed-out reader
 * gets it. prism only gives counts when the poll lets everyone see them (an
 * "always" poll, or one that has ended), so the card shows the results then,
 * and otherwise the choices and when the results show. Only public poll
 * records: a kryphocron or Umbrae poll is never looked up. Pure, apart from
 * `fetchPollCard`, which is given its fetch. Relative imports only.
 */

export type CardPoll = {
  question?: string
  /** The choices still in the poll, with each one's share when the results show. */
  options: Array<{text: string; votes?: number; percent?: number}>
  /** How many people voted, when the results show. */
  voters?: number
  multiSelect: boolean
  ended: boolean
  endsAt: string
  /** When the results aren't shown: who sees them, and when. */
  resultsNote?: string
}

const POLL_URI = /^at:\/\/[^/]+\/app\.nearhorizon\.poll\/[^/]+$/

/** The public poll a post points at, from its record's `app.nearhorizon.poll` key. */
export function cardPollUri(record: unknown): string | undefined {
  const field = (record as Record<string, unknown> | undefined)?.['app.nearhorizon.poll'] as {uri?: unknown} | undefined
  return typeof field?.uri === 'string' && POLL_URI.test(field.uri) ? field.uri : undefined
}

/** Shares that add up to 100 (largest remainders), for a one-answer poll. */
function shares(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0)
  if (!total) return counts.map(() => 0)
  const raw = counts.map(c => (c / total) * 100)
  const out = raw.map(Math.floor)
  let left = 100 - out.reduce((a, b) => a + b, 0)
  for (const {i} of raw.map((r, i) => ({i, rem: r - Math.floor(r)})).sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break
    out[i]!++
    left--
  }
  return out
}

/** The card's poll from prism's PollView, or undefined when it isn't one. */
export function buildCardPoll(view: unknown, now = Date.now()): CardPoll | undefined {
  const v = view as {
    question?: unknown
    options?: Array<{text?: unknown; voteCount?: unknown; removed?: unknown}>
    endsAt?: unknown
    closedAt?: unknown
    multiSelect?: unknown
    resultVisibility?: unknown
    totalVotes?: unknown
  } | null
  if (!v || !Array.isArray(v.options) || typeof v.endsAt !== 'string') return undefined
  const live = v.options.filter(o => o && typeof o.text === 'string' && o.removed !== true) as Array<{text: string; voteCount?: unknown}>
  if (live.length < 2) return undefined
  const ended = typeof v.closedAt === 'string' || Date.parse(v.endsAt) <= now
  const multiSelect = v.multiSelect === true
  const counted = live.every(o => typeof o.voteCount === 'number')
  const poll: CardPoll = {
    question: typeof v.question === 'string' && v.question.trim() ? v.question.trim() : undefined,
    options: live.map(o => ({text: o.text})),
    multiSelect,
    ended,
    endsAt: v.endsAt,
  }
  if (counted) {
    const counts = live.map(o => o.voteCount as number)
    const voters = typeof v.totalVotes === 'number' ? v.totalVotes : counts.reduce((a, b) => a + b, 0)
    /* One answer: shares of the votes. Several: the share of voters who picked each. */
    const pct = multiSelect ? counts.map(c => (voters > 0 ? Math.round((c / voters) * 100) : 0)) : shares(counts)
    poll.options = live.map((o, i) => ({text: o.text, votes: counts[i], percent: pct[i]}))
    poll.voters = voters
  } else {
    const vis = v.resultVisibility
    poll.resultsNote =
      vis === 'creatorOnly'
        ? 'Only the author sees the results.'
        : vis === 'afterEnd'
          ? 'Results show once it ends.'
          : 'Results show to voters, and to everyone once it ends.'
  }
  return poll
}

/** prism's view of the poll, signed out; undefined if it can't be had. */
export async function fetchPollCard(
  uri: string,
  getJson: (url: string) => Promise<Record<string, unknown> | undefined>,
  prism: string,
): Promise<CardPoll | undefined> {
  const body = await getJson(`${prism}/xrpc/app.nearhorizon.poll.getPolls?uris=${encodeURIComponent(uri)}`)
  const polls = body?.polls
  return Array.isArray(polls) ? buildCardPoll(polls.find(p => (p as {uri?: unknown})?.uri === uri) ?? polls[0]) : undefined
}

function timeLeft(endsAt: string, now: number): string {
  const ms = Date.parse(endsAt) - now
  const m = Math.max(1, Math.round(ms / 60_000))
  if (m < 60) return `${m} min left`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} left`
  const d = Math.round(h / 24)
  return `${d} days left`
}

/** A ten-step bar for a share. */
function bar(percent: number): string {
  const filled = Math.round(percent / 10)
  return '▰'.repeat(filled) + '▱'.repeat(10 - filled)
}

/** The poll as plain lines, for the card's description. */
export function pollLines(poll: CardPoll, now = Date.now()): string[] {
  const lines = [`📊 ${poll.question ?? (poll.multiSelect ? 'Poll (pick any)' : 'Poll')}`]
  /* Bars once someone has voted; before that (or with the results hidden) just the choices. */
  const bars = !!poll.voters
  for (const o of poll.options) {
    lines.push(bars && o.percent !== undefined ? `${bar(o.percent)} ${o.percent}% ${o.text}` : `◦ ${o.text}`)
  }
  const when = poll.ended ? 'Ended' : timeLeft(poll.endsAt, now)
  const foot =
    poll.voters === undefined
      ? `${when} · ${poll.resultsNote}`
      : poll.voters === 0
        ? `No votes yet · ${when}`
        : `${poll.voters} ${poll.voters === 1 ? 'vote' : 'votes'} · ${when}`
  lines.push(foot)
  return lines
}

/*
 * Polls (docs/internal/handoff/polls-2026-12-13.md): the poll is a public
 * `app.nearhorizon.poll` record in the author's repo, which the post quotes;
 * each vote is a private `app.nearhorizon.poll.vote` in the voter's only-me
 * Umbrae space, one per voter per poll; prism counts them and serves
 * `app.nearhorizon.poll.getPolls`. These are the pure parts: checking a
 * draft, building records, the vote's key, and reading prism's answer.
 */

/** Polls in this build: off on the live site until voting works without spaces too (the composer's button and the poll cards). */
export const POLLS_ON = false

export const POLL_COLLECTION = 'app.nearhorizon.poll'
export const VOTE_COLLECTION = 'app.nearhorizon.poll.vote'
export const GET_POLLS = 'app.nearhorizon.poll.getPolls'

export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 6
export const MAX_OPTION_GRAPHEMES = 100
export const MAX_QUESTION_GRAPHEMES = 300
export const MIN_DURATION_MS = 5 * 60_000
export const MAX_DURATION_MS = 7 * 24 * 60 * 60_000

/** How long a poll runs, as the composer offers it. */
export const DURATIONS: Array<{label: string; ms: number}> = [
  {label: '1 hour', ms: 60 * 60_000},
  {label: '6 hours', ms: 6 * 60 * 60_000},
  {label: '1 day', ms: 24 * 60 * 60_000},
  {label: '3 days', ms: 3 * 24 * 60 * 60_000},
  {label: '7 days', ms: MAX_DURATION_MS},
]

/**
 * Who sees the results: `afterVote` (voters and the author, everyone once it
 * ends; the default), `afterEnd` (the author, everyone once it ends),
 * `creatorOnly` (the author only), `always` (everyone, live).
 */
export type ResultVisibility = 'afterVote' | 'afterEnd' | 'creatorOnly' | 'always'
export const RESULT_VISIBILITY: Array<{value: ResultVisibility; label: string}> = [
  {value: 'afterVote', label: 'After voting'},
  {value: 'afterEnd', label: 'When it ends'},
  {value: 'creatorOnly', label: 'Only me'},
  {value: 'always', label: 'Always'},
]

export type PollDraft = {question?: string; options: string[]; durationMs: number; multiSelect?: boolean; resultVisibility?: ResultVisibility}

const AT_ADDRESS = /^at:(\/\/|space\/)\S+$/

const graphemes = (s: string) => {
  const Seg = (Intl as {Segmenter?: new (l?: string, o?: {granularity: string}) => {segment(s: string): Iterable<unknown>}}).Segmenter
  return Seg ? [...new Seg(undefined, {granularity: 'grapheme'}).segment(s)].length : [...s].length
}

/** What's wrong with a draft, for the composer to say; undefined when it can be posted. */
export function pollDraftProblem(d: PollDraft): string | undefined {
  const options = d.options.map((o) => o.trim())
  if (options.length < MIN_OPTIONS) return `A poll needs at least ${MIN_OPTIONS} choices.`
  if (options.length > MAX_OPTIONS) return `A poll can have up to ${MAX_OPTIONS} choices.`
  if (options.some((o) => !o)) return 'Fill in every choice, or remove the empty ones.'
  /* An address on its own would be hidden from some viewers in a kryphocron or Umbrae post, which would move the choices. */
  if ([...options, d.question?.trim() ?? ''].some((o) => AT_ADDRESS.test(o))) return 'A choice or question can’t be just an at:// address.'
  if (options.some((o) => graphemes(o) > MAX_OPTION_GRAPHEMES)) return `Each choice can be up to ${MAX_OPTION_GRAPHEMES} characters.`
  if (new Set(options.map((o) => o.toLocaleLowerCase())).size !== options.length) return 'Each choice needs to be different.'
  if (d.question && graphemes(d.question.trim()) > MAX_QUESTION_GRAPHEMES) return `The question can be up to ${MAX_QUESTION_GRAPHEMES} characters.`
  if (!(d.durationMs >= MIN_DURATION_MS && d.durationMs <= MAX_DURATION_MS)) return 'A poll runs from 5 minutes to 7 days.'
  return undefined
}

/** The poll record for a draft (check it with pollDraftProblem first). */
export function pollRecord(d: PollDraft, now = new Date()): Record<string, unknown> {
  const question = d.question?.trim()
  return {
    $type: POLL_COLLECTION,
    ...(question ? {question} : {}),
    options: d.options.map((text) => ({text: text.trim()})),
    ...(d.multiSelect ? {multiSelect: true} : {}),
    ...(d.resultVisibility && d.resultVisibility !== 'afterVote' ? {resultVisibility: d.resultVisibility} : {}),
    endsAt: new Date(now.getTime() + d.durationMs).toISOString(),
    createdAt: now.toISOString(),
  }
}

/** The poll inside a kryphocron or Umbrae post (no `$type`: it's part of the post). */
export function inlinePoll(d: PollDraft, now = new Date()): Record<string, unknown> {
  const {$type: _, ...rest} = pollRecord(d, now)
  return rest
}

const B32 = 'abcdefghijklmnopqrstuvwxyz234567'

/**
 * A vote's rkey: one per voter per poll, so voting again replaces it. The
 * first 20 bytes of SHA-256(poll URI) in lowercase base32, no padding
 * (32 characters).
 */
export async function voteRkey(pollUri: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pollUri))).slice(0, 20)
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of digest) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

/** A vote: one choice, or several on a multi-select poll (indexes, sorted, each once). */
export function voteRecord(poll: {uri: string; cid: string}, options: number[], now = new Date()): Record<string, unknown> {
  return {$type: VOTE_COLLECTION, subject: {uri: poll.uri, cid: poll.cid}, options: [...new Set(options)].sort((a, b) => a - b), createdAt: now.toISOString()}
}

/** prism's view of a poll: counts only for someone who voted, its author, or once it's over. A removed choice keeps its index, marked `removed`. */
export type PollView = {
  uri: string
  cid: string
  question?: string
  options: Array<{index: number; text: string; voteCount?: number; removed?: boolean}>
  endsAt: string
  closedAt?: string
  editedAt?: string
  createdAt?: string
  multiSelect?: boolean
  resultVisibility?: ResultVisibility
  /** How many people voted (on a multi-select poll, fewer than the choices picked). */
  totalVotes?: number
  viewer?: {votedOptions?: number[]; isCreator: boolean}
}

/** An edit to a running poll: choices by index (a removed one stays, marked), new ones added at the end. */
export type PollEdit = {question?: string; options: Array<{text: string; removed?: boolean}>; endsAt: string}

/** What's wrong with an edit (undefined when it can be saved). `createdAt`: the poll's, for the 7 day limit. */
export function pollEditProblem(e: PollEdit, createdAt: string, now = Date.now()): string | undefined {
  const live = e.options.filter((o) => !o.removed)
  const problem = pollDraftProblem({question: e.question, options: live.map((o) => o.text), durationMs: MIN_DURATION_MS})
  if (problem) return problem
  if (e.options.length > MAX_OPTIONS) return `A poll can have up to ${MAX_OPTIONS} choices, counting removed ones.`
  const ends = Date.parse(e.endsAt)
  if (!Number.isFinite(ends)) return 'Choose when it ends.'
  if (ends < now + MIN_DURATION_MS) return 'It needs to end at least 5 minutes from now.'
  if (ends > Date.parse(createdAt) + MAX_DURATION_MS) return 'A poll can run for up to 7 days from when it was posted.'
  return undefined
}

/** The poll's value with an edit applied (createdAt and closedAt kept). */
export function applyPollEdit(value: Record<string, unknown>, e: PollEdit): Record<string, unknown> {
  const question = e.question?.trim()
  const next: Record<string, unknown> = {...value, options: e.options.map((o) => (o.removed ? {text: o.text.trim(), removed: true} : {text: o.text.trim()})), endsAt: new Date(Date.parse(e.endsAt)).toISOString()}
  if (question) next.question = question
  else delete next.question
  return next
}

/** A poll from prism's answer, or undefined when it isn't one we can show. */
export function readPollView(v: unknown): PollView | undefined {
  const p = v as Partial<PollView> | null
  if (!p || typeof p.uri !== 'string' || typeof p.cid !== 'string' || typeof p.endsAt !== 'string' || !Array.isArray(p.options)) return undefined
  const options = p.options.filter((o): o is PollView['options'][number] => !!o && typeof o.text === 'string' && Number.isInteger(o.index))
  if (options.filter((o) => !o.removed).length < MIN_OPTIONS) return undefined
  const voted = (p.viewer as {votedOptions?: unknown} | undefined)?.votedOptions
  return {
    ...(p as PollView),
    options,
    multiSelect: p.multiSelect === true,
    resultVisibility: readVisibility(p.resultVisibility),
    ...(p.viewer ? {viewer: {isCreator: !!p.viewer.isCreator, ...(Array.isArray(voted) ? {votedOptions: voted.filter((n): n is number => Number.isInteger(n))} : {})}} : {}),
  }
}

/** The poll as its record says, for showing before prism answers (no counts). */
export function pollFromRecord(uri: string, cid: string, record: unknown): PollView | undefined {
  const r = record as {question?: unknown; options?: unknown; endsAt?: unknown; closedAt?: unknown} | null
  if (!r || !Array.isArray(r.options) || typeof r.endsAt !== 'string') return undefined
  const options = r.options.flatMap((o, index) =>
    o && typeof (o as {text?: unknown}).text === 'string' ? [{index, text: (o as {text: string}).text, ...((o as {removed?: unknown}).removed === true ? {removed: true} : {})}] : [],
  )
  if (options.filter((o) => !o.removed).length < MIN_OPTIONS || options.length > MAX_OPTIONS) return undefined
  const x = record as {createdAt?: unknown; multiSelect?: unknown; resultVisibility?: unknown}
  return {
    uri,
    cid,
    question: typeof r.question === 'string' ? r.question : undefined,
    options,
    endsAt: r.endsAt,
    closedAt: typeof r.closedAt === 'string' ? r.closedAt : undefined,
    createdAt: typeof x.createdAt === 'string' ? x.createdAt : undefined,
    multiSelect: x.multiSelect === true,
    resultVisibility: readVisibility(x.resultVisibility),
  }
}

function readVisibility(v: unknown): ResultVisibility {
  return v === 'afterEnd' || v === 'creatorOnly' || v === 'always' ? v : 'afterVote'
}

/** Whether voting is over. */
export function pollEnded(p: Pick<PollView, 'endsAt' | 'closedAt'>, now = Date.now()): boolean {
  return !!p.closedAt || Date.parse(p.endsAt) <= now
}

/** Each choice's share of the voters on a multi-select poll (these can add up to more than 100). */
export function voterShares(counts: number[], voters: number): number[] {
  return counts.map((c) => (voters > 0 ? Math.round((c / voters) * 100) : 0))
}

/** Each option's share of the votes, rounded so they add up to 100 (largest remainders). */
export function percentages(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0)
  if (!total) return counts.map(() => 0)
  const raw = counts.map((c) => (c / total) * 100)
  const floor = raw.map(Math.floor)
  let left = 100 - floor.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({i, rem: r - Math.floor(r)})).sort((a, b) => b.rem - a.rem)
  for (const {i} of order) {
    if (left <= 0) break
    floor[i]!++
    left--
  }
  return floor
}

/** "2 days left", "3 hours left", "Ended", for the poll's footer. */
export function timeLeft(p: Pick<PollView, 'endsAt' | 'closedAt'>, now = Date.now()): string {
  if (pollEnded(p, now)) return p.closedAt ? 'Closed' : 'Final results'
  const ms = Date.parse(p.endsAt) - now
  const min = Math.ceil(ms / 60_000)
  if (min < 60) return `${min} ${min === 1 ? 'minute' : 'minutes'} left`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} left`
  const d = Math.floor(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'} left`
}

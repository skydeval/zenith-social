import {A} from '@solidjs/router'
import {createResource, createSignal, For, onCleanup, Show} from 'solid-js'

import {castVote, changePoll, getPolls, isPublicPollUri, pollChangeable, pollFromAuthor, voteWhere, withdrawVote} from '../horizon/polls'
import {PollEditor} from './PollEditor'
import {umbraeGrantedNow} from '../horizon/umbrae'
import {percentages, pollEnded, pollFromRecord, type PollView, timeLeft, voterShares} from '../lib/poll'
import {count} from '../lib/time'
import {useApp} from '../state/api-context'
import {isGuest} from '../state/guest'
import {showError} from '../state/interactions'

/*
 * A poll in a post. Choices are buttons until you vote; then (and for its
 * author, and once it's over) each choice shows its share. Your vote goes
 * into your only-me space, which only you and prism read, when your account
 * has spaces; without them it's a public record in your repo, and the poll
 * says so before you vote. prism counts both and shows only totals. While it
 * runs you can change your vote or take it back.
 */

/* Polls on screen are asked of prism together, once per moment. */
let batch: {uris: Set<string>; wait: Promise<Map<string, PollView>>} | undefined
function loadPoll(prism: Parameters<typeof getPolls>[0], uri: string, pds?: Parameters<typeof getPolls>[2]): Promise<PollView | undefined> {
  if (!batch) {
    const uris = new Set<string>()
    const wait = new Promise<Map<string, PollView>>((resolve) =>
      setTimeout(() => {
        batch = undefined
        getPolls(prism, [...uris].slice(0, 25), pds).then(resolve, (e: unknown) => {
          /* Development builds say why prism wasn't asked or didn't answer. */
          if (import.meta.env.DEV) console.warn('[polls] getPolls failed:', String(e), String((e as {cause?: unknown}).cause ?? ''))
          resolve(new Map())
        })
      }, 30),
    )
    batch = {uris, wait}
  }
  batch.uris.add(uri)
  return batch.wait.then((m) => m.get(uri))
}

/* prism stores a vote a few seconds after it's written: read again after this. */
const READ_AGAIN_MS = 4000
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

/** `inline`: the poll inside a kryphocron or Umbrae post (its address and `cid` are the post's), shown until prism answers. */
export function PollCard(props: {uri: string; cid?: string; inline?: unknown; postUri?: string}) {
  const {bridge} = useApp()
  const me = bridge.clients.did
  /* Where your vote goes: your space, in public (no spaces), or spaces waiting on Zenith Social's permission. */
  const [voteSpot] = createResource(
    () => (me && !isGuest() ? {me, granted: umbraeGrantedNow()} : undefined),
    ({me, granted}) => voteWhere(me, granted),
  )
  /* A public vote only ever on a public poll record: on a kryphocron or Umbrae poll it would make that post's address public (prism ignores those too). */
  const publicPoll = () => isPublicPollUri(props.uri)
  const voteIn = () => {
    const w = voteSpot.latest
    return w === 'space' || (w === 'public' && publicPoll()) ? w : undefined
  }
  const [tick, setTick] = createSignal(0)
  const [poll, {mutate}] = createResource(
    () => ({uri: props.uri, n: tick()}),
    async ({uri}) => {
      const counted = await loadPoll(bridge.clients.prismClient, uri, bridge.clients.pdsClient).catch(() => undefined)
      if (counted) return {...counted, counted: true}
      /* prism doesn't have it (yet, or can't count it here): shown from the poll itself, with voting off so no vote goes nowhere. */
      const shown = props.inline ? pollFromRecord(uri, props.cid ?? '', props.inline) : await pollFromAuthor(uri).catch(() => undefined)
      return shown && {...shown, counted: false}
    },
  )
  const [busy, setBusy] = createSignal(false)
  let again: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(again))
  const readAgain = () => {
    clearTimeout(again)
    again = setTimeout(() => setTick((n) => n + 1), READ_AGAIN_MS)
  }

  const p = () => (poll.state === 'ready' || poll.state === 'refreshing' ? poll.latest : undefined)
  const ended = () => !!p() && pollEnded(p()!)
  /* Your choices, less any the author removed (then you can vote again). */
  const removedIdx = () => new Set(p()?.options.filter((o) => o.removed).map((o) => o.index) ?? [])
  const rawVoted = () => p()?.viewer?.votedOptions ?? []
  const votedRemoved = () => rawVoted().some((i) => removedIdx().has(i))
  const votedList = () => rawVoted().filter((i) => !removedIdx().has(i))
  const hasVoted = () => votedList().length > 0
  const isMine = (i: number) => votedList().includes(i)
  const multi = () => !!p()?.multiSelect
  const visibility = () => p()?.resultVisibility ?? 'afterVote'
  const live = () => p()?.options.filter((o) => !o.removed) ?? []
  /* A multi-select poll: the choices ticked before pressing Vote. */
  const [picked, setPicked] = createSignal<number[]>([])
  const isAuthor = () => !!p()?.viewer?.isCreator || (!!me && props.uri.startsWith(`at://${me}/`))
  const where = () => ({pollUri: props.uri, postUri: props.inline ? props.postUri : undefined})
  const canEnd = () => isAuthor() && pollChangeable(where())
  const hasCounts = () => p()?.options.some((o) => typeof o.voteCount === 'number') ?? false
  /*
   * prism gives counts only to whoever may see them. Shown once you've voted
   * or it's over; before that, the choices come first, and anyone allowed to
   * see the results early (its author, or an "always" poll) can look.
   */
  const [peek, setPeek] = createSignal(false)
  const showResults = () => hasCounts() && (hasVoted() || ended() || peek() || !canVote())
  const counted = () => !!(p() as {counted?: boolean} | undefined)?.counted
  const canVote = () => counted() && !ended() && !isGuest() && !!me && !!voteIn()
  const total = () => p()?.totalVotes ?? live().reduce((a, o) => a + (o.voteCount ?? 0), 0)
  /* Single choice: shares of the votes (adding to 100). Multi-select: the share of voters who picked each. */
  const shares = () => (multi() ? voterShares(live().map((o) => o.voteCount ?? 0), total()) : percentages(live().map((o) => o.voteCount ?? 0)))
  const top = () => Math.max(0, ...(p()?.options.map((o) => o.voteCount ?? 0) ?? [0]))

  const vote = async (options: number[] | undefined) => {
    const cur = p()
    const w = voteIn()
    if (!cur || !me || !w || busy()) return
    setBusy(true)
    const before = cur.viewer
    /* Shown at once; prism's counts follow when it has stored the vote. */
    mutate({...cur, viewer: {isCreator: before?.isCreator ?? isAuthor(), ...(options ? {votedOptions: options} : {})}})
    try {
      if (!options) await withdrawVote(bridge.clients.pdsClient, me, cur.uri, w)
      else await castVote(bridge.clients.pdsClient, me, {uri: cur.uri, cid: cur.cid}, options, w)
      setPicked([])
      readAgain()
    } catch (e) {
      mutate({...cur, viewer: before})
      showError(`Couldn’t ${!options ? 'take back your vote' : 'vote'}: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }
  const [changing, setChanging] = createSignal(false)
  const [editing, setEditing] = createSignal(false)
  /* The author ends it early: final (prism won't reopen it), so it asks first. */
  const endNow = async () => {
    const cur = p()
    if (!cur || busy()) return
    if (!confirm('End this poll now? Voting stops for everyone, and it can’t be reopened.')) return
    setBusy(true)
    try {
      await changePoll(bridge.clients.pdsClient, where(), {close: true})
      mutate({...cur, closedAt: new Date().toISOString()})
      readAgain()
    } catch (e) {
      showError(`Couldn’t end the poll: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Show when={p()} fallback={<div class="poll poll-loading muted">{poll.loading ? 'Loading poll…' : 'This poll isn’t available.'}</div>}>
      {(v) => (
        <div class="poll" role="group" aria-label={v().question ? `Poll: ${v().question}` : 'Poll'} onClick={(e) => e.stopPropagation()}>
          <Show when={editing()}>
            <PollEditor
              poll={v()}
              onCancel={() => setEditing(false)}
              onSave={async (edit) => {
                await changePoll(bridge.clients.pdsClient, where(), {edit})
                mutate({...v(), question: edit.question?.trim() || undefined, options: edit.options.map((o, index) => ({...v().options[index], index, text: o.text.trim(), removed: o.removed || undefined})), endsAt: new Date(Date.parse(edit.endsAt)).toISOString(), editedAt: new Date().toISOString()})
                setEditing(false)
                readAgain()
              }}
            />
          </Show>
          <Show when={!editing() && v().question}>{(q) => <p class="poll-question">{q()}</p>}</Show>
          <Show when={!editing() && votedRemoved() && !ended()}>
            <p class="poll-note muted">{multi() ? 'A choice you voted for was removed. You can change your vote.' : 'The choice you voted for was removed. You can vote again.'}</p>
          </Show>
          {/* Voted, but the poll's results aren't yours to see yet (or ever). */}
          <Show when={!editing() && hasVoted() && !hasCounts() && counted()}>
            <p class="poll-note muted">{visibility() === 'creatorOnly' ? 'Only the poll’s author sees the results.' : 'Results show when the poll ends.'}</p>
          </Show>
          <Show when={!editing()}>
          <Show
            when={showResults() && !changing()}
            fallback={
              <div>
              <Show when={multi()}>
                <p class="poll-note muted">Choose as many as you like, then press Vote.</p>
              </Show>
              <ul class="poll-choices">
                <For each={live()}>
                  {(o) => (
                    <li>
                      <button
                        type="button"
                        class="poll-choice"
                        classList={{multi: multi()}}
                        aria-pressed={multi() ? picked().includes(o.index) : isMine(o.index)}
                        disabled={!canVote() || busy()}
                        onClick={() => {
                          if (multi()) return setPicked((all) => (all.includes(o.index) ? all.filter((x) => x !== o.index) : [...all, o.index]))
                          setChanging(false)
                          void vote([o.index])
                        }}
                      >
                        <Show when={multi()}>
                          <span class="poll-tick" aria-hidden="true">{picked().includes(o.index) ? '☑' : '☐'}</span>{' '}
                        </Show>
                        {o.text}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={multi() && canVote()}>
                <button
                  type="button"
                  class="btn primary poll-vote"
                  disabled={busy() || !picked().length}
                  onClick={() => {
                    setChanging(false)
                    void vote(picked())
                  }}
                >
                  Vote
                </button>
              </Show>
              </div>
            }
          >
            <ul class="poll-results">
              <For each={live()}>
                {(o, i) => (
                  <li class="poll-result" classList={{mine: isMine(o.index), top: ended() && (o.voteCount ?? 0) === top() && top() > 0}}>
                    <span class="poll-bar" style={{width: `${shares()[i()]}%`}} aria-hidden="true" />
                    <span class="poll-result-text">
                      {o.text}
                      <Show when={isMine(o.index)}>
                        <span class="poll-mine"> ✓<span class="sr"> (your vote)</span></span>
                      </Show>
                    </span>
                    <span class="poll-pct">
                      {shares()[i()]}%<span class="sr">, {count(o.voteCount ?? 0)} {plural(o.voteCount ?? 0, 'vote', 'votes')}</span>
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          </Show>
          <p class="poll-foot muted">
            <Show when={hasCounts()}>
              {count(total())} {multi() ? plural(total(), 'person voted', 'people voted') : plural(total(), 'vote', 'votes')}
              {' · '}
            </Show>
            {timeLeft(v())}
            <Show when={!ended() && hasVoted() && canVote()}>
              {' · '}
              <button
                type="button"
                class="linklike"
                disabled={busy()}
                onClick={() => {
                  setPicked(votedList())
                  setChanging((c) => !c)
                }}
              >
                {changing() ? 'Keep my vote' : 'Change vote'}
              </button>
              {' · '}
              <button type="button" class="linklike" disabled={busy()} onClick={() => void vote(undefined)}>
                Take back vote
              </button>
            </Show>
            <Show when={!ended() && !hasVoted() && canVote() && hasCounts()}>
              {' · '}
              <button type="button" class="linklike" aria-expanded={peek()} onClick={() => setPeek((x) => !x)}>
                {peek() ? 'Back to voting' : 'See results'}
              </button>
            </Show>
            <Show when={v().editedAt}>
              {' · '}Edited
            </Show>
            <Show when={!ended() && canEnd()}>
              {' · '}
              <button type="button" class="linklike" disabled={busy()} aria-expanded={editing()} onClick={() => setEditing((e) => !e)}>
                Edit poll
              </button>
              {' · '}
              <button type="button" class="linklike" disabled={busy()} onClick={() => void endNow()}>
                End poll now
              </button>
            </Show>
          </p>
          <Show when={!ended() && !counted()}>
            <p class="poll-note muted">Votes on this poll can’t be counted right now, so voting is off.</p>
          </Show>
          <Show when={counted() && !ended() && !isGuest() && voteSpot.latest === 'grant'}>
            <p class="poll-note muted">
              Your vote is kept private in your account’s spaces. <A href="/settings/zenith">Turn on Umbrae</A> to give Zenith Social permission, then vote.
            </p>
          </Show>
          <Show when={counted() && !ended() && !isGuest() && voteSpot.latest === 'public' && !publicPoll()}>
            <p class="poll-note muted">You can vote on this poll once your account has spaces.</p>
          </Show>
          <Show when={counted() && !ended() && !isGuest() && voteSpot.latest === 'public' && publicPoll()}>
            <p class="poll-note muted">Your account doesn’t have spaces yet, so your vote will be public: anyone can see what you chose. Once it has spaces, Zenith Social moves your votes there.</p>
          </Show>
        </div>
      )}
    </Show>
  )
}

import {createRoot, createSignal} from 'solid-js'

import {isEngaging, type FrontMember, type PluralFront} from '#/horizon/identity/parse'
import {type IdentityAnswer, identityQueryOptions} from '#/horizon/identity/queries'
import {IdentityWriteConflictError, saveFront} from '#/horizon/identity/writes'
import {endPostingRecord, getPostingState, startPostingRecord, subscribePosting, updatePosting} from '#/horizon/posting-as/compose-store'
import {postingFronters} from '#/horizon/posting-as/fronters'
import {isPrivatePostUri} from '#/horizon/private/uri'
import {isHidden} from '../lib/paths'

/*
 * Posting as members of your plural system, through the core posting-as
 * record (the store post() reads; the core session code
 * also covers system accounts, which aren't in this client yet): while a composer is open, the members fronting now are chosen
 * (and can be changed from the composer's picture), post() writes
 * them onto each post as its fronters, and after a public post the front
 * becomes those members. Every open editor
 * shares the one session; it ends when the last
 * one closes.
 */
type PostingState = ReturnType<typeof getPostingState>

export const postingState = createRoot(() => {
  const [state, setState] = createSignal<PostingState>(getPostingState(), {equals: false})
  subscribePosting(() => setState(getPostingState()))
  return state
})

const MAX_FRONTERS = 20
type Listed = {rkey: string; cid?: string; value: import('#/horizon/identity/parse').PluralMember}

/* The account's system, front and members, read fresh; the members fronting now start chosen (unless changed meanwhile). */
async function loadPlural(did: string, queryClient: unknown, generation: number) {
  const qc = queryClient as {fetchQuery: (o: unknown) => Promise<unknown>}
  const fresh = (kind: string) => qc.fetchQuery({...identityQueryOptions(kind, {did}), staleTime: 0})
  try {
    const system = (await fresh('system')) as IdentityAnswer<unknown>
    if (getPostingState().generation !== generation) return
    if (system.kind !== 'record') {
      updatePosting({data: {did, isSystem: false, members: []}})
      return
    }
    const [front, list] = (await Promise.all([fresh('front'), fresh('members')])) as [IdentityAnswer<PluralFront>, {members: Listed[]; partial: boolean}]
    const s = getPostingState()
    if (s.generation !== generation) return
    const listed = new Set(list.members.map((m) => m.rkey))
    const engaging = front.kind === 'record' ? [...new Set(front.value.members.filter(isEngaging).map((m) => m.id))].filter((id) => listed.has(id)).sort().slice(0, MAX_FRONTERS) : []
    updatePosting({data: {did, isSystem: true, members: list.members}, ...(s.touched ? {} : {members: engaging})})
  } catch {
    /* Not known: posts go as the account, with no members named. */
  }
}

let open = 0
/** Hold the session open for one editor; call the result when it closes. */
export function holdPostingSession(did: string, handle: string | undefined, queryClient: unknown): () => void {
  if (open++ === 0) {
    startPostingRecord(did, handle)
    void loadPlural(did, queryClient, getPostingState().generation)
  }
  let done = false
  return () => {
    if (done) return
    done = true
    if (--open === 0) endPostingRecord()
  }
}

/** Check or uncheck a member; false when it can't be (not loaded yet, or the limit). */
export function toggleMember(rkey: string): boolean {
  const s = getPostingState()
  if (!s.active || !s.data?.members.some((m) => m.rkey === rkey)) return false
  if (s.members.includes(rkey)) {
    updatePosting({members: s.members.filter((id) => id !== rkey), touched: true})
    return true
  }
  if (s.members.length >= MAX_FRONTERS) return false
  updatePosting({members: [...s.members, rkey].sort(), touched: true})
  return true
}

/** The members a post as `did` will name, read right before it's sent. */
export const fronterChoice = (queryClient: unknown, did: string) => postingFronters(queryClient as never, did)

/** The front with `chosen` engaging, or undefined when it already is. */
export function nextFrontMembers(previous: PluralFront | undefined, chosen: readonly string[]): FrontMember[] | undefined {
  const wanted = new Set(chosen)
  const before = previous?.members ?? []
  const engagingBefore = new Set(before.filter(isEngaging).map((m) => m.id))
  if (engagingBefore.size === wanted.size && [...wanted].every((id) => engagingBefore.has(id))) return undefined
  const next: FrontMember[] = []
  const seen = new Set<string>()
  for (const m of before) {
    if (seen.has(m.id)) continue
    seen.add(m.id)
    if (wanted.has(m.id)) next.push({id: m.id, status: 'engaging'})
    else if (!isEngaging(m)) next.push(m)
  }
  for (const id of chosen) if (!seen.has(id)) next.push({id, status: 'engaging'})
  return next
}

type Writer = {did: string; pdsClient: unknown; queryClient: unknown}

async function readFront(w: Writer) {
  const qc = w.queryClient as {fetchQuery: (o: unknown) => Promise<unknown>}
  return (await qc.fetchQuery({...identityQueryOptions('front', {did: w.did}), staleTime: 0})) as IdentityAnswer<PluralFront>
}

async function writeFront(w: Writer, previous: IdentityAnswer<PluralFront>, chosen: readonly string[]) {
  const old = previous.kind === 'record' ? previous.value : undefined
  const members = nextFrontMembers(old, chosen)
  if (!members) return
  await saveFront(w as never, previous, {members, state: old?.state ?? '', comment: old?.comment ?? ''})
}

/** After a public post as `chosen`: the front follows (read again and retried once if it changed meanwhile). */
export async function frontAfterPost(w: Writer, postUri: string | undefined, chosen: readonly string[], cleared = false) {
  /* Nobody chosen leaves the front alone, unless they were deselected: then nobody's fronting any more. */
  if (!postUri || isPrivatePostUri(postUri) || isHidden(postUri) || (!chosen.length && !cleared)) return
  try {
    await writeFront(w, await readFront(w), chosen)
  } catch (e) {
    if (!(e instanceof IdentityWriteConflictError)) throw e
    await writeFront(w, await readFront(w), chosen)
  }
}

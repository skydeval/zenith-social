import {useParams, useSearchParams} from '@solidjs/router'
import {createUniqueId, onMount, Show} from 'solid-js'

import {PeopleList} from '../components/PeopleList'
import {revealFollowers, revealFollows} from '../horizon/reveal-reads'
import {ignoringBlocks, listsPastBlocks} from '../state/reveal-mode'
import {canReadAcross, likedByAcross, repostedByAcross} from '../horizon/engagement-across'
import {followers, follows, knownFollowers, likedBy, repostedBy} from '../horizon/extras'
import {postUri} from '../lib/paths'
import {useApp} from '../state/api-context'
import {generatorUri} from '../state/saved-feeds'
import {setScreenTitle} from '../state/titles'

type Kind = 'followers' | 'follows' | 'known-followers' | 'liked-by' | 'reposted-by' | 'feed-liked-by'
const TITLE: Record<Kind, string> = {
  followers: 'Followers',
  follows: 'Following',
  'known-followers': 'Followers you know',
  'liked-by': 'Liked by',
  'feed-liked-by': 'Liked by',
  'reposted-by': 'Reposted by',
}

/** Followers and following of a profile, or who liked or reposted a post. */
/** `uri`: the post, when shown in a column rather than at an address; `inColumn`: the column has its own title. */
export function People(props: {kind: Kind; kryphocron?: boolean; uri?: string; inColumn?: boolean}) {
  const params = useParams<{actor?: string; did?: string; rkey?: string}>()
  const {bridge} = useApp()
  const actor = () => decodeURIComponent(params.actor ?? params.did ?? '')
  onMount(() => {
    setScreenTitle(TITLE[props.kind])
  })
  /* Opened from a revealed profile: the whole list, past the block (nobody left out for a block with you). */
  const [search] = useSearchParams()
  const acrossBlock = <T,>(normal: () => Promise<T>, past: () => Promise<T>): Promise<T> =>
    ignoringBlocks() && search.revealed !== undefined ? past() : normal()
  /* Who liked or reposted a public post (or liked a feed), with a Reveal on: nobody left out for a block. */
  const engaged = () => props.kind === 'liked-by' || props.kind === 'reposted-by' || props.kind === 'feed-liked-by'
  const past = () => engaged() && listsPastBlocks()
  const likes = (uri: string, cursor?: string) => (past() && canReadAcross(uri) ? likedByAcross : likedBy)(bridge, uri, cursor)
  const reposts = (uri: string, cursor?: string) => (past() && canReadAcross(uri) ? repostedByAcross : repostedBy)(bridge, uri, cursor)
  const load = (cursor?: string) => {
    switch (props.kind) {
      case 'followers':
        return acrossBlock(() => followers(bridge, actor(), cursor), () => revealFollowers(bridge.clients.pdsClient, actor(), cursor).then((r) => ({items: r.followers as never[], cursor: r.cursor})))
      case 'follows':
        return acrossBlock(() => follows(bridge, actor(), cursor), () => revealFollows(bridge.clients.pdsClient, actor(), cursor).then((r) => ({items: r.follows as never[], cursor: r.cursor})))
      case 'known-followers':
        return knownFollowers(bridge, actor(), cursor)
      case 'liked-by':
        return likes(props.uri ?? postUri(actor(), decodeURIComponent(params.rkey!), props.kryphocron), cursor)
      case 'feed-liked-by':
        return likes(generatorUri(actor(), decodeURIComponent(params.rkey!)), cursor)
      case 'reposted-by':
        return reposts(props.uri ?? postUri(actor(), decodeURIComponent(params.rkey!), props.kryphocron), cursor)
    }
  }
  /* Under the column's own title heading. */
  const titleId = createUniqueId()
  return (
    <section aria-labelledby={props.inColumn ? undefined : titleId} aria-label={props.inColumn ? TITLE[props.kind] : undefined}>
      <Show when={!props.inColumn}>
        <div class="screen-head">
          <h3 id={titleId}>{TITLE[props.kind]}</h3>
        </div>
      </Show>
      <Show when={`${props.kind}:${props.uri ?? actor()}:${params.rkey ?? ''}:${past() ? 'past' : ''}`} keyed>
        {/* Who liked or reposted a post: Mute and Block right there, beside Follow. */}
        <PeopleList label={TITLE[props.kind]} load={load} pastBlocks={past()} moderate={props.kind === 'liked-by' || props.kind === 'reposted-by'} followsYou={engaged()} />
      </Show>
    </section>
  )
}

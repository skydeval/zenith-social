import {useParams} from '@solidjs/router'
import {createMemo, createUniqueId, onMount, Show} from 'solid-js'

import {FeedList} from '../components/FeedList'
import {canReadAcross, quotesAcross} from '../horizon/engagement-across'
import {quotes} from '../horizon/extras'
import {postUri} from '../lib/paths'
import {useApp} from '../state/api-context'
import {listsPastBlocks} from '../state/reveal-mode'
import {createFeed} from '../state/feed'
import {setScreenTitle} from '../state/titles'

/** A post's quotes (getQuotes). */
/** `uri`: the post, when shown in a column rather than at an address; `inColumn`: the column has its own title. */
export function Quotes(props: {kryphocron?: boolean; uri?: string; inColumn?: boolean}) {
  const params = useParams<{actor: string; rkey: string}>()
  const {bridge} = useApp()
  const uri = () => props.uri ?? postUri(decodeURIComponent(params.actor), decodeURIComponent(params.rkey), props.kryphocron)
  onMount(() => {
    setScreenTitle('Quotes')
  })
  const feed = createMemo(() => {
    const u = uri()
    /* With a Reveal on, nobody is left out for a block; read again when it's switched. */
    const read = listsPastBlocks() && canReadAcross(u) ? quotesAcross : quotes
    return createFeed((cursor) => read(bridge, u, cursor))
  })
  /* Under the column's own title heading. */
  const titleId = createUniqueId()
  return (
    <section aria-labelledby={props.inColumn ? undefined : titleId} aria-label={props.inColumn ? 'Quotes' : undefined}>
      <Show when={!props.inColumn}>
        <div class="screen-head">
          <h3 id={titleId}>Quotes</h3>
        </div>
      </Show>
      <Show when={feed()} keyed>
        {(f) => <FeedList feed={f} label="Quotes of this post" empty="No quotes yet. Maybe be the first!" />}
      </Show>
    </section>
  )
}

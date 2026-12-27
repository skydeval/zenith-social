import {useParams, useSearchParams} from '@solidjs/router'
import {createEffect, createMemo, createUniqueId, For, onCleanup, Show} from 'solid-js'

import {FeedList} from '../components/FeedList'
import {Menu} from '../components/Menu'
import {tagDisplay, tagMenuItems} from '../components/tag-menu'
import {searchPosts} from '../horizon/extras'
import {useApp} from '../state/api-context'
import {createFeed} from '../state/feed'
import {setScreenTitle, useShownTag} from '../state/titles'

/*
 * A hashtag: its Top and Latest posts, or one
 * author's (`?author=`). Tags in posts link here.
 */
type Sort = 'top' | 'latest'

export function Hashtag() {
  const params = useParams<{tag: string}>()
  const [search, setSearch] = useSearchParams<{author?: string; sort?: Sort}>()
  const {bridge} = useApp()
  const tag = () => decodeURIComponent(params.tag).replace(/^#/, '')
  const sort = (): Sort => (search.sort === 'latest' ? 'latest' : 'top')
  const query = () => `#${tag()}${search.author ? ` from:${search.author}` : ''}`
  createEffect(() => {
    setScreenTitle(tagDisplay(tag()))
  })
  /* The column's menu offers to pin what's shown as a feed. */
  const report = useShownTag()
  createEffect(() => report?.({tag: tag(), sort: sort(), ...(search.author ? {author: search.author} : {})}))
  onCleanup(() => report?.(undefined))
  const feed = createMemo(() => {
    const q = query()
    const s = sort()
    return createFeed((cursor) => searchPosts(bridge, q, s, cursor))
  })
  const tabs: Array<{key: Sort; label: string}> = [
    {key: 'top', label: 'Top'},
    {key: 'latest', label: 'Latest'},
  ]
  /* The column above has the title as its heading; this one sits under it. */
  const titleId = createUniqueId()
  return (
    <section aria-labelledby={titleId}>
      <div class="screen-head">
        <h3 id={titleId}>
          {tagDisplay(tag())}
          <Show when={search.author}>
            <span class="muted"> from @{search.author}</span>
          </Show>
        </h3>
        <Menu label={`${tagDisplay(tag())} options`} floating items={tagMenuItems(tag(), {onPage: true, sort: sort(), author: search.author})} />
      </div>
      <div class="feed-tabs" role="group" aria-label="Sort">
        <For each={tabs}>
          {(t) => (
            <button type="button" class="feed-tab" classList={{active: sort() === t.key}} aria-pressed={sort() === t.key} onClick={() => setSearch({sort: t.key})}>
              {t.label}
            </button>
          )}
        </For>
      </div>
      <div>
        <Show when={feed()} keyed>
          {(f) => <FeedList feed={f} announce label={`Posts tagged #${tag()}`} empty="No posts with this tag yet." />}
        </Show>
      </div>
    </section>
  )
}

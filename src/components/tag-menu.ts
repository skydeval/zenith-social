import {addMutedWord, removeMutedWord} from '@bsky/sdk'

import {accountPrefs, changeAccountPrefs} from '../state/account-prefs'
import {openRoute} from '../state/deck'
import {showError, showMessage} from '../state/interactions'
import {openComposer} from '../state/reply'
import type {MenuItem} from './Menu'

/*
 * A hashtag's menu, as in the Bluesky app: see its posts (or just this
 * author's), post with it, copy it, mute or unmute it. A click on a tag
 * still opens its page; this menu is the tag's right-click menu and the
 * hashtag page's ⋯ menu.
 */

type Word = {value: string; targets: string[]; actorTarget?: string; id?: string}

/** `#tag` for a hashtag, `$TAG` for a cashtag (its tag already starts with `$`). */
export function tagDisplay(tag: string): string {
  return tag.startsWith('$') ? tag : `#${tag}`
}

/** The muted words that are exactly this tag, muted as a tag. */
export function mutesOfTag(words: readonly Word[] | undefined, tag: string): Word[] {
  return (words ?? []).filter((w) => w.value === tag && w.targets.includes('tag'))
}

const tagPath = (tag: string, author?: string) => `/hashtag/${encodeURIComponent(tag)}${author ? `?author=${encodeURIComponent(author)}` : ''}`

/**
 * `authorHandle`: the post's author, for "posts by user" (left out for an
 * unconfirmed handle). `from`: the column it was opened from, so its posts
 * open in a column beside it. `onPage`: the hashtag page's own menu.
 */
export function tagMenuItems(tag: string, opts: {authorHandle?: string; from?: string; onPage?: boolean} = {}): MenuItem[] {
  const shown = tagDisplay(tag)
  const words = () => (accountPrefs()?.moderationPrefs.mutedWords ?? []) as unknown as Word[]
  const muted = mutesOfTag(words(), tag).length > 0
  const byUser = opts.authorHandle && !opts.authorHandle.endsWith('.invalid') ? opts.authorHandle : undefined
  return [
    /* On the tag's own page, its posts are already there. */
    {label: `See ${shown} posts`, hidden: opts.onPage, onSelect: () => openRoute(tagPath(tag), opts.from)},
    {label: `See ${shown} posts by user`, hidden: opts.onPage || !byUser, onSelect: () => openRoute(tagPath(tag, byUser), opts.from)},
    ...(opts.onPage ? [] : ['divider' as const]),
    {label: `Post with ${shown}`, needsAccount: true, onSelect: () => void openComposer({text: `${shown} `})},
    {
      label: `Copy ${shown}`,
      onSelect: () =>
        void navigator.clipboard?.writeText(shown).then(
          () => showMessage('Copied to clipboard'),
          () => showError('Couldn’t copy'),
        ),
    },
    'divider',
    {
      label: muted ? `Unmute ${shown}` : `Mute ${shown}`,
      needsAccount: true,
      onSelect: () => {
        if (muted) {
          const gone = mutesOfTag(words(), tag)
          void changeAccountPrefs(
            (p) => ({...p, moderationPrefs: {...p.moderationPrefs, mutedWords: p.moderationPrefs.mutedWords.filter((m) => !(m.value === tag && m.targets.includes('tag')))}}),
            async (pds) => {
              for (const w of gone) await pds.call(removeMutedWord, w as never)
            },
          ).then(
            () => showMessage(`${shown} unmuted`),
            () => showError(`Couldn’t unmute ${shown}`),
          )
        } else {
          const word = {value: tag, targets: ['tag'], actorTarget: 'all'}
          void changeAccountPrefs(
            (p) => ({...p, moderationPrefs: {...p.moderationPrefs, mutedWords: [...p.moderationPrefs.mutedWords, word as never]}}),
            (pds) => pds.call(addMutedWord, word as never),
          ).then(
            () => showMessage(`${shown} muted`),
            () => showError(`Couldn’t mute ${shown}`),
          )
        }
      },
    },
  ]
}

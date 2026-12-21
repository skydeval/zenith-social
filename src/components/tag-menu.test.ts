import {describe, expect, it} from 'vitest'

import {mutesOfTag, tagDisplay, tagMenuItems} from './tag-menu'

const labels = (items: ReturnType<typeof tagMenuItems>) =>
  items.flatMap((i) => (typeof i === 'object' && 'label' in i && !i.hidden ? [i.label] : i === 'divider' ? ['—'] : []))

describe('the hashtag menu', () => {
  it('shows a hashtag with # and a cashtag as it is', () => {
    expect(tagDisplay('art')).toBe('#art')
    expect(tagDisplay('$ABC')).toBe('$ABC')
  })

  it('offers seeing, posting with, copying and muting the tag', () => {
    expect(labels(tagMenuItems('art', {authorHandle: 'someone.example.com'}))).toEqual([
      'See #art posts',
      'See #art posts by user',
      '—',
      'Post with #art',
      'Copy #art',
      '—',
      'Mute #art',
    ])
  })

  it('leaves out "by user" for an unconfirmed handle, and the See items on the tag’s own page', () => {
    expect(labels(tagMenuItems('art', {authorHandle: 'handle.invalid'}))).not.toContain('See #art posts by user')
    expect(labels(tagMenuItems('art', {onPage: true}))).toEqual(['Post with #art', 'Copy #art', '—', 'Mute #art'])
  })

  it('finds only the mutes that are exactly this tag, as a tag', () => {
    const words = [
      {value: 'art', targets: ['tag']},
      {value: 'art', targets: ['content']},
      {value: 'arts', targets: ['tag', 'content']},
      {value: 'art', targets: ['tag', 'content']},
    ]
    expect(mutesOfTag(words, 'art')).toEqual([words[0], words[3]])
  })
})

import {describe, expect, it} from 'vitest'

import {pollRow, pollRows, pollRowText} from './poll-notifications'

const AT = '2026-12-15T03:30:00.000Z'
const POLL = 'at://did:plc:me/app.nearhorizon.poll/3k1'
const POST = 'at://did:plc:me/app.bsky.feed.post/3k2'

describe('poll notifications', () => {
  it('a vote on a public poll: yours, with the post to open, naming no one', () => {
    const row = pollRow({uri: POST, reason: 'poll-vote', reasonSubject: POST, poll: POLL, question: ' Colour? ', voterCount: 3, isRead: false, indexedAt: AT})!
    expect(row).toEqual({
      id: `poll-vote ${POLL} ${AT}`,
      type: 'pollVote',
      isRead: false,
      indexedAt: AT,
      poll: {uri: POLL, postUri: POST, question: 'Colour?', isCreator: true, count: 3},
    })
    expect(pollRowText(row.type, row.poll.isCreator)).toBe('Your poll has new votes')
  })

  it('without a known post, the poll is the subject and nothing opens', () => {
    const row = pollRow({uri: POLL, reason: 'poll-ended', reasonSubject: POLL, poll: POLL, isCreator: false, isRead: true, indexedAt: AT})!
    expect(row.poll.postUri).toBeUndefined()
    expect(pollRowText(row.type, row.poll.isCreator)).toBe('A poll you voted on has ended')
  })

  it('a kryphocron poll opens its post', () => {
    const post = 'at://did:plc:me/tools.kryphocron.feed.postPrivate/3k3'
    const row = pollRow({uri: post, cid: 'c', author: {did: 'did:plc:me'}, reason: 'poll-ending', reasonSubject: post, poll: post, isCreator: true, indexedAt: AT})!
    expect(row.poll.postUri).toBe(post)
    expect(pollRowText(row.type, true)).toBe('Your poll ends within the hour')
  })

  it('an Umbrae poll opens its post', () => {
    const post = 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1'
    expect(pollRow({uri: post, reason: 'poll-vote', reasonSubject: post, poll: post, indexedAt: AT})!.poll.postUri).toBe(post)
  })

  it('the same poll ending and ended are two rows', () => {
    const rows = pollRows([
      {uri: POST, reason: 'poll-ending', reasonSubject: POST, poll: POLL, indexedAt: AT},
      {uri: POST, reason: 'poll-ended', reasonSubject: POST, poll: POLL, indexedAt: AT},
      {uri: POST, reason: 'like', indexedAt: AT},
    ])
    expect(rows.map((r) => r.type)).toEqual(['pollEnding', 'pollEnded'])
    expect(new Set(rows.map((r) => r.id)).size).toBe(2)
  })
})

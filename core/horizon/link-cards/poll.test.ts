import {describe, expect, it} from 'vitest'

import {buildCardPoll, cardPollUri, pollLines} from './poll'

const NOW = Date.parse('2026-12-15T01:00:00Z')
const ENDS = '2026-12-16T01:00:00Z'

describe('a poll on a link card', () => {
  it('finds a public poll from the post’s key, never an inline one', () => {
    expect(cardPollUri({'app.nearhorizon.poll': {uri: 'at://did:plc:a/app.nearhorizon.poll/3k1', cid: 'c'}})).toBe('at://did:plc:a/app.nearhorizon.poll/3k1')
    expect(cardPollUri({'app.nearhorizon.poll': {options: [{text: 'a'}, {text: 'b'}]}})).toBeUndefined()
    expect(cardPollUri({text: 'no poll'})).toBeUndefined()
  })

  it('shows the results with bars when prism gives counts', () => {
    const poll = buildCardPoll(
      {question: 'Colour?', options: [{text: 'red', voteCount: 3}, {text: 'blue', voteCount: 1}, {text: 'gone', voteCount: 9, removed: true}], endsAt: ENDS, resultVisibility: 'always', totalVotes: 4},
      NOW,
    )!
    expect(pollLines(poll, NOW)).toEqual(['📊 Colour?', '▰▰▰▰▰▰▰▰▱▱ 75% red', '▰▰▰▱▱▱▱▱▱▱ 25% blue', '4 votes · 24 hours left'])
  })

  it('a multi-select poll shows the share of voters who picked each', () => {
    const poll = buildCardPoll({options: [{text: 'a', voteCount: 2}, {text: 'b', voteCount: 1}], endsAt: ENDS, multiSelect: true, totalVotes: 2}, NOW)!
    expect(poll.options.map((o) => o.percent)).toEqual([100, 50])
  })

  it('before the first vote, the choices and "No votes yet"', () => {
    const poll = buildCardPoll({options: [{text: 'red', voteCount: 0}, {text: 'blue', voteCount: 0}], endsAt: ENDS, resultVisibility: 'always', totalVotes: 0}, NOW)!
    expect(pollLines(poll, NOW)).toEqual(['📊 Poll', '◦ red', '◦ blue', 'No votes yet · 24 hours left'])
  })

  it('with the results hidden, the choices and when they show', () => {
    const poll = buildCardPoll({options: [{text: 'red'}, {text: 'blue'}], endsAt: ENDS, resultVisibility: 'afterVote'}, NOW)!
    expect(pollLines(poll, NOW).at(-1)).toBe('24 hours left · Results show to voters, and to everyone once it ends.')
  })

  it('an ended poll says so', () => {
    const poll = buildCardPoll({options: [{text: 'red', voteCount: 1}, {text: 'blue', voteCount: 0}], endsAt: '2026-12-14T00:00:00Z', totalVotes: 1}, NOW)!
    expect(pollLines(poll, NOW).at(-1)).toBe('1 vote · Ended')
  })
})

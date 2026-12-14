import {describe, expect, it} from 'vitest'

import {voterShares, applyPollEdit, inlinePoll, pollEditProblem, percentages, pollDraftProblem, pollEnded, pollFromRecord, pollRecord, readPollView, timeLeft, voteRecord, voteRkey} from './poll'

const DAY = 24 * 60 * 60_000

describe('poll drafts', () => {
  it('needs 2 to 6 different, filled-in choices and a 5 minute to 7 day run', () => {
    expect(pollDraftProblem({options: ['Yes', 'No'], durationMs: DAY})).toBeUndefined()
    expect(pollDraftProblem({options: ['Yes'], durationMs: DAY})).toMatch(/at least 2/)
    expect(pollDraftProblem({options: ['a', 'b', 'c', 'd', 'e', 'f'], durationMs: DAY})).toBeUndefined()
    expect(pollDraftProblem({options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], durationMs: DAY})).toMatch(/up to 6/)
    expect(pollDraftProblem({options: ['Yes', ' '], durationMs: DAY})).toMatch(/Fill in/)
    expect(pollDraftProblem({options: ['Yes', 'yes'], durationMs: DAY})).toMatch(/different/)
    expect(pollDraftProblem({options: ['Yes', 'x'.repeat(101)], durationMs: DAY})).toMatch(/100 characters/)
    expect(pollDraftProblem({options: ['Yes', 'No'], durationMs: 60_000})).toMatch(/5 minutes to 7 days/)
    expect(pollDraftProblem({options: ['Yes', 'No'], durationMs: 8 * DAY})).toMatch(/5 minutes to 7 days/)
    expect(pollDraftProblem({options: ['Yes', 'at:space/did:plc:a/tools.umbrae.space/g/did:plc:a/tools.umbrae.post/1'], durationMs: DAY})).toMatch(/at:\/\/ address/)
    expect(pollDraftProblem({question: 'at://did:plc:a/app.bsky.feed.post/1', options: ['Yes', 'No'], durationMs: DAY})).toMatch(/at:\/\/ address/)
    expect(pollDraftProblem({options: ['See at://did:plc:a/x/1 for more', 'No'], durationMs: DAY})).toBeUndefined()
  })

  it('builds the record with trimmed choices and its end time', () => {
    const now = new Date('2026-12-13T12:00:00.000Z')
    expect(pollRecord({question: ' Tea? ', options: [' Yes', 'No '], durationMs: DAY}, now)).toEqual({
      $type: 'app.nearhorizon.poll',
      question: 'Tea?',
      options: [{text: 'Yes'}, {text: 'No'}],
      endsAt: '2026-12-14T12:00:00.000Z',
      createdAt: '2026-12-13T12:00:00.000Z',
    })
  })
})

describe('a poll inside a kryphocron or Umbrae post', () => {
  it('is the record without its $type', () => {
    const now = new Date('2026-12-13T12:00:00.000Z')
    expect(inlinePoll({options: ['A', 'B'], durationMs: DAY}, now)).toEqual({options: [{text: 'A'}, {text: 'B'}], endsAt: '2026-12-14T12:00:00.000Z', createdAt: '2026-12-13T12:00:00.000Z'})
  })
})

describe('votes', () => {
  it('have one key per poll: 32 lowercase base32 characters, the same each time', async () => {
    const a = await voteRkey('at://did:plc:a/app.nearhorizon.poll/3k1')
    expect(a).toMatch(/^[a-z2-7]{32}$/)
    expect(await voteRkey('at://did:plc:a/app.nearhorizon.poll/3k1')).toBe(a)
    expect(await voteRkey('at://did:plc:a/app.nearhorizon.poll/3k2')).not.toBe(a)
  })

  it('point at the poll and the choices, sorted and each once', () => {
    expect(voteRecord({uri: 'at://p', cid: 'c'}, [3, 1, 3], new Date('2026-12-13T00:00:00Z'))).toEqual({
      $type: 'app.nearhorizon.poll.vote',
      subject: {uri: 'at://p', cid: 'c'},
      options: [1, 3],
      createdAt: '2026-12-13T00:00:00.000Z',
    })
  })
})

describe('showing a poll', () => {
  it('reads prism’s view and the record itself, and refuses what it can’t show', () => {
    expect(readPollView({uri: 'at://p', cid: 'c', endsAt: '2026-12-14T00:00:00Z', options: [{index: 0, text: 'A', voteCount: 1}, {index: 1, text: 'B', voteCount: 0}]})?.options).toHaveLength(2)
    expect(readPollView({uri: 'at://p', cid: 'c', endsAt: 'x', options: [{index: 0, text: 'A'}]})).toBeUndefined()
    expect(pollFromRecord('at://p', 'c', {options: [{text: 'A'}, {text: 'B'}], endsAt: '2026-12-14T00:00:00Z'})?.options).toEqual([
      {index: 0, text: 'A'},
      {index: 1, text: 'B'},
    ])
    expect(pollFromRecord('at://p', 'c', {options: [{text: 'A'}], endsAt: '2026-12-14T00:00:00Z'})).toBeUndefined()
  })

  it('knows when it’s over and how long is left', () => {
    const now = Date.parse('2026-12-13T12:00:00Z')
    expect(pollEnded({endsAt: '2026-12-13T11:00:00Z'}, now)).toBe(true)
    expect(pollEnded({endsAt: '2026-12-14T11:00:00Z', closedAt: '2026-12-13T11:30:00Z'}, now)).toBe(true)
    expect(timeLeft({endsAt: '2026-12-13T12:30:00Z'}, now)).toBe('30 minutes left')
    expect(timeLeft({endsAt: '2026-12-13T15:00:00Z'}, now)).toBe('3 hours left')
    expect(timeLeft({endsAt: '2026-12-15T13:00:00Z'}, now)).toBe('2 days left')
    expect(timeLeft({endsAt: '2026-12-13T11:00:00Z'}, now)).toBe('Final results')
  })

  it('keeps multi-select and who sees results on the record, leaving out the default', () => {
    const now = new Date('2026-12-13T12:00:00.000Z')
    expect(pollRecord({options: ['A', 'B'], durationMs: DAY, multiSelect: true, resultVisibility: 'afterEnd'}, now)).toMatchObject({multiSelect: true, resultVisibility: 'afterEnd'})
    const plain = pollRecord({options: ['A', 'B'], durationMs: DAY, resultVisibility: 'afterVote'}, now)
    expect('resultVisibility' in plain || 'multiSelect' in plain).toBe(false)
  })

  it('gives each choice’s share of the voters on a multi-select poll', () => {
    expect(voterShares([3, 2, 1], 4)).toEqual([75, 50, 25])
  })

  it('rounds shares so they add up to 100', () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33])
    expect(percentages([2, 1])).toEqual([67, 33])
    expect(percentages([0, 0])).toEqual([0, 0])
  })
})

describe('editing a running poll', () => {
  const created = '2026-12-13T12:00:00.000Z'
  const now = Date.parse('2026-12-14T12:00:00.000Z')
  const ok = {options: [{text: 'Tea'}, {text: 'Coffee', removed: true}, {text: 'Water'}], endsAt: '2026-12-16T12:00:00.000Z'}
  it('allows rewording, removing in place and adding, within 7 days of posting', () => {
    expect(pollEditProblem(ok, created, now)).toBeUndefined()
    expect(pollEditProblem({...ok, endsAt: '2026-12-21T12:00:01.000Z'}, created, now)).toMatch(/7 days/)
    expect(pollEditProblem({...ok, endsAt: '2026-12-14T12:02:00.000Z'}, created, now)).toMatch(/5 minutes/)
    expect(pollEditProblem({...ok, options: [{text: 'Tea'}, {text: 'Coffee', removed: true}]}, created, now)).toMatch(/at least 2/)
    expect(pollEditProblem({...ok, options: [...ok.options, {text: 'Juice'}, {text: 'Milk'}, {text: 'Soda'}, {text: 'Cocoa'}]}, created, now)).toMatch(/up to 6/)
  })
  it('keeps when it was made and any close, and each choice in its place', () => {
    const before = {question: 'Old?', options: [{text: 'Tea'}, {text: 'Coffee'}], endsAt: '2026-12-15T12:00:00.000Z', createdAt: created}
    expect(applyPollEdit(before, {question: '', ...ok})).toEqual({options: [{text: 'Tea'}, {text: 'Coffee', removed: true}, {text: 'Water'}], endsAt: '2026-12-16T12:00:00.000Z', createdAt: created})
  })
})

import {describe, expect, it} from 'vitest'

import {isBlueskyVerified} from './badges'

const HORIZON = 'did:web:verifier.example'
const BSKY = 'did:plc:bluesky-verifier'
const badgeUris = new Set(['at://did:web:verifier.example/app.bsky.graph.verification/1'])
const badgeIssuers = new Set([HORIZON])

describe("Bluesky's verified check", () => {
  it('is off for an account only Horizon verified, even when the view says verified', () => {
    const v = {verifiedStatus: 'valid', verifications: [{issuer: HORIZON, uri: 'at://did:web:verifier.example/app.bsky.graph.verification/1', isValid: true}]}
    expect(isBlueskyVerified(v, badgeUris, badgeIssuers)).toBe(false)
    expect(isBlueskyVerified(v, new Set(), badgeIssuers)).toBe(false)
    expect(isBlueskyVerified(v, badgeUris, new Set())).toBe(false)
  })

  it('is on for an account a Bluesky verifier verified, Horizon too or not', () => {
    const v = {
      verifiedStatus: 'valid',
      verifications: [
        {issuer: HORIZON, uri: 'at://did:web:verifier.example/app.bsky.graph.verification/1', isValid: true},
        {issuer: BSKY, uri: 'at://did:plc:bluesky-verifier/app.bsky.graph.verification/2', isValid: true},
      ],
    }
    expect(isBlueskyVerified(v, badgeUris, badgeIssuers)).toBe(true)
    expect(isBlueskyVerified({verifiedStatus: 'valid', verifications: [v.verifications[1]!]}, badgeUris, badgeIssuers)).toBe(true)
  })

  it('trusts the view when it lists no verifications, and is off when it says not verified', () => {
    expect(isBlueskyVerified({verifiedStatus: 'valid'}, badgeUris, badgeIssuers)).toBe(true)
    expect(isBlueskyVerified({verifiedStatus: 'none', verifications: []}, badgeUris, badgeIssuers)).toBe(false)
  })

  it('skips a verification the view marks not valid', () => {
    const v = {verifiedStatus: 'valid', verifications: [{issuer: BSKY, uri: 'at://x/app.bsky.graph.verification/3', isValid: false}]}
    expect(isBlueskyVerified(v, badgeUris, badgeIssuers)).toBe(false)
  })
})

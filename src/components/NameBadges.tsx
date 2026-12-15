import {Show} from 'solid-js'

import {accountPrefs} from '../state/account-prefs'
import {shownBadges} from '../state/badges'
import {HorizonBadges} from './HorizonBadges'

/* Bluesky's verification badges, in Bluesky's blue. */
const BLUESKY_BLUE = '#006AFF'
const CHECK =
  'M17.659 8.175a1.36 1.36 0 0 1 0 1.925l-6.224 6.223a1.36 1.36 0 0 1-1.925 0L6.4 13.212a1.361 1.361 0 0 1 1.925-1.925l2.149 2.148 5.26-5.26a1.36 1.36 0 0 1 1.925 0Z'
const VERIFIER_SHAPE =
  'M8.792 1.615a4.154 4.154 0 0 1 6.416 0 4.15 4.15 0 0 0 3.146 1.515 4.154 4.154 0 0 1 4 5.017 4.15 4.15 0 0 0 .777 3.404 4.154 4.154 0 0 1-1.427 6.255 4.15 4.15 0 0 0-2.177 2.73 4.154 4.154 0 0 1-5.781 2.784 4.15 4.15 0 0 0-3.492 0 4.154 4.154 0 0 1-5.78-2.784 4.15 4.15 0 0 0-2.178-2.73A4.154 4.154 0 0 1 .87 11.551a4.15 4.15 0 0 0 .776-3.404 4.154 4.154 0 0 1 4-5.017 4.15 4.15 0 0 0 3.146-1.515Z'
const VERIFIER_CHECK =
  'M17.861 8.26a1.44 1.44 0 0 1 0 2.033l-6.571 6.571a1.437 1.437 0 0 1-2.033 0L5.97 13.58a1.438 1.438 0 0 1 2.033-2.033l2.27 2.269 5.554-5.555a1.437 1.437 0 0 1 2.033 0Z'

/*
 * The badges after a name: the verification check (a
 * verified account, or a trusted verifier) unless you hide badges in
 * Verification settings; Horizon's badges from prism, beside the check
 * (an account verified by both shows both); and the automation badge for an account
 * with the bot self-label. `interactive`: Horizon's badges open what they
 * mean and who gave them (where the name isn't itself a link).
 */
type Badged = {
  did: string
  handle: string
  displayName?: string
  labels?: Array<{val: string; src?: string}>
  verification?: {verifiedStatus?: string; trustedVerifierStatus?: string}
}

export function NameBadges(props: {profile: Badged; interactive?: boolean}) {
  const verifier = () => props.profile.verification?.trustedVerifierStatus === 'valid'
  const verified = () => verifier() || props.profile.verification?.verifiedStatus === 'valid'
  const hidden = () => !!accountPrefs()?.verificationPrefs?.hideBadges
  const horizon = () => shownBadges(props.profile.did)
  const bot = () => !!props.profile.labels?.some((l) => l.val === 'bot' && (!l.src || l.src === props.profile.did))
  return (
    <>
      <Show when={verified() && !hidden()}>
        <span class="badge-verified" classList={{verifier: verifier()}} title={verifier() ? 'Trusted verifier' : 'Verified'}>
          {/* Bluesky's own badge, as designed: its blue with a white check, whatever the theme. */}
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <Show
              when={verifier()}
              fallback={
                <>
                  <circle cx="12" cy="12" r="11.5" fill={BLUESKY_BLUE} />
                  <path fill="#fff" fill-rule="evenodd" clip-rule="evenodd" d={CHECK} />
                </>
              }
            >
              <path fill={BLUESKY_BLUE} fill-rule="evenodd" clip-rule="evenodd" d={VERIFIER_SHAPE} />
              <path fill="#fff" fill-rule="evenodd" clip-rule="evenodd" d={VERIFIER_CHECK} />
            </Show>
          </svg>
          <span class="sr">{verifier() ? ', trusted verifier' : ', verified'}</span>
        </span>
      </Show>
      <HorizonBadges badges={horizon()} profile={props.profile} interactive={props.interactive} />
      <Show when={bot()}>
        <span class="badge-bot" title="Automated account">
          <span aria-hidden="true">🤖</span>
          <span class="sr">, automated account</span>
        </span>
      </Show>
    </>
  )
}

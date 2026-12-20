import {createSignal, Show} from 'solid-js'

import {blockWalled, moderateProfileView, withoutBlocks} from '../lib/moderation'
import type {ProfileBasic} from '../types'
import {HoverCard} from './HoverCard'

/*
 * Decorative: the author's name is always shown beside it. Blurred when
 * moderation says so. A person's avatar (not a feed's or a list's) shows
 * their profile card when the pointer rests on it; `noCard` for the places
 * that already are the profile. Always blurred across a block, either way.
 */
/** `image`: a picture to show in place of the account's (a post's single fronter's); the account's is used if it fails. `pastBlock`: shown by Reveal, so a block doesn't blur it. */
export function Avatar(props: {profile: ProfileBasic; size?: number; noCard?: boolean; image?: string; pastBlock?: boolean}) {
  const person = () => !props.noCard && props.profile.did.startsWith('did:')
  return (
    <Show when={person()} fallback={<AvatarImage profile={props.profile} size={props.size} image={props.image} pastBlock={props.pastBlock} />}>
      <HoverCard actor={props.profile.did} class="avatar-card">
        <AvatarImage profile={props.profile} size={props.size} image={props.image} pastBlock={props.pastBlock} />
      </HoverCard>
    </Show>
  )
}

function AvatarImage(props: {profile: ProfileBasic; size?: number; image?: string; pastBlock?: boolean}) {
  const walled = () => !props.pastBlock && blockWalled(props.profile)
  const [failed, setFailed] = createSignal<string>()
  const src = () => (props.image && failed() !== props.image ? props.image : props.profile.avatar)
  const size = () => props.size ?? 40
  const initial = () => ((!walled() && props.profile.displayName?.trim()) || props.profile.handle).slice(0, 1).toUpperCase()
  return (
    <span
      class="avatar"
      classList={{'avatar-blur': walled() || moderateProfileView(props.pastBlock ? withoutBlocks(props.profile) : props.profile).blurAvatar}}
      style={{width: `${size()}px`, height: `${size()}px`}}
      aria-hidden="true"
    >
      <Show when={src()} fallback={<span class="avatar-initial">{initial()}</span>}>
        {(s) => <img src={s()} alt="" width={size()} height={size()} loading="lazy" decoding="async" onError={() => props.image && s() === props.image && setFailed(props.image)} />}
      </Show>
    </span>
  )
}

import {Show} from 'solid-js'

import {settings} from '../state/settings'
import {canReveal} from '../state/moderate'
import {labelLookStyle} from './LabelPill'

/*
 * When an account joined, from the `createdAt` Bluesky's views carry (no
 * labeler needed): "Joined Apr ’23", with the full date for screen readers
 * and on hover. Nothing for a missing or implausible date. Coloured like a
 * label, under JOINED_STYLE in the label colours (Settings › Label colours).
 */
export const JOINED_STYLE = 'horizon:joined'

export function joinedDate(createdAt: string | undefined): Date | undefined {
  if (!createdAt) return undefined
  const d = new Date(createdAt)
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2022 || d.getTime() > Date.now() + 86_400_000) return undefined
  return d
}

/** The date the built-in label shows, or undefined when it's off (Settings › Zenith) or there's no plausible date. */
export function shownJoinedDate(createdAt: string | undefined): Date | undefined {
  return settings.joinedLabel === false ? undefined : joinedDate(createdAt)
}

export function joinedText(d: Date): string {
  const month = d.toLocaleDateString(undefined, {month: 'short'})
  return `Joined ${month} ’${String(d.getFullYear()).slice(-2)}`
}

export function JoinedPill(props: {createdAt?: string; as?: 'li' | 'span'}) {
  return (
    <Show when={shownJoinedDate(props.createdAt)}>
      {(d) => {
        const style = () => settings.labelStyles[JOINED_STYLE]
        const full = () => d().toLocaleDateString(undefined, {year: 'numeric', month: 'long', day: 'numeric'})
        const body = () => (
          <time
            class={`pill label-pill joined-pill${style() ? ` label-${style()!.look}` : ''}`}
            style={labelLookStyle(style())}
            datetime={d().toISOString()} title={`Joined ${full()}`}>
            <span aria-hidden="true">{joinedText(d())}</span>
            <span class="sr">Joined {full()}</span>
          </time>
        )
        return props.as === 'span' ? body() : <li>{body()}</li>
      }}
    </Show>
  )
}

/*
 * An account that's deactivated, as moderation reads mark it
 * (`deactivated: true` on the profile view). Shown only to accounts with
 * the moderation role; no other read carries the mark.
 */
export function shownDeactivated(view: object | undefined): boolean {
  return canReveal() && (view as {deactivated?: unknown} | undefined)?.deactivated === true
}

export function DeactivatedPill(props: {view?: object; as?: 'li' | 'span'}) {
  return (
    <Show when={shownDeactivated(props.view)}>
      {(() => {
        const body = () => <span class="pill label-pill deactivated-pill">Deactivated account</span>
        return props.as === 'span' ? body() : <li>{body()}</li>
      })()}
    </Show>
  )
}

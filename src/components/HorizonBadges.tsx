import {createResource, createSignal, createUniqueId, For, Show} from 'solid-js'
import {A} from '@solidjs/router'
import {Portal} from 'solid-js/web'

import {BADGE_SHAPES, type BadgeDesign, gradientVector, type HeldBadge, MARK_SCALE, markFontSize, outlineGeometry, type ShownBadge} from '#/horizon/verification/badges'

import {displayName, profilePath} from '../lib/paths'
import {useApp} from '../state/api-context'
import {theme} from '../state/theme'
import {Avatar} from './Avatar'
import {Dialog} from './Dialog'

/*
 * prism's verification badges after a name, drawn by prism's rule (as
 * prism's admin preview draws them): fill the shape, stroke the
 * outline inside it, the mark centred at 55%; an image badge is prism's
 * picture over the box; the dark design in Dim and Dark.
 */
/*
 * How far each shape reaches from the centre (of 12). The view is cropped to
 * it so every shape fills its box as Bluesky's check fills its own (a circle
 * of 11.5 in 12): a badge after a name is as big as the check beside it.
 */
const SHAPE_REACH: Record<string, number> = {check: 9.4, seal: 10.34, shield: 10.4, star: 10.5, circle: 10, heart: 10, diamond: 10.5}

/** Bluesky's check, inside its circle of 11.5: Horizon's check is drawn the same, sized to its shape. */
export const BLUESKY_CHECK =
  'M17.659 8.175a1.36 1.36 0 0 1 0 1.925l-6.224 6.223a1.36 1.36 0 0 1-1.925 0L6.4 13.212a1.361 1.361 0 0 1 1.925-1.925l2.149 2.148 5.26-5.26a1.36 1.36 0 0 1 1.925 0Z'

/** The check's scale in `shape`: as big against the shape as Bluesky's is against its circle. */
const checkScale = (shape: string) => Math.round(((SHAPE_REACH[shape] ?? 10) / 11.5) * 1000) / 1000

function viewBoxFor(shape: string): string {
  const reach = SHAPE_REACH[shape]
  if (!reach) return '0 0 24 24'
  const half = Math.round(((reach * 12) / 11.5) * 100) / 100
  return `${12 - half} ${12 - half} ${half * 2} ${half * 2}`
}

export function BadgeIcon(props: {light: BadgeDesign; dark: BadgeDesign; size: number}) {
  const gid = `badge-${createUniqueId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const d = () => (theme() === 'light' ? props.light : props.dark)
  const fill = () => {
    const f = d().fill
    return f.kind === 'solid' ? f.color : `url(#${gid})`
  }
  const outline = () => {
    const o = d().outline
    return o ? {...outlineGeometry(o.width), color: o.color} : undefined
  }
  return (
    <svg class="badge-icon" width={props.size} height={props.size} viewBox={viewBoxFor(d().shape)} aria-hidden="true">
      <Show
        when={d().shape !== 'image'}
        fallback={
          <Show when={d().image}>
            <image href={d().image} x="0" y="0" width="24" height="24" preserveAspectRatio="xMidYMid meet" />
          </Show>
        }
      >
        <Show when={d().fill.kind === 'gradient' && (d().fill as {from: string; to: string; angle: number})}>
          {(g) => {
            const v = () => gradientVector(g().angle)
            return (
              <defs>
                <linearGradient id={gid} gradientUnits="objectBoundingBox" x1={v().x1} y1={v().y1} x2={v().x2} y2={v().y2}>
                  <stop offset="0" stop-color={g().from} />
                  <stop offset="1" stop-color={g().to} />
                </linearGradient>
              </defs>
            )
          }}
        </Show>
        <Show when={outline()} fallback={<path d={BADGE_SHAPES[d().shape as keyof typeof BADGE_SHAPES]} fill={fill()} />}>
          {(o) => (
            <g transform={`translate(12 12) scale(${o().scale}) translate(-12 -12)`}>
              <path d={BADGE_SHAPES[d().shape as keyof typeof BADGE_SHAPES]} fill={fill()} stroke={o().color} stroke-width={o().strokeWidth} stroke-linejoin="round" />
            </g>
          )}
        </Show>
        <Show when={d().mark}>
          {(m) => (
            <g transform={`translate(12 12) scale(${m().kind === 'check' ? checkScale(d().shape) : MARK_SCALE}) translate(-12 -12)`}>
              <Show
                when={m().kind === 'check'}
                fallback={
                  <text x="12" y="12" fill={m().color} font-size={String(markFontSize(m().value ?? ''))} font-weight="bold" text-anchor="middle" dominant-baseline="central">
                    {m().value}
                  </text>
                }
              >
                <path d={BLUESKY_CHECK} fill={m().color} fill-rule="evenodd" clip-rule="evenodd" />
              </Show>
            </g>
          )}
        </Show>
      </Show>
    </svg>
  )
}

type Named = {did: string; handle: string; displayName?: string}

/** Horizon's own verification, like Bluesky's check: a plain mark, named, never a button. */
const verifiedLabel = (shown: ShownBadge) => (shown.badge.isDefault ? 'Verified by Horizon' : undefined)

/**
 * The badges, each named "<name> badge" with its meaning as its
 * description. `interactive`: each is a button that opens what the badge
 * means and who gave it (left out where the name is itself a link), apart
 * from Horizon's verification, which only says "Verified by Horizon".
 */
export function HorizonBadges(props: {badges: ShownBadge[]; profile: Named; interactive?: boolean}) {
  return (
    <For each={props.badges}>
      {(shown) => (
        <Show
          when={props.interactive && !shown.badge.isDefault}
          fallback={
            <span
              class="badge-horizon"
              role="img"
              aria-label={verifiedLabel(shown) ?? `${shown.badge.name} badge`}
              title={verifiedLabel(shown) ?? (shown.badge.description || shown.badge.name)}
            >
              <BadgeIcon light={shown.badge.design} dark={shown.badge.dark} size={16} />
            </span>
          }
        >
          <BadgeButton shown={shown} profile={props.profile} />
        </Show>
      )}
    </For>
  )
}

function BadgeButton(props: {shown: ShownBadge; profile: Named}) {
  const [open, setOpen] = createSignal(false)
  const hintId = createUniqueId()
  return (
    <>
      <button
        type="button"
        class="badge-horizon badge-btn"
        aria-label={`${props.shown.badge.name} badge`}
        aria-describedby={hintId}
        title={props.shown.badge.description || props.shown.badge.name}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(true)
        }}
      >
        <BadgeIcon light={props.shown.badge.design} dark={props.shown.badge.dark} size={16} />
        <span id={hintId} class="sr">
          Shows what this badge means and who gave it
        </span>
      </button>
      <Show when={open()}>
        {/* Outside the name and the post it's in: a dialog of its own. */}
        <Portal>
        <Dialog open={open()} onClose={() => setOpen(false)} title={props.shown.badge.name} closeX>
          <div class="badge-dialog">
            <span class="sr">{`${displayName(props.profile)}’s ${props.shown.badge.name} badge`}</span>
            <div class="badge-dialog-head" aria-hidden="true">
              <BadgeIcon light={props.shown.badge.design} dark={props.shown.badge.dark} size={32} />
            </div>
            <Show when={props.shown.badge.description}>
              <p>{props.shown.badge.description}</p>
            </Show>
            <p class="muted badge-given">Given by:</p>
            <ul class="badge-issuers">
              <For each={props.shown.awards}>{(award) => <IssuerCard award={award} close={() => setOpen(false)} />}</For>
            </ul>
            <div class="dialog-actions">
              <button type="button" class="btn primary" aria-label="Close dialog" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </Dialog>
        </Portal>
      </Show>
    </>
  )
}

function IssuerCard(props: {award: HeldBadge; close: () => void}) {
  const {api} = useApp()
  const [issuer] = createResource(() => props.award.issuer, (did) => api.profile(did))
  const given = () => {
    const d = props.award.createdAt ? new Date(props.award.createdAt) : undefined
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, {dateStyle: 'long'}) : undefined
  }
  return (
    <li class="badge-issuer">
      <Show
        when={!issuer.error && issuer()}
        fallback={
          <div class="badge-issuer-who">
            <b>{issuer.error ? 'Unknown verifier' : 'Loading…'}</b>
            <span class="muted handle">{props.award.issuer}</span>
          </div>
        }
      >
        {(p) => (
          <A href={profilePath(p().handle)} class="badge-issuer-link" onClick={() => props.close()}>
            <Avatar profile={p()} size={40} noCard />
            <span class="badge-issuer-who">
              <b>{displayName(p())}</b>
              <span class="muted handle">@{p().handle}</span>
            </span>
          </A>
        )}
      </Show>
      <Show when={given()}>
        <span class="muted badge-issuer-date">Given {given()}</span>
      </Show>
    </li>
  )
}

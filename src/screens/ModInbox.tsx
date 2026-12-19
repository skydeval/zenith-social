import {A, useParams} from '@solidjs/router'
import {createEffect, createResource, createSignal, createUniqueId, For, on, Show} from 'solid-js'

import {getMemberLabelers} from '#/horizon/member-labelers/store'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {
  type AccountStatus,
  type ActionedSubject,
  actionedDetail,
  actionedPage,
  accountStatuses,
  appeal,
  BSKY_MODERATION,
  type InboxLayer,
  type InboxPrefs,
  type InboxReport,
  inboxPrefs,
  reportDetail,
  type ReportFilter,
  type ReportsCursor,
  reportsPage,
  setInboxPrefs,
} from '../horizon/mod-inbox'
import {umbraeReadable} from '../horizon/umbrae'
import {app} from '../lexicons'
import {labelNameFor} from '../lib/moderation'
import {appealSummary, enforcementHeading, reasonLabel, recordSnapshotText, reportStatusLabel, standingLabel, subjectKind, subjectKindName, subjectOwner, subjectStatusLabels} from '../lib/mod-inbox-labels'
import {postPath, profilePath} from '../lib/paths'
import {useApp} from '../state/api-context'
import {keptSignal} from '../state/scroll-root'
import {accountLabel} from '../state/handles'
import {showError, showMessage} from '../state/interactions'
import {inboxUnreadCounts, refreshInboxUnread, seeInbox} from '../state/mod-inbox'
import {setScreenTitle} from '../state/titles'
import type {PostView} from '../types'
import {dragScroll, wheelScroll} from '../lib/drag-scroll'

/*
 * The moderation inbox (Bluesky's, with the operator's moderation service
 * beside it): Your reports, by layer (Public, Kryphocron, Umbrae), and Your
 * account (your standing, and what was done to your content, with appeals).
 * Opening a part marks it seen.
 */

const LAYER_LABEL: Record<InboxLayer, string> = {public: 'Public', kryphocron: 'Kryphocron', umbrae: 'Umbrae'}
const FILTERS: {key: ReportFilter; label: string}[] = [
  {key: 'all', label: 'All'},
  {key: 'pending', label: 'Awaiting review'},
  {key: 'resolved', label: 'Resolved'},
  {key: 'unread', label: 'Unread'},
]

const inboxPath = '/moderation/inbox'
const reportPath = (r: InboxReport) => `${inboxPath}/report/${encodeURIComponent(r.src)}/${encodeURIComponent(String(r.id))}`
const subjectAddress = (s: ActionedSubject['subject']) => s.uri ?? s.did ?? ''
const noticePath = (s: ActionedSubject) => `${inboxPath}/notice/${encodeURIComponent(s.src)}/${encodeURIComponent(subjectAddress(s.subject))}`

/* ---- Names of services and previews of what a report was about ---- */

const serviceNames = new Map<string, Promise<string>>()
/** A moderation service's name: its labeler's display name, else its handle. */
function serviceName(did: string): Promise<string> {
  if (did === BSKY_MODERATION) return Promise.resolve('Bluesky Moderation')
  /* An Umbrae member labeler: its name as its group gave it (it has no public profile). */
  const member = getMemberLabelers().find((l) => l.id === did)
  if (member?.name) return Promise.resolve(member.name)
  if (did.includes(':labeler:')) return Promise.resolve('An Umbrae moderation service')
  let hit = serviceNames.get(did)
  if (!hit) {
    const c = getCurrentClients()
    hit = c
      ? (c.appviewClient.call(app.bsky.actor.getProfile, {actor: did} as never) as Promise<unknown>).then(
          (p) => (p as {displayName?: string}).displayName?.trim() || accountLabel(did, (p as {handle?: string}).handle),
          () => 'A moderation service',
        )
      : Promise.resolve('A moderation service')
    serviceNames.set(did, hit)
  }
  return hit
}

function ServiceName(props: {did: string}) {
  const [name] = createResource(() => props.did, serviceName)
  return <>{name() ?? '…'}</>
}

const previews = new Map<string, Promise<PostView | undefined>>()
/** A public post, for a line of what a report or action was about. */
function postPreview(uri: string): Promise<PostView | undefined> {
  let hit = previews.get(uri)
  if (!hit) {
    const c = getCurrentClients()
    hit = c
      ? (c.appviewClient.call(app.bsky.feed.getPosts, {uris: [uri]} as never) as Promise<unknown>).then(
          (r) => (r as {posts?: PostView[]}).posts?.[0],
          () => undefined,
        )
      : Promise.resolve(undefined)
    previews.set(uri, hit)
    /* A minute, so reading the inbox again reads the posts again too. */
    setTimeout(() => previews.delete(uri), 60_000)
  }
  return hit
}

/** What a report or action was about: "Post by @x: its text", "Account @x". */
function SubjectLine(props: {subject: InboxReport['subject']; layer?: InboxLayer; record?: unknown}) {
  const kind = () => subjectKind(props.subject)
  const owner = () => subjectOwner(props.subject)
  const publicPost = () => kind() === 'post' && props.subject.uri?.startsWith('at://') && (props.layer ?? 'public') === 'public'
  const [post] = createResource(() => (publicPost() ? props.subject.uri : undefined), postPreview)
  /*
   * The record as the service kept it, when it was given (a report's own
   * view) and it can't be shown live: a deleted or taken-down post, or a
   * feed, list or starter pack. Marked as the reported version.
   */
  const snapshot = () => {
    if (!props.record || (publicPost() && (post.loading || post()))) return undefined
    return recordSnapshotText(props.subject.uri, props.record)
  }
  /* "Post", or with its layer, "Umbrae post"; then whose. */
  const name = () => {
    const k = subjectKindName(props.subject)
    return props.layer === 'umbrae' ? `Umbrae ${k.toLowerCase()}` : props.layer === 'kryphocron' ? `Kryphocron ${k.toLowerCase()}` : k
  }
  return (
    <span class="inbox-subject">
      <b>
        {name()}
        {owner() ? `${kind() === 'account' ? ' ' : ' by '}${accountLabel(owner()!)}` : ''}
      </b>
      <Show when={post()?.record.text}>{(t) => <span class="inbox-snippet">{t()}</span>}</Show>
      <Show when={snapshot()}>
        {(snap) => (
          <span class="inbox-snippet inbox-snapshot">
            <span class="muted">As reported: </span>
            <Show when={snap().title}>{(t) => <b>{t()}</b>}</Show>
            <Show when={snap().title && snap().text}>{' — '}</Show>
            {snap().text}
          </span>
        )}
      </Show>
    </span>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})

/* ---- The inbox ---- */

export function ModInbox() {
  const {bridge} = useApp()
  setScreenTitle('Moderation inbox')
  const [part, setPart] = keptSignal<'reports' | 'account'>('inbox-part', 'reports')
  const unread = inboxUnreadCounts
  /* Opening a part marks it seen; the shield's count follows. */
  createEffect(on(part, (p) => void seeInbox(p)))
  return (
    <section aria-labelledby="inbox-title" class="inbox">
      <div class="screen-head">
        <h1 id="inbox-title">Moderation inbox</h1>
        <A href={`${inboxPath}/settings`} class="btn">
          Notifications
        </A>
      </div>
      <div class="feed-tabs" role="group" aria-label="Inbox parts">
        <For each={[
          {key: 'reports' as const, label: 'Your reports', news: () => unread().reports + unread().umbrae > 0},
          {key: 'account' as const, label: 'Your account', news: () => unread().subjects + unread().accountStatus > 0},
        ]}>
          {(t) => (
            <button type="button" class="feed-tab" classList={{active: part() === t.key}} aria-pressed={part() === t.key} onClick={() => setPart(t.key)}>
              {t.label}
              <Show when={part() !== t.key && t.news()}>
                <span class="feed-tab-dot" aria-hidden="true" />
                <span class="sr">, new</span>
              </Show>
            </button>
          )}
        </For>
      </div>
      <Show when={part() === 'reports'} fallback={<YourAccount />}>
        <YourReports kryphocron={!!bridge.source()} />
      </Show>
    </section>
  )
}

function YourReports(props: {kryphocron: boolean}) {
  const layers = (): InboxLayer[] => ['public', ...(props.kryphocron ? (['kryphocron'] as const) : []), ...(umbraeReadable() ? (['umbrae'] as const) : [])]
  const [layer, setLayer] = createSignal<InboxLayer>('public')
  const [filter, setFilter] = createSignal<ReportFilter>('all')
  const [items, setItems] = createSignal<InboxReport[]>([])
  const [cursor, setCursor] = createSignal<ReportsCursor | undefined>()
  const [loading, setLoading] = createSignal(false)
  const [done, setDone] = createSignal(false)
  let gen = 0
  const load = async (fresh: boolean) => {
    if (loading() && !fresh) return
    const g = fresh ? ++gen : gen
    setLoading(true)
    try {
      const page = await reportsPage(layer(), filter(), fresh ? undefined : cursor())
      if (g !== gen) return
      setItems((list) => (fresh ? page.reports : [...list, ...page.reports]))
      setCursor(page.cursor)
      setDone(!page.cursor)
    } finally {
      if (g === gen) setLoading(false)
    }
  }
  createEffect(on([layer, filter], () => void load(true)))
  const listLabel = () => `${LAYER_LABEL[layer()]} reports: ${FILTERS.find((f) => f.key === filter())?.label}`
  return (
    <>
      <Show when={layers().length > 1}>
        <div class="feed-tabs" role="group" aria-label="Which reports">
          <For each={layers()}>
            {(l) => (
              <button type="button" class="feed-tab" classList={{active: layer() === l}} aria-pressed={layer() === l} onClick={() => setLayer(l)}>
                {LAYER_LABEL[l]}
              </button>
            )}
          </For>
        </div>
      </Show>
      <div class="pills" role="group" aria-label="Show" onPointerDown={(e) => dragScroll(e, e.currentTarget)} onWheel={(e) => wheelScroll(e, e.currentTarget)}>
        <For each={FILTERS.filter((f) => layer() !== 'umbrae' || f.key !== 'unread')}>
          {(f) => (
            <button type="button" class="pill-btn" classList={{active: filter() === f.key}} aria-pressed={filter() === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          )}
        </For>
      </div>
      <ol class="inbox-list" aria-label={listLabel()} aria-busy={loading()}>
        <For each={items()}>{(r) => <ReportRow r={r} />}</For>
      </ol>
      <div class="feed-end">
        <Show when={loading()}>
          <span class="muted">Loading…</span>
        </Show>
        <Show when={!loading() && !done()}>
          <button type="button" class="btn" onClick={() => void load(false)}>
            Show more
          </button>
        </Show>
        <Show when={!loading() && done()}>
          <span class="muted">{items().length ? 'That’s everything.' : layer() === 'public' && filter() === 'all' ? 'No reports yet. Reports you send show here, with what moderators did about them.' : 'Nothing here.'}</span>
        </Show>
      </div>
    </>
  )
}

function ReportRow(props: {r: InboxReport}) {
  const r = () => props.r
  const body = () => (
    <>
      <span class="inbox-row-top">
        <SubjectLine subject={r().subject} layer={r().layer} />
        <span class="inbox-status" classList={{pending: r().status === 'pending'}}>
          {reportStatusLabel(r().status, r().lastActionTaken)}
        </span>
      </span>
      <span class="muted">
        {reasonLabel(r().reasonType)} · to <ServiceName did={r().src} /> · <time datetime={r().updatedAt}>{when(r().updatedAt)}</time>
      </span>
    </>
  )
  return (
    <li class="inbox-row" classList={{unread: !r().isRead}}>
      <Show when={!r().isRead}>
        <span class="sr">Unread. </span>
      </Show>
      {/* Umbrae reports have no page of their own at the service yet: shown here whole. */}
      <Show when={r().layer !== 'umbrae'} fallback={<div class="inbox-row-body">{body()}</div>}>
        <A href={reportPath(r())} class="inbox-row-body">
          {body()}
        </A>
      </Show>
    </li>
  )
}

function YourAccount() {
  const [statuses] = createResource(accountStatuses)
  const [items, setItems] = createSignal<ActionedSubject[]>([])
  const [cursor, setCursor] = createSignal<ReportsCursor | undefined>()
  const [loading, setLoading] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const load = async (fresh: boolean) => {
    if (loading()) return
    setLoading(true)
    try {
      const page = await actionedPage('all', fresh ? undefined : cursor())
      setItems((list) => (fresh ? page.subjects : [...list, ...page.subjects]))
      setCursor(page.cursor)
      setDone(!page.cursor)
    } finally {
      setLoading(false)
    }
  }
  void load(true)
  return (
    <>
      <h2 class="group-title">Your standing</h2>
      <Show when={statuses()} fallback={<p class="muted pad">Loading…</p>}>
        {(list) => (
          <Show when={list().length} fallback={<p class="muted pad">No moderation service has a standing for you yet.</p>}>
            <ul class="inbox-list" aria-label="Your standing with each moderation service">
              <For each={list()}>{(s) => <StandingRow s={s} />}</For>
            </ul>
          </Show>
        )}
      </Show>
      <h2 class="group-title">Actions on your account and content</h2>
      <ol class="inbox-list" aria-label="Actions on your account and content" aria-busy={loading()}>
        <For each={items()}>
          {(s) => (
            <li class="inbox-row" classList={{unread: !s.isRead}}>
              <Show when={!s.isRead}>
                <span class="sr">Unread. </span>
              </Show>
              <A href={noticePath(s)} class="inbox-row-body">
                <span class="inbox-row-top">
                  <b>{enforcementHeading(s.enforcement.state, subjectKind(s.subject), s.enforcement.expiresAt, s.appeal)}</b>
                </span>
                <SubjectLine subject={s.subject} />
                <span class="muted">
                  By <ServiceName did={s.src} /> · <time datetime={s.updatedAt}>{when(s.updatedAt)}</time>
                </span>
              </A>
            </li>
          )}
        </For>
      </ol>
      <div class="feed-end">
        <Show when={loading()}>
          <span class="muted">Loading…</span>
        </Show>
        <Show when={!loading() && !done()}>
          <button type="button" class="btn" onClick={() => void load(false)}>
            Show more
          </button>
        </Show>
        <Show when={!loading() && done()}>
          <span class="muted">{items().length ? 'That’s everything.' : 'Nothing has been done to your account or content.'}</span>
        </Show>
      </div>
    </>
  )
}

function StandingRow(props: {s: AccountStatus}) {
  const label = () => standingLabel(props.s.standing)
  return (
    <li class="inbox-row">
      <div class="inbox-row-body">
        <span class="inbox-row-top">
          <b>
            <ServiceName did={props.s.src} />
          </b>
          <span class="inbox-status" classList={{pending: props.s.standing !== 'good'}}>
            {label().title}
          </span>
        </span>
        <span class="muted">{label().detail}</span>
        <Show when={props.s.expiresAt}>{(e) => <span class="muted">Suspended until {when(e())}</span>}</Show>
      </div>
    </li>
  )
}

/* ---- One report ---- */

export function InboxReportScreen() {
  const params = useParams<{src: string; id: string}>()
  setScreenTitle('Report')
  const [data] = createResource(
    () => ({src: decodeURIComponent(params.src), id: Number(decodeURIComponent(params.id))}),
    (k) => reportDetail(k.src, k.id),
  )
  return (
    <section class="inbox" aria-labelledby="report-title">
      <div class="screen-head">
        <h1 id="report-title">Your report</h1>
      </div>
      <Show when={!data.error} fallback={<p class="notice pad" role="alert">This report couldn’t be loaded. {data.error instanceof Error ? data.error.message : ''}</p>}>
        <Show when={data()} fallback={<p class="muted pad">Loading…</p>}>
          {(d) => (
            <div class="pad inbox-detail">
              <p class="inbox-status" classList={{pending: d().report.status === 'pending'}}>
                {reportStatusLabel(d().report.status, d().report.lastActionTaken ?? d().resolution?.actionTaken, d().resolution?.outcome)}
              </p>
              <dl class="inbox-facts">
                <dt>About</dt>
                <dd>
                  <SubjectLine subject={d().report.subject} layer={d().report.layer} record={d().report.record} />
                  <Show when={subjectKind(d().report.subject) === 'post' && d().report.layer === 'public' && !d().report.subjectStatus?.deleted && !d().report.subjectStatus?.takendown && d().report.subject.uri}>
                    {(u) => (
                      <>
                        {' '}
                        <A href={postPath(u())}>Open the post</A>
                      </>
                    )}
                  </Show>
                  <Show when={subjectKind(d().report.subject) === 'account' && subjectOwner(d().report.subject)}>
                    {(o) => (
                      <>
                        {' '}
                        <A href={profilePath(o())}>Open the profile</A>
                      </>
                    )}
                  </Show>
                </dd>
                <Show when={subjectStatusLabels(d().report.accountStatus, d().report.subjectStatus).length}>
                  <dt>Now</dt>
                  <dd>
                    <For each={subjectStatusLabels(d().report.accountStatus, d().report.subjectStatus)}>{(l) => <span class="inbox-now">{l}</span>}</For>
                  </dd>
                </Show>
                <dt>Reason</dt>
                <dd>{reasonLabel(d().report.reasonType)}</dd>
                <Show when={d().report.reason}>
                  {(t) => (
                    <>
                      <dt>Your details</dt>
                      <dd class="inbox-quote">{t()}</dd>
                    </>
                  )}
                </Show>
                <dt>Sent to</dt>
                <dd>
                  <ServiceName did={d().report.src} />
                </dd>
                <dt>Sent</dt>
                <dd>{when(d().report.createdAt)}</dd>
                <Show when={d().resolution}>
                  {(res) => (
                    <>
                      <dt>Resolved</dt>
                      <dd>{when(res().resolvedAt)}</dd>
                    </>
                  )}
                </Show>
              </dl>
            </div>
          )}
        </Show>
      </Show>
    </section>
  )
}

/* ---- One action on your account or content, with its appeal ---- */

export function InboxNoticeScreen() {
  const params = useParams<{src: string; subject: string}>()
  setScreenTitle('Moderation notice')
  const key = () => ({src: decodeURIComponent(params.src), subject: decodeURIComponent(params.subject)})
  const [data, {refetch}] = createResource(key, (k) => actionedDetail(k.src, k.subject))
  const [reason, setReason] = createSignal('')
  const [sending, setSending] = createSignal(false)
  const id = createUniqueId()
  const send = async () => {
    const d = data()
    if (!d || !reason().trim() || sending()) return
    setSending(true)
    try {
      await appeal(d.src, d.subject, reason().trim(), d.actions[0]?.id)
      setReason('')
      showMessage('Appeal sent')
      void refetch()
      void refreshInboxUnread()
    } catch (e) {
      showError(e instanceof Error ? e.message : 'The appeal couldn’t be sent.')
    } finally {
      setSending(false)
    }
  }
  const canAppeal = () => !!data()?.availableActions?.includes('appeal')
  return (
    <section class="inbox" aria-labelledby={`${id}-title`}>
      <Show when={!data.error} fallback={<p class="notice pad" role="alert">This couldn’t be loaded. {data.error instanceof Error ? data.error.message : ''}</p>}>
        <Show when={data()} fallback={<p class="muted pad">Loading…</p>}>
          {(d) => (
            <>
              <div class="screen-head">
                <h1 id={`${id}-title`}>{enforcementHeading(d().enforcement.state, subjectKind(d().subject), d().enforcement.expiresAt, d().appeal)}</h1>
              </div>
              <div class="pad inbox-detail">
                <Show when={appealSummary(d().appeal)}>{(t) => <p>{t()}</p>}</Show>
                <dl class="inbox-facts">
                  <dt>About</dt>
                  <dd>
                    <SubjectLine subject={d().subject} />
                  </dd>
                  <dt>By</dt>
                  <dd>
                    <ServiceName did={d().src} />
                  </dd>
                  <Show when={d().enforcement.labels?.length}>
                    <dt>Labels</dt>
                    <dd>{d().enforcement.labels!.map((v) => labelNameFor(v, d().src)).join(', ')}</dd>
                  </Show>
                </dl>
                <h2 class="group-title">What was done</h2>
                <ol class="inbox-list" aria-label="Actions, newest first">
                  <For each={d().actions}>
                    {(a) => (
                      <li class="inbox-row">
                        <div class="inbox-row-body">
                          <span class="inbox-row-top">
                            <b>{reportStatusLabel('resolved', a.type)}</b>
                            <Show when={a.reversedAt}>
                              <span class="inbox-status">Reversed</span>
                            </Show>
                          </span>
                          <span class="muted">
                            <time datetime={a.createdAt}>{when(a.createdAt)}</time>
                            <Show when={a.expiresAt}>{(e) => <> · until {when(e())}</>}</Show>
                          </span>
                          <Show when={a.policies?.length}>
                            <span>
                              Rules:{' '}
                              <For each={a.policies}>
                                {(p, i) => (
                                  <>
                                    {i() ? ', ' : ''}
                                    <a href={p.link} target="_blank" rel="noopener noreferrer">
                                      {p.displayName}
                                    </a>
                                  </>
                                )}
                              </For>
                            </span>
                          </Show>
                        </div>
                      </li>
                    )}
                  </For>
                </ol>
                <Show when={canAppeal()}>
                  <h2 class="group-title" id={`${id}-appeal`}>
                    Appeal
                  </h2>
                  <p class="muted">Tell a moderator why this should be looked at again.</p>
                  <textarea
                    class="input"
                    rows={5}
                    maxLength={2000}
                    aria-labelledby={`${id}-appeal`}
                    value={reason()}
                    onInput={(e) => setReason(e.currentTarget.value)}
                  />
                  <div class="row-actions">
                    <button type="button" class="btn primary" disabled={!reason().trim() || sending()} onClick={() => void send()}>
                      {sending() ? 'Sending…' : 'Send appeal'}
                    </button>
                  </div>
                </Show>
              </div>
            </>
          )}
        </Show>
      </Show>
    </section>
  )
}

/* ---- Notification settings ---- */

export function InboxSettingsScreen() {
  setScreenTitle('Moderation inbox notifications')
  const [list, {mutate}] = createResource(inboxPrefs)
  const KEYS: {key: keyof InboxPrefs; label: string}[] = [
    {key: 'reports', label: 'Updates on your reports'},
    {key: 'account', label: 'Actions on your account'},
    {key: 'labels', label: 'Labels on your content'},
  ]
  const toggle = async (src: string, prefs: InboxPrefs, key: keyof InboxPrefs) => {
    const next = {...prefs, [key]: !prefs[key]}
    mutate((all) => all?.map((p) => (p.src === src ? {src, prefs: next} : p)))
    try {
      const saved = await setInboxPrefs(src, next)
      mutate((all) => all?.map((p) => (p.src === src ? {src, prefs: saved} : p)))
    } catch {
      mutate((all) => all?.map((p) => (p.src === src ? {src, prefs} : p)))
      showError('That setting couldn’t be saved.')
    }
  }
  return (
    <section class="inbox" aria-labelledby="inbox-settings-title">
      <div class="screen-head">
        <h1 id="inbox-settings-title">Inbox notifications</h1>
      </div>
      <p class="muted pad">Which moderation updates each service sends to your notifications.</p>
      <Show when={list()} fallback={<p class="muted pad">Loading…</p>}>
        {(all) => (
          <Show when={all().length} fallback={<p class="muted pad">No moderation service offers these settings yet.</p>}>
            <For each={all()}>
              {(p) => {
                const gid = createUniqueId()
                return (
                  <fieldset class="settings-group pad" aria-labelledby={gid}>
                    <legend id={gid} class="group-title">
                      <ServiceName did={p.src} />
                    </legend>
                    <For each={KEYS}>
                      {(k) => (
                        <label class="check">
                          <input type="checkbox" checked={p.prefs[k.key]} onChange={() => void toggle(p.src, p.prefs, k.key)} />
                          {k.label}
                        </label>
                      )}
                    </For>
                  </fieldset>
                )
              }}
            </For>
          </Show>
        )}
      </Show>
    </section>
  )
}

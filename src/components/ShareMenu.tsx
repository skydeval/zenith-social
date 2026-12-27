import {useNavigate} from '@solidjs/router'
import {settled} from '../lib/resource'
import {createEffect, createResource, createSignal, For, onCleanup, Show} from 'solid-js'

import {hidesBlueskyShare} from '#/horizon/private/uri'
import {toBskyAppUrl, toShareUrl} from '#/lib/strings/url-helpers'

import {convoTitle, convoWith, listConvos} from '../horizon/chat'
import {searchPeople} from '../horizon/extras'
import {type ColorMode, embedSnippet} from '../lib/embed-snippet'
import {displayName, postPath, readableLink} from '../lib/paths'
import {canvasBlob, drawPostImage, hiddenByLabels, picturesCovered, postPictures, shownText, type PostImageExtra, type PostImageTheme} from '../lib/post-image'
import {app} from '../lexicons'
import {fullDate} from '../lib/time'
import {seenPost} from '../state/post-fresh'
import {theme} from '../state/theme'
import {useApp} from '../state/api-context'
import {showError, showMessage} from '../state/interactions'
import type {EmbeddedRecord, PostView, ProfileBasic} from '../types'
import {Avatar} from './Avatar'
import {Dialog} from './Dialog'
import {Menu, type MenuItem} from './Menu'
import {BookmarkIcon} from './Icons'
import {isSaved, toggleSaved} from '../state/saved'
import {canChoose, listsShareTargets, shareTargets, shareTo, shareWithChooser, type ShareTarget} from '../lib/share-targets'
import {hostSaves, saveBlob, shareBlobThroughHost} from '../lib/save-blob'

/*
 * A post's share menu: copy the link, copy
 * its bsky.app link, send it in a chat, embed it on a website. A kryphocron
 * post can only be linked (no one else's app can open it), and a post its
 * author keeps from signed-out readers can't be embedded.
 */
export function ShareMenu(props: {post: PostView}) {
  const share = useShare(() => props.post)
  return (
    <>
      <Menu
        label="Share"
        items={share.items()}
        class="share-menu"
        floating
        button={
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v11M7 9l5-5 5 5M5 14v5h14v-5" />
          </svg>
        }
      />
      {share.dialogs()}
    </>
  )
}

/**
 * A post's share choices and the dialogs they open, for the share menu or
 * another menu that carries them (the ⋯ menu on a phone). `dialogs()` goes
 * in the page wherever the choices are offered.
 */
export function useShare(post: () => PostView) {
  const props = {
    get post() {
      return post()
    },
  }
  const {bridge} = useApp()
  /* Your own posts can always be shared as an image: kryphocron ones, and with your account private or kept from signed-out readers. */
  const mine = () => props.post.author.did === bridge.clients.did
  const [chatting, setChatting] = createSignal(false)
  const [embedding, setEmbedding] = createSignal(false)
  const [asImage, setAsImage] = createSignal(false)
  const [sheet, setSheet] = createSignal(false)
  const path = () => postPath(props.post.uri)
  const signedInOnly = () => !!props.post.author.labels?.some((l) => l.val === '!no-unauthenticated')
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => showMessage('Copied to clipboard'))
  const items = (): MenuItem[] => [
    {label: 'Copy link to post', onSelect: () => copy(readableLink(toShareUrl(path())))},
    {label: 'Copy bsky.app link to post', hidden: hidesBlueskyShare(props.post.uri), onSelect: () => copy(readableLink(toBskyAppUrl(path())))},
    {label: 'Send via chat', hidden: hidesBlueskyShare(props.post.uri), onSelect: () => setChatting(true)},
    {label: 'Embed post', hidden: hidesBlueskyShare(props.post.uri) || signedInOnly(), onSelect: () => setEmbedding(true)},
    {label: 'Share as image', hidden: !mine() && (hidesBlueskyShare(props.post.uri) || signedInOnly()), onSelect: () => setAsImage(true)},
  ]
  const dialogs = () => (
    <>
      <Show when={sheet()}>
        <ShareSheet
          post={props.post}
          onClose={() => setSheet(false)}
          more={items().filter((i): i is Extract<MenuItem, {label: string}> => typeof i === 'object' && 'label' in i && !i.hidden && i.label !== 'Copy link to post' && i.label !== 'Send via chat')}
        />
      </Show>
      <Show when={chatting()}>
        <SendViaChat post={props.post} onClose={() => setChatting(false)} />
      </Show>
      <Show when={embedding()}>
        <EmbedPost post={props.post} onClose={() => setEmbedding(false)} />
      </Show>
      <Show when={asImage()}>
        <ShareAsImage post={props.post} onClose={() => setAsImage(false)} />
      </Show>
    </>
  )
  return {items, dialogs, openSheet: () => setSheet(true)}
}

/*
 * The share sheet (a phone, in a host's web view): send the post to someone in a
 * chat, straight to one of the phone's apps (most used first), copy its
 * link, save it, or open the phone's own share sheet; More has the rest
 * (its bsky.app link, embedding, as an image).
 */
function ShareSheet(props: {post: PostView; onClose: () => void; more: Array<Extract<MenuItem, {label: string}>>}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const me = bridge.clients.did
  const link = () => readableLink(toShareUrl(postPath(props.post.uri)))
  const chats = () => !hidesBlueskyShare(props.post.uri)
  const [q, setQ] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [showMore, setShowMore] = createSignal(false)
  /* Plain signals, not resources: a resource read while loading would suspend the column behind the sheet. */
  const [recent, setRecent] = createSignal<Awaited<ReturnType<typeof listConvos>>['convos']>()
  const [people, setPeople] = createSignal<ProfileBasic[]>([])
  const [apps, setApps] = createSignal<ShareTarget[]>([])
  if (chats()) void listConvos(bridge, 'accepted').then((r) => setRecent(r.convos), () => setRecent([]))
  void shareTargets().then(setApps)
  let asked = 0
  createEffect(() => {
    const text = q().trim()
    const mine = ++asked
    if (!text) return setPeople([])
    void searchPeople(bridge, text).then((r) => mine === asked && setPeople(r.items), () => {})
  })
  const open = (convoId: string) => {
    props.onClose()
    navigate(`/messages/${encodeURIComponent(convoId)}?embed=${encodeURIComponent(props.post.uri)}`)
  }
  const openWith = async (did: string) => {
    setBusy(true)
    try {
      open((await convoWith(bridge, did)).id)
    } catch {
      setBusy(false)
      showError('You can’t message this account.')
    }
  }
  const toApp = (a: ShareTarget) => {
    props.onClose()
    void shareTo(a.id, link()).catch(() => showError(`Couldn’t share to ${a.label}`))
  }
  const copyLink = () => {
    props.onClose()
    void navigator.clipboard?.writeText(link()).then(() => showMessage('Copied to clipboard'))
  }
  const chooser = () => {
    props.onClose()
    void shareWithChooser(link()).catch(() => showError('Couldn’t share'))
  }
  const saved = () => isSaved(props.post)
  return (
    <Dialog open onClose={props.onClose} title="Share post" sheet closeX>
      <Show when={chats()}>
        <label class="field share-sheet-search">
          <span class="sr">Search for someone to send this post to</span>
          <input type="search" placeholder="Search chats" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
        </label>
        <ul class="share-sheet-people" aria-label={q().trim() ? 'People' : 'Recent chats'}>
          <Show
            when={q().trim()}
            fallback={
              <For each={recent() ?? []} fallback={<li class="muted">{recent() ? 'No chats yet.' : 'Loading…'}</li>}>
                {(c) => {
                  const other = c.members.find((m) => m.did !== me)
                  return (
                    <li>
                      <button type="button" class="share-sheet-person" disabled={busy()} onClick={() => open(c.id)}>
                        <Show when={other}>{(o) => <Avatar profile={o()} size={56} />}</Show>
                        <span>{convoTitle(c, me)}</span>
                      </button>
                    </li>
                  )
                }}
              </For>
            }
          >
            <For each={people()} fallback={<li class="muted">No one found.</li>}>
              {(p) => (
                <li>
                  <button type="button" class="share-sheet-person" disabled={busy()} onClick={() => void openWith(p.did)}>
                    <Avatar profile={p} size={56} />
                    <span>{displayName(p)}</span>
                  </button>
                </li>
              )}
            </For>
          </Show>
        </ul>
      </Show>
      <Show when={listsShareTargets() && apps().length}>
        <ul class="share-sheet-apps" aria-label="Share to an app">
          <For each={apps()}>
            {(a) => (
              <li>
                <button type="button" class="share-sheet-app" onClick={() => toApp(a)}>
                  <Show when={a.icon} fallback={<span class="share-sheet-app-blank" aria-hidden="true" />}>
                    {(src) => <img src={src()} alt="" width="48" height="48" />}
                  </Show>
                  <span>{a.label}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <ul class="share-sheet-actions" aria-label="More ways to share">
        <li>
          <button type="button" class="share-sheet-app" onClick={copyLink}>
            <span class="share-sheet-round" aria-hidden="true">
              <svg class="icon" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
            </span>
            <span>Copy link</span>
          </button>
        </li>
        <li>
          <button type="button" class="share-sheet-app" aria-pressed={saved()} onClick={() => toggleSaved(bridge, props.post)}>
            <span class="share-sheet-round" classList={{on: saved()}} aria-hidden="true">
              <BookmarkIcon />
            </span>
            <span>{saved() ? 'Saved' : 'Save'}</span>
          </button>
        </li>
        <Show when={canChoose()}>
          <li>
            <button type="button" class="share-sheet-app" onClick={chooser}>
              <span class="share-sheet-round" aria-hidden="true">
                <svg class="icon" viewBox="0 0 24 24"><path d="M12 4v11M7 9l5-5 5 5M5 14v5h14v-5" /></svg>
              </span>
              <span>Other apps</span>
            </button>
          </li>
        </Show>
        <Show when={props.more.length}>
          <li>
            <button type="button" class="share-sheet-app" aria-expanded={showMore()} aria-controls="share-sheet-more" onClick={() => setShowMore((v) => !v)}>
              <span class="share-sheet-round" aria-hidden="true">
                <svg class="icon" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="18" cy="12" r="1.5" /></svg>
              </span>
              <span>More</span>
            </button>
          </li>
        </Show>
      </ul>
      <Show when={showMore()}>
        <ul id="share-sheet-more" class="share-sheet-more">
          <For each={props.more}>
            {(i) => (
              <li>
                <button
                  type="button"
                  class="btn"
                  onClick={() => {
                    props.onClose()
                    i.onSelect()
                  }}
                >
                  {i.label}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Dialog>
  )
}

/** Send via chat: pick a recent chat or anyone who takes your messages. */
function SendViaChat(props: {post: PostView; onClose: () => void}) {
  const {bridge} = useApp()
  const navigate = useNavigate()
  const me = bridge.clients.did
  const [q, setQ] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [recent] = createResource(() => listConvos(bridge, 'accepted').then((r) => r.convos))
  const [people] = createResource(q, (text) => (text.trim() ? searchPeople(bridge, text.trim()).then((r) => r.items) : Promise.resolve([])))
  const open = (convoId: string) => {
    props.onClose()
    navigate(`/messages/${encodeURIComponent(convoId)}?embed=${encodeURIComponent(props.post.uri)}`)
  }
  const openWith = async (did: string) => {
    setBusy(true)
    try {
      open((await convoWith(bridge, did)).id)
    } catch {
      setBusy(false)
      showError('You can’t message this account.')
    }
  }
  return (
    <Dialog open onClose={props.onClose} title="Send post to…">
      <label class="field">
        <span class="sr">Search for someone to send this post to</span>
        <input type="search" placeholder="Search" value={q()} onInput={(e) => setQ(e.currentTarget.value)} autofocus />
      </label>
      <Show
        when={q().trim()}
        fallback={
          <Show when={!recent.loading} fallback={<p class="muted">Loading…</p>}>
            <ul class="pick-list" aria-label="Recent chats">
              <For each={recent.error ? [] : (recent() ?? [])} fallback={<li class="muted">No chats yet.</li>}>
                {(c) => {
                  const other = c.members.find((m) => m.did !== me)
                  return (
                    <li>
                      <button type="button" class="pick-row" disabled={busy()} onClick={() => open(c.id)}>
                        <Show when={other}>{(o) => <Avatar profile={o()} size={32} />}</Show>
                        <span>{convoTitle(c, me)}</span>
                      </button>
                    </li>
                  )
                }}
              </For>
            </ul>
          </Show>
        }
      >
        <ul class="pick-list" aria-label="People">
          <For each={settled(people)} fallback={<li class="muted">{people.loading ? 'Searching…' : 'No one found.'}</li>}>
            {(p) => (
              <li>
                <button type="button" class="pick-row" disabled={busy()} onClick={() => void openWith(p.did)}>
                  <Avatar profile={p} size={32} />
                  <span>
                    {displayName(p)} <span class="handle">@{p.handle}</span>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Dialog>
  )
}

/* The name drawn in the image's corner: where this Zenith is, or Zenith's own address when run locally. */
const siteName = () => (/^(localhost|127\.|\[?::1)/.test(location.host) || !location.host ? 'atzenith.social' : location.host)

/**
 * Share as image: the post drawn as a picture (lib/post-image), light or
 * dark, with or without its first picture; then save it, copy it or hand it
 * to the device's share sheet.
 */
function ShareAsImage(props: {post: PostView; onClose: () => void}) {
  const {bridge} = useApp()
  const [look, setLook] = createSignal<PostImageTheme>(theme() === 'light' ? 'light' : 'dark')
  const pics = postPictures(props.post)
  const covered = picturesCovered(props.post)
  const [withPictures, setWithPictures] = createSignal(!!pics.first && !covered)
  const text = shownText(props.post.record.text ?? '', props.post.record.facets)
  /* The post it replies to, fetched; left out when it couldn't be shared itself. */
  const parentUri = (props.post.record as {reply?: {parent?: {uri?: string}}}).reply?.parent?.uri
  /*
   * Plain signals, not resources: a resource read while it loads suspends the
   * page around it, which swapped the column out and back (scrolled to the
   * top) as the dialog opened.
   */
  const [parent, setParent] = createSignal<PostImageExtra>()
  const [parentReady, setParentReady] = createSignal(!parentUri)
  if (parentUri)
    void (async () => {
      try {
        /* Already on screen (the thread above it): that copy, which kryphocron posts need; else asked for. */
        const p =
          seenPost(parentUri) ??
          ((await bridge.clients.appviewClient.call(app.bsky.feed.getPosts, {uris: [parentUri]} as never)) as unknown as {posts?: PostView[]}).posts?.[0]
        if (p && shareable(p.uri, p.author, p.labels, bridge.clients.did)) setParent(extraOf(p.author, p.record.text ?? '', p.record.facets))
      } catch {
        /* Drawn without it. */
      } finally {
        setParentReady(true)
      }
    })()
  const quote = quotedExtra(props.post, bridge.clients.did)
  const [withParent, setWithParent] = createSignal(true)
  const [withQuote, setWithQuote] = createSignal(true)
  type Drawn = {blob: Blob; url: string}
  const [drawn, setDrawn] = createSignal<Drawn>()
  const [drawing, setDrawing] = createSignal(true)
  const [drawFailed, setDrawFailed] = createSignal(false)
  let alive = true
  let run = 0
  /* Drawn again on each change of look or switches, once the post it replies to (if any) is in; the newest drawing wins. */
  createEffect(() => {
    if (!parentReady()) return
    const o = {look: look(), pictures: withPictures(), parent: withParent() ? parent() : undefined, quote: withQuote() ? quote : undefined}
    const mine = ++run
    setDrawing(true)
    void (async () => {
      try {
        const canvas = await drawPostImage(props.post, o.look, {pictures: o.pictures, site: siteName(), text, parent: o.parent, quote: o.quote})
        const blob = await canvasBlob(canvas)
        if (!alive || mine !== run) return
        const old = drawn()?.url
        setDrawn({blob, url: URL.createObjectURL(blob)})
        if (old) URL.revokeObjectURL(old)
        setDrawFailed(false)
      } catch {
        if (alive && mine === run) setDrawFailed(true)
      } finally {
        if (alive && mine === run) setDrawing(false)
      }
    })()
  })
  onCleanup(() => {
    alive = false
    const u = drawn()?.url
    if (u) URL.revokeObjectURL(u)
  })
  const name = () => `post-${props.post.author.handle}-${props.post.uri.split('/').pop()}.png`
  const file = () => drawn() && new File([drawn()!.blob], name(), {type: 'image/png'})
  const canShare = () => {
    const f = file()
    return !!f && (hostSaves() || (typeof navigator.share === 'function' && !!navigator.canShare?.({files: [f]})))
  }
  const save = () => {
    const b = drawn()?.blob
    if (!b) return
    void saveBlob(b, name()).catch(() => showError('Couldn’t save the image'))
  }
  const copy = async () => {
    const b = drawn()?.blob
    if (!b) return
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png': b})])
      showMessage('Image copied')
    } catch {
      showError('Couldn’t copy the image')
    }
  }
  const share = async () => {
    const f = file()
    if (!f) return
    try {
      if (!(await shareBlobThroughHost(f, f.name))) await navigator.share({files: [f]})
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') showError('Couldn’t share the image')
    }
  }
  const looks: Array<{value: PostImageTheme; label: string}> = [
    {value: 'light', label: 'Light'},
    {value: 'dark', label: 'Dark'},
  ]
  const said = (e: PostImageExtra) => `${displayName(e.author)} (@${e.author.handle})${e.text.trim() ? `: ${e.text.trim()}` : ''}`
  const alt = () =>
    [
      withParent() && parent() ? `Replying to ${said(parent()!)}.` : '',
      `The post by ${displayName(props.post.author)} (@${props.post.author.handle})${text.trim() ? `: ${text.trim()}` : ''}`,
      withQuote() && quote ? `Quoting ${said(quote)}.` : '',
    ]
      .filter(Boolean)
      .join(' ')
  return (
    <Dialog open onClose={props.onClose} title="Share as image">
      <div class="post-image-preview" aria-busy={drawing()}>
        <Show when={drawn()} fallback={<p class="muted">{drawFailed() ? 'Couldn’t draw the image.' : 'Drawing…'}</p>}>
          {(im) => <img src={im().url} alt={alt()} classList={{stale: drawing()}} />}
        </Show>
      </div>
      <fieldset class="segmented">
        <legend>Look</legend>
        <For each={looks}>
          {(m) => (
            <label>
              <input type="radio" name="post-image-look" value={m.value} checked={look() === m.value} onChange={() => setLook(m.value)} />
              {m.label}
            </label>
          )}
        </For>
      </fieldset>
      <Show when={parent()}>
        <label class="check">
          <input type="checkbox" checked={withParent()} onChange={(e) => setWithParent(e.currentTarget.checked)} />
          <span>Include the post it replies to</span>
        </label>
      </Show>
      <Show when={quote}>
        <label class="check">
          <input type="checkbox" checked={withQuote()} onChange={(e) => setWithQuote(e.currentTarget.checked)} />
          <span>Include the quoted post</span>
        </label>
      </Show>
      <Show when={pics.first}>
        <Show when={!covered} fallback={<p class="muted">The post’s pictures are covered, so they’re left out.</p>}>
          <label class="check">
            <input type="checkbox" checked={withPictures()} onChange={(e) => setWithPictures(e.currentTarget.checked)} />
            <span>{pics.count > 1 ? 'Include the first picture' : 'Include the picture'}</span>
          </label>
        </Show>
      </Show>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Close
        </button>
        <button type="button" class="btn" aria-disabled={!drawn() || drawing()} onClick={() => !drawing() && void copy()}>
          Copy image
        </button>
        <Show when={canShare()}>
          <button type="button" class="btn" aria-disabled={drawing()} onClick={() => !drawing() && void share()}>
            Share…
          </button>
        </Show>
        <button type="button" class="btn primary" aria-disabled={!drawn() || drawing()} onClick={() => !drawing() && save()}>
          Save image
        </button>
      </div>
    </Dialog>
  )
}

/*
 * Another post may go in the image only as this one could: your own, or not
 * kryphocron, not from someone who keeps posts from signed-out readers, and
 * not under a label that hides it.
 */
function shareable(uri: string, author: ProfileBasic, labels: {val: string}[] | undefined, me: string | undefined): boolean {
  if (me && author.did === me) return true
  if (hidesBlueskyShare(uri)) return false
  if (author.labels?.some((l) => l.val === '!no-unauthenticated')) return false
  return !hiddenByLabels(labels) && !hiddenByLabels(author.labels)
}

function extraOf(author: ProfileBasic, text: string, facets: unknown): PostImageExtra {
  return {author: {displayName: author.displayName, handle: author.handle, avatar: author.avatar}, text: shownText(text, facets)}
}

/** The post this one quotes, when it can go in the image. */
function quotedExtra(post: PostView, me: string | undefined): PostImageExtra | undefined {
  const e = post.embed as {$type?: string; record?: unknown} | undefined
  const rec = (e?.$type === 'app.bsky.embed.recordWithMedia#view' ? (e.record as {record?: unknown})?.record : e?.$type === 'app.bsky.embed.record#view' ? e.record : undefined) as EmbeddedRecord | undefined
  if (rec?.$type !== 'app.bsky.embed.record#viewRecord') return undefined
  const r = rec as Extract<EmbeddedRecord, {$type: 'app.bsky.embed.record#viewRecord'}>
  if (!r.value?.text?.trim() || !shareable(r.uri, r.author, r.labels, me)) return undefined
  return extraOf(r.author, r.value.text, r.value.facets)
}

/** Embed a post: the HTML to paste into a website, with its color theme. */
function EmbedPost(props: {post: PostView; onClose: () => void}) {
  const [mode, setMode] = createSignal<ColorMode>('system')
  const [copied, setCopied] = createSignal(false)
  const snippet = () =>
    embedSnippet({
      uri: props.post.uri,
      cid: props.post.cid,
      text: props.post.record.text,
      langs: (props.post.record as {langs?: string[]}).langs,
      hasEmbed: !!(props.post.record as {embed?: unknown}).embed,
      author: props.post.author,
      date: fullDate(props.post.record.createdAt),
      colorMode: mode(),
      appUrl: toBskyAppUrl,
    })
  const modes: Array<{value: ColorMode; label: string}> = [
    {value: 'system', label: 'System'},
    {value: 'light', label: 'Light'},
    {value: 'dark', label: 'Dark'},
  ]
  return (
    <Dialog
      open
      onClose={props.onClose}
      title="Embed post"
      description="Embed this post in your website. Simply copy the following snippet and paste it into the HTML code of your website."
    >
      <fieldset class="segmented">
        <legend>Color theme</legend>
        <For each={modes}>
          {(m) => (
            <label>
              <input type="radio" name="embed-mode" value={m.value} checked={mode() === m.value} onChange={() => setMode(m.value)} />
              {m.label}
            </label>
          )}
        </For>
      </fieldset>
      <label class="field">
        <span>Embed HTML code</span>
        <textarea readonly rows={5} value={snippet()} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={props.onClose}>
          Close
        </button>
        <button
          type="button"
          class="btn primary"
          onClick={() =>
            void navigator.clipboard?.writeText(snippet()).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            })
          }
        >
          {copied() ? 'Copied!' : 'Copy code'}
        </button>
      </div>
      <p class="sr" role="status">
        {copied() ? 'Copied' : ''}
      </p>
    </Dialog>
  )
}

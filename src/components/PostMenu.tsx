import {type AtUriString, type DidString} from '@atproto/syntax'
import {blockActor, muteActor, unmuteActor} from '@bsky/sdk'
import {useNavigate} from '@solidjs/router'
import {createSignal, Show, useContext} from 'solid-js'

import {getTranslatorLink} from '#/locale/helpers'
import {withAccountMuteNoted} from '#/horizon/mutes/track'
import {isPrivatePostUri, isPrivateRead} from '#/horizon/private/uri'
import {reportPostCollection} from '#/horizon/report/kryphocron-report'
import {hiddenRepostOf} from '#/horizon/umbrae/report'
import {toShareUrl} from '#/lib/strings/url-helpers'
import {getMaybeDetachedQuoteEmbed} from '#/state/queries/postgate/util'

import {readHiddenInteraction, readInteraction, setQuoteDetached, setReplyHidden, writeHiddenInteraction, writeInteraction} from '../horizon/gates'
import {allowFrom, keepListsWhere, type ReplyChoice, replyChoice} from '../lib/settings-edits'
import {umbraeAvailable} from '../horizon/umbrae'
import {hiddenListAtView, hiddenLists, hiddenListViewUri, isHiddenListViewUri, setOnHiddenList} from '../state/umbrae-lists'
import {listHref} from '../state/blocked-by-list'
import {unblockable, unblockAccount} from '../state/undo-block'
import {hiddenProfile, ownHiddenProfile, setUmbraeProfileExtras} from '../state/umbrae-social'
import {authorOf, displayName, isHidden, postPath, profilePath, readableLink} from '../lib/paths'
import {phone} from '../lib/phone'
import {segments, textWithFullLinks} from '../lib/richtext'
import {openPostNext, openRoute} from '../state/deck'
import {ColumnBox} from '../state/open-post'
import {useApp} from '../state/api-context'
import {canModerate} from '../state/moderate'
import {withEdit} from '../state/post-edits'
import {editTimeLeft} from '../horizon/post-edit'
import {ModerateDialog} from './ModerateDialog'
import {detachedOverride, isReplyHidden, setDetachedLocally, setHiddenLocally} from '../state/gates'
import {sendFeedback, useFeedFeedback} from '../state/feed-feedback'
import {forgetThread} from '../state/threads'
import {showError, showMessage} from '../state/interactions'
import {noteViewer, withLiveViewer} from '../state/viewer-overrides'
import {isPinned, isThreadMuted, removePost, setPinned, setThreadMute} from '../state/post-actions'
import {setSettings, settings} from '../state/settings'
import type {PostView} from '../types'
import {Dialog} from './Dialog'
import {InteractionForm} from './InteractionForm'
import {Menu, type MenuItem} from './Menu'
import {ReportDialog} from './ReportDialog'
import {openActAs} from '../state/act-as-request'
import {canActAsOthers} from '../state/system-accounts-store'
import {noteFiltersChanged} from '../lib/app-push'

/*
 * A post's "More options" menu: pin (your own),
 * translate, copy text, copy link, mute thread, mute words, hide for me,
 * mute or block the author, report, copy at:// URI, and delete (your own).
 * Muting a kryphocron thread waits for prism's thread mutes.
 * In your threads: hide a reply for everyone; on a quote of your post:
 * detach it; on your own post: edit its interaction settings. Those three
 * are for public posts only (kryphocron gates are prism's). On the wide
 * layout: open the post, its author or anyone it mentions in a new column,
 * right after the one it's in.
 */
/** `extra`: choices moved here from the post's own buttons when its row has no room for them (Save, Share), first in the menu. */
export function PostMenu(props: {post: PostView; onEdit?: () => void; feedContext?: string; reqId?: string; repostUri?: string; repostedBy?: {did: string; handle: string; displayName?: string}; extra?: () => MenuItem[]}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const navigate = useNavigate()
  const [confirm, setConfirm] = createSignal<'delete' | 'hide' | 'block' | 'hideReply' | 'detach' | 'pinGroup'>()
  const [editing, setEditing] = createSignal(false)
  const [reporting, setReporting] = createSignal(false)
  const [reportingRepost, setReportingRepost] = createSignal(false)
  const [moderating, setModerating] = createSignal(false)
  const editLeft = () => editTimeLeft(withEdit(p()), bridge.clients.did)
  /* An Umbrae repost someone else made: it can be reported on its own. */
  const umbraeRepost = () => {
    const r = hiddenRepostOf(props.repostUri)
    return r && r.reposter !== c.did ? r : undefined
  }
  const p = () => props.post
  const isAuthor = () => p().author.did === c.did
  const rootUri = () => (p().record.reply?.root?.uri as string | undefined) ?? p().uri
  const author = () => displayName(p().author)
  /* In a feed that takes feedback: Show more or less like this, sent to the feed. */
  const feedback = useFeedFeedback()
  const tellFeed = (event: 'app.bsky.feed.defs#requestMore' | 'app.bsky.feed.defs#requestLess') => {
    const f = feedback()
    if (!f) return
    void sendFeedback(bridge, f, {item: p().uri, event, feedContext: props.feedContext, reqId: props.reqId})
    showMessage('Feedback sent to feed operator')
  }
  const isReply = () => !!p().record.reply
  const isRootAuthor = () => authorOf(rootUri()) === c.did
  /*
   * A hidden post (Umbrae), or one in a hidden thread: nothing that would
   * make it public or send its address anywhere but prism (design §7.5).
   */
  const isHiddenPost = () => isHidden(p().uri) || isHidden(rootUri())
  const isPublic = () => !isPrivatePostUri(p().uri) && !isPrivatePostUri(rootUri()) && !isHiddenPost()
  const canHideReply = () => isPublic() && !isAuthor() && isRootAuthor() && isReply() && !settings.hiddenPosts.includes(p().uri)
  const quote = () => {
    const q = getMaybeDetachedQuoteEmbed({viewerDid: c.did, post: p() as never}) as {uri: string; isOwnedByViewer: boolean; isDetached: boolean} | undefined
    if (!q || !q.isOwnedByViewer || isPrivatePostUri(q.uri) || isPrivatePostUri(p().uri) || isHiddenPost()) return undefined
    return {...q, isDetached: detachedOverride(p().uri) ?? q.isDetached}
  }

  const toggleReplyHidden = () => {
    const hide = !isReplyHidden(p().uri)
    setHiddenLocally(p().uri, hide)
    void setReplyHidden(c.pdsClient, c.did, rootUri(), p().uri, hide).then(
      () => {
        forgetThread(rootUri())
        showMessage(hide ? 'Reply was successfully hidden' : 'Reply visibility updated')
      },
      (e) => {
        setHiddenLocally(p().uri, !hide)
        showError(e instanceof Error && /up to/.test(e.message) ? e.message : 'Updating reply visibility failed')
      },
    )
  }
  const toggleDetached = () => {
    const q = quote()
    if (!q) return
    const detach = !q.isDetached
    setDetachedLocally(p().uri, detach)
    void setQuoteDetached(c.pdsClient, c.did, q.uri, p().uri, detach).then(
      () => {
        forgetThread(rootUri())
        showMessage(detach ? 'Quote post was successfully detached' : 'Quote post was re-attached')
      },
      () => {
        setDetachedLocally(p().uri, undefined)
        showError('Updating quote attachment failed')
      },
    )
  }

  /* The column the post is in, for opening others right after it (none on the phone layout). */
  const box = useContext(ColumnBox)
  const inColumn = () => !!box && !phone()
  /* The people the post mentions, once each, as written (the author's own column has its own item). */
  const mentioned = () => {
    const seen = new Set<string>([p().author.did])
    const out: {did: string; text: string}[] = []
    for (const s of segments(p().record.text ?? '', p().record.facets)) {
      if (s.kind !== 'mention' || seen.has(s.did)) continue
      seen.add(s.did)
      out.push({did: s.did, text: s.text.trim()})
    }
    return out.slice(0, 8)
  }
  const columnItems = (): MenuItem[] =>
    inColumn()
      ? [
          {label: 'Open post in new column', onSelect: () => openPostNext(box!, p().uri)},
          {label: `Open @${p().author.handle} in new column`, onSelect: () => openRoute(profilePath(p().author.did), box)},
          ...mentioned().map((m): MenuItem => ({label: `Open ${m.text.startsWith('@') ? m.text : `@${m.text}`} in new column`, onSelect: () => openRoute(profilePath(m.did), box)})),
          'divider',
        ]
      : []

  const say = (done: string) => () => showMessage(done)
  /*
   * Umbrae pinned post (v0.10.3): one of your public posts, or one of your
   * Umbrae posts in your own spaces, on your Umbrae profile. Readers show it
   * only to people who may see the post. A group's or community's post names
   * that space to every app that reads the profile, so that one asks first.
   */
  const umbraePinned = () => hiddenProfile(c.did)?.pinnedPost?.uri === p().uri
  const inGroup = () => {
    const m = /^at:space\/[^/]+\/tools\.umbrae\.space\/([^/]+)\//.exec(p().uri)
    return !!m && m[1] !== 'followers'
  }
  const pinUmbrae = (pin: boolean) =>
    void setUmbraeProfileExtras({pinnedPost: pin ? {uri: p().uri, cid: p().cid} : null}).then(
      say(pin ? 'Pinned to your Umbrae profile' : 'Unpinned from your Umbrae profile'),
      fail,
    )
  const fail = (e: unknown) => showError(`There was an issue! ${e instanceof Error ? e.message : String(e)}`)
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(say('Copied to clipboard'), fail)

  /* Act as: this account's system accounts like or repost it as themselves (the shared code's, at the top). */
  const actAs = () => canActAsOthers(c.did) && !isHiddenPost()
  const extra = (): MenuItem[] => {
    const e = props.extra?.() ?? []
    return e.length ? [...e, 'divider'] : []
  }
  const items = (): MenuItem[] => [
    ...extra(),
    ...columnItems(),
    {needsAccount: true, label: 'Like as…', hidden: !actAs(), onSelect: () => openActAs({kind: 'like', post: {uri: p().uri, cid: p().cid}})},
    {needsAccount: true, label: 'Repost as…', hidden: !actAs(), onSelect: () => openActAs({kind: 'repost', post: {uri: p().uri, cid: p().cid}})},
    ...(actAs() ? (['divider'] as MenuItem[]) : []),
    {
      needsAccount: true,
      label: isPinned(p()) ? 'Unpin from profile' : 'Pin to your profile',
      hidden: !isAuthor() || isPrivatePostUri(p().uri) || isHiddenPost(),
      onSelect: () => void setPinned(c.pdsClient, p(), !isPinned(p())).then(say(isPinned(p()) ? 'Post pinned' : 'Post unpinned'), fail),
    },
    {
      needsAccount: true,
      label: umbraePinned() ? 'Unpin from Umbrae profile' : 'Pin to Umbrae profile',
      hidden: !isAuthor() || !umbraeAvailable() || !ownHiddenProfile() || isPrivatePostUri(p().uri) || (isHiddenPost() && !isHidden(p().uri)),
      onSelect: () => (umbraePinned() ? pinUmbrae(false) : inGroup() ? setConfirm('pinGroup') : pinUmbrae(true)),
    },
    /* Your own public post, once, within five minutes of posting (Bluesky's rules for edits). */
    {needsAccount: true, label: editLeft() > 0 ? `Edit post (${Math.ceil(editLeft() / 60000)} min left)` : 'Edit post', hidden: editLeft() <= 0 || !props.onEdit, onSelect: () => props.onEdit?.()},
    {
      label: 'Translate',
      hidden: !p().record.text,
      onSelect: () => window.open(getTranslatorLink(p().record.text, settings.languages.primaryLanguage, (p().record as {langs?: string[]}).langs?.[0]), '_blank', 'noopener'),
    },
    {label: 'Copy post text', hidden: !p().record.text, onSelect: () => copy(textWithFullLinks(p().record.text, p().record.facets))},
    {label: 'Copy link to post', hidden: isHiddenPost(), onSelect: () => copy(readableLink(toShareUrl(postPath(p().uri))))},
    'divider',
    {needsAccount: true, label: 'Show more like this', hidden: !feedback(), onSelect: () => tellFeed('app.bsky.feed.defs#requestMore')},
    {needsAccount: true, label: 'Show less like this', hidden: !feedback(), onSelect: () => tellFeed('app.bsky.feed.defs#requestLess')},
    {
      needsAccount: true,
      label: isThreadMuted(p(), rootUri()) ? 'Unmute thread' : 'Mute thread',
      hidden: isPrivateRead(rootUri()) || isHiddenPost(),
      onSelect: () => {
        const mute = !isThreadMuted(p(), rootUri())
        void setThreadMute(c.appviewClient, p(), rootUri(), mute).then(
          say(mute ? 'You will no longer receive notifications for this thread' : 'You will now receive notifications for this thread'),
          fail,
        )
      },
    },
    {needsAccount: true, label: 'Mute words & tags', onSelect: () => navigate('/moderation/muted-words')},
    /* For members of a labeler's team: moderate it straight through the moderation service (ModerateDialog). */
    {needsAccount: true, label: 'Moderate', hidden: !canModerate(), onSelect: () => setModerating(true)},
    {needsAccount: true, label: isReply() ? 'Hide reply for me' : 'Hide post for me', hidden: isAuthor() || settings.hiddenPosts.includes(p().uri), onSelect: () => setConfirm('hide')},
    /* Its undo: one you hid comes back. */
    {
      needsAccount: true,
      label: isReply() ? 'Unhide reply for me' : 'Unhide post for me',
      hidden: !settings.hiddenPosts.includes(p().uri),
      onSelect: () => {
        const uri = p().uri
        setSettings('hiddenPosts', (list) => list.filter((u) => u !== uri))
        showMessage(isReply() ? 'Reply unhidden' : 'Post unhidden')
      },
    },
    {
      needsAccount: true,
      label: isReplyHidden(p().uri) ? 'Show reply for everyone' : 'Hide reply for everyone',
      hidden: !canHideReply(),
      onSelect: () => (isReplyHidden(p().uri) ? toggleReplyHidden() : setConfirm('hideReply')),
    },
    {
      needsAccount: true,
      label: quote()?.isDetached ? 'Re-attach quote' : 'Detach quote',
      hidden: !quote(),
      onSelect: () => (quote()?.isDetached ? toggleDetached() : setConfirm('detach')),
    },
    'divider',
    ...relationItems(),
    /* An Umbrae post's report goes straight to cairn, only to labelers that can read it (ReportDialog). */
    {needsAccount: true, label: 'Report post', hidden: isAuthor(), danger: true, onSelect: () => setReporting(true)},
    {needsAccount: true, label: 'Report repost', hidden: !umbraeRepost(), danger: true, onSelect: () => setReportingRepost(true)},
    /* An Umbrae post's settings live in its group; Only me has none (no one else can reply or quote). */
    {needsAccount: true, label: 'Edit interaction settings', hidden: !isAuthor() || isPrivatePostUri(p().uri) || (isHiddenPost() && (!isHidden(p().uri) || inOnlyMe(p().uri) || !umbraeAvailable())), onSelect: () => setEditing(true)},
    {label: 'Copy at:// URI', hidden: isHiddenPost(), onSelect: () => copy(p().uri)},
    {needsAccount: true, label: 'Delete post', hidden: !isAuthor(), danger: true, onSelect: () => setConfirm('delete')},
  ]

  /*
   * Mute and block, both ways: Unmute and Unblock where you've muted or
   * blocked them (read with the changes you made this visit, so the menu
   * follows them). Through one of your Umbrae lists, undoing takes them off
   * that list; through a public list you subscribe to, the item opens the
   * list, the only place that can be undone.
   */
  type Rel = {muted?: boolean; mutedByList?: {uri?: string; name?: string}; blocking?: string; blockingByList?: {uri?: string; name?: string}}
  const rel = () => (withLiveViewer(p().author).viewer ?? {}) as Rel
  const listName = (l: {name?: string} | undefined) => (l?.name ? `“${l.name}”` : 'a list')
  const openList = (uri: string | undefined) => {
    const href = uri && listHref(uri)
    if (href) openRoute(href, box)
  }
  const unmuteFromList = (list: NonNullable<ReturnType<typeof hiddenListAtView>>) => {
    const did = p().author.did
    const before = rel()
    noteViewer(did, {muted: false, mutedByList: undefined})
    void setOnHiddenList(list, did, false).then(
      () => {
        say(`Unmuted: taken off ${list.list.name}`)()
      },
      (e) => {
        noteViewer(did, {muted: before.muted, mutedByList: before.mutedByList})
        fail(e)
      },
    )
  }
  const toggleMute = () => {
    const muted = !!rel().muted
    const did = p().author.did as DidString
    /* Their posts change at once, everywhere on screen; put back if it fails. */
    noteViewer(did, {muted: !muted})
    void withAccountMuteNoted(did, !muted, () => c.appviewClient.call(muted ? unmuteActor : muteActor, {actor: did})).then(say(muted ? 'Account unmuted' : 'Account muted'), (e) => {
      noteViewer(did, {muted})
      fail(e)
    })
  }
  const unblock = () => void unblockAccount(p().author.did, rel()).then((done) => say(done)(), fail)
  const relationItems = (): MenuItem[] => {
    if (isAuthor()) return []
    const r = rel()
    const out: MenuItem[] = []
    const hiddenMute = hiddenListAtView(r.mutedByList?.uri)
    if (!r.muted) out.push({needsAccount: true, label: 'Mute account', hidden: !!r.blocking, onSelect: toggleMute})
    else if (hiddenMute) out.push({needsAccount: true, label: 'Unmute account', onSelect: () => unmuteFromList(hiddenMute)})
    else if (r.mutedByList?.uri) out.push({needsAccount: true, label: `Muted through ${listName(r.mutedByList)}: open list`, onSelect: () => openList(r.mutedByList?.uri)})
    else out.push({needsAccount: true, label: 'Unmute account', onSelect: toggleMute})
    if (!r.blocking) out.push({needsAccount: true, label: 'Block account', danger: true, onSelect: () => setConfirm('block')})
    else if (unblockable(r)) out.push({needsAccount: true, label: 'Unblock account', onSelect: unblock})
    else if (r.blockingByList?.uri) out.push({needsAccount: true, label: `Blocked through ${listName(r.blockingByList)}: open list`, onSelect: () => openList(r.blockingByList?.uri)})
    return out
  }

  const act = () => {
    const what = confirm()
    setConfirm(undefined)
    if (what === 'delete') void removePost(c.pdsClient, p().uri).then(say('Post deleted'), () => showError('Failed to delete post, please try again'))
    if (what === 'hide') {
      setSettings('hiddenPosts', (list) => [...list, p().uri])
      /* Hidden again: no longer one you unhid. */
      setSettings('unhiddenPosts', (list) => list.filter((u) => u !== p().uri))
      showMessage('Post hidden')
    }
    if (what === 'hideReply') toggleReplyHidden()
    if (what === 'detach') toggleDetached()
    if (what === 'pinGroup') pinUmbrae(true)
    if (what === 'block') {
      const did = p().author.did
      /* Shown as blocked at once, everywhere their posts are on screen; put back if it fails. */
      noteViewer(did, {blocking: 'pending'})
      void c.pdsClient.call(blockActor, {did: did as DidString}).then(
        (res) => {
          noteViewer(did, {blocking: (res as {uri?: string} | undefined)?.uri ?? 'pending'})
          noteFiltersChanged()
          say('Account blocked')()
        },
        (e) => {
          noteViewer(did, {blocking: undefined})
          fail(e)
        },
      )
    }
  }
  const TEXT = {
    delete: {title: 'Delete this post?', body: 'If you remove this post, you won’t be able to recover it.', go: 'Delete'},
    hide: {title: isReply() ? 'Hide this reply?' : 'Hide this post?', body: 'This post will be hidden from feeds and threads. This cannot be undone.', go: 'Hide'},
    hideReply: {
      title: 'Hide this reply?',
      body: 'This reply will be sorted into a hidden section at the bottom of your thread and will mute notifications for subsequent replies - both for yourself and others.',
      go: 'Yes, hide',
    },
    detach: {title: 'Detach quote post?', body: 'This will remove your post from this quote post for all users, and replace it with a placeholder.', go: 'Yes, detach'},
    pinGroup: {
      title: 'Pin this post?',
      body: 'Only people who can see this post will see it on your Umbrae profile, but apps that read your profile will learn which group or community it’s from.',
      go: 'Pin',
    },
    block: {title: 'Block account?', body: 'Blocked accounts cannot reply in your threads, mention you, or otherwise interact with you.', go: 'Block'},
  }

  return (
    <>
      <Menu label="Open post options menu" items={items()} class="post-menu" floating contextOf={(el) => el.closest('.post')} />
      <Show when={confirm()}>
        {(w) => (
          <Dialog open onClose={() => setConfirm(undefined)} title={TEXT[w()].title} description={TEXT[w()].body}>
            <div class="dialog-actions">
              <button type="button" class="btn" onClick={() => setConfirm(undefined)}>
                Cancel
              </button>
              <button type="button" class={w() === 'pinGroup' ? 'btn primary' : 'btn danger'} onClick={act}>
                {TEXT[w()].go}
              </button>
            </div>
          </Dialog>
        )}
      </Show>
      <Show when={editing()}>
        <PostInteractionDialog post={p()} replyLocked={isReply()} onClose={() => setEditing(false)} />
      </Show>
      <Show when={reporting()}>
        <ReportDialog
          subject={{type: 'post', uri: p().uri as AtUriString, cid: p().cid, nsid: reportPostCollection(p().uri)}}
          label={`Report post by ${author()}`}
          open
          onClose={() => setReporting(false)}
        />
      </Show>
      <Show when={moderating()}>
        <ModerateDialog target={{uri: p().uri, cid: p().cid}} label={`Moderate post by ${author()}`} onClose={() => setModerating(false)} />
      </Show>
      <Show when={reportingRepost() && umbraeRepost()}>
        {(r) => (
          <ReportDialog
            subject={{type: 'post', uri: r().uri as AtUriString, cid: '', nsid: reportPostCollection(r().uri)}}
            label={`Report repost by ${props.repostedBy ? displayName(props.repostedBy as never) : 'this account'}`}
            open
            onClose={() => setReportingRepost(false)}
          />
        )}
      </Show>
    </>
  )
}

/**
 * A post's interaction settings: who can reply (a thread's root
 * only; a reply follows its thread) and whether quotes are allowed, read
 * from the post's own gates and saved over them.
 */
function PostInteractionDialog(props: {post: PostView; replyLocked: boolean; onClose: () => void}) {
  const {bridge} = useApp()
  const c = bridge.clients
  const [reply, setReply] = createSignal<ReplyChoice>({mode: 'everybody', some: []})
  const [quotes, setQuotes] = createSignal(true)
  const [ready, setReady] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const hidden = isHidden(props.post.uri)
  void (hidden ? readHiddenInteraction(c.pdsClient, c.did, props.post.uri) : readInteraction(c.pdsClient, props.post.uri)).then(
    (r) => {
      setReply(replyChoice(r.allow))
      setQuotes(r.quotes)
      setReady(true)
    },
    () => setError('Couldn’t load this post’s settings.'),
  )
  const save = () => {
    setSaving(true)
    setError(undefined)
    const allow = props.replyLocked ? undefined : allowFrom(hidden ? keepListsWhere(reply(), isHiddenListViewUri) : reply())
    void (hidden ? writeHiddenInteraction(c.pdsClient, props.post.uri, allow, quotes()) : writeInteraction(c.pdsClient, c.did, props.post.uri, allow, quotes())).then(
      () => {
        forgetThread(props.post.uri)
        props.onClose()
      },
      (e) => {
        setSaving(false)
        setError(hidden && e instanceof Error && e.name === 'HiddenGateError' ? e.message : 'There was an issue. Please check your internet connection and try again.')
      },
    )
  }
  return (
    <Dialog open onClose={props.onClose} title="Post interaction settings">
      <Show when={ready()} fallback={<p class="muted">{error() ?? 'Loading…'}</p>}>
        <InteractionForm
          reply={reply()}
          onReply={setReply}
          quotes={quotes()}
          onQuotes={setQuotes}
          replyLocked={props.replyLocked}
          lists={hidden ? hiddenLists().filter((l) => l.list.purpose === 'curate' || l.list.purpose === 'reference').map((l) => ({uri: hiddenListViewUri(l), name: l.list.name})) : undefined}
        />
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="dialog-actions">
          <button type="button" class="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="button" class="btn primary" disabled={saving()} onClick={save}>
            {saving() ? 'Saving…' : 'Save'}
          </button>
        </div>
      </Show>
    </Dialog>
  )
}

/** Whether an Umbrae post is in Only me (its group key is `self`): `at:space/<did>/<type>/self/…`. */
function inOnlyMe(uri: string): boolean {
  return uri.startsWith('at:space/') && uri.split('/')[3] === 'self'
}

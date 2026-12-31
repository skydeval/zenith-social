# Zenith Social

Zenith Social is a web client for Bluesky and the wider AT Protocol, built
from the ground up as a deck.

Most Bluesky clients are versions of Bluesky's own app, so they share its
layout: one timeline down the middle of the screen. Zenith Social is built around
columns instead. Home, a custom feed, notifications, a thread, someone's
profile and a draft can all sit side by side, and every new thing you open
gets a column of its own beside the one you were reading. On a phone, the
same app becomes a phone layout with tabs.

It's live at [atzenith.social](https://atzenith.social).

## Quick and steady

Zenith Social is written in [SolidJS](https://www.solidjs.com/), which changes only
the parts of the page that need to change. A new like doesn't redraw a
timeline. Typing doesn't make the page stutter, and columns don't jump while
you read. It's built to feel instant: likes, reposts and follows show the
moment you press them, and the posts you're likely to open next are fetched
ahead of time.

## What stands out

- **A real deck.** Resizable columns, pinned columns, columns that slide in
  and out, and a menu column for your feeds. Liked by, quotes, threads and
  profiles open beside what you were reading, not in place of it.
- **Thread Lens.** Shows the conversation around posts from people you've
  blocked or who've blocked you, and around deleted posts, so a thread
  doesn't simply break off.
- **kryphocron and Umbrae posts.** Reads and writes kryphocron posts, and
  Umbrae posts where your server supports Umbrae, beside public ones.
- **Your choice of AppView.** Pick which AppView Zenith Social reads from,
  in Settings › Zenith › AppViews.
- **Backdrops and themes.** Gradient backdrops with their own colours, a
  seasonal backdrop, a fine grain, your own custom backdrop, and buttons and
  badges that can take on its colours, in light, dim and dark.
- **Label colours.** Each labeler's labels get their own colour and look, so
  you can tell at a glance who labelled a post.
- **Hover cards everywhere.** Point at any name or avatar for the profile,
  pronouns, "Follows you", and which way a block goes.
- **Video done properly.** Captions, loop, volume, save, and a pop-out player
  that keeps playing while you scroll.
- **A composer that shows formatting.** Bold, italic, strikethrough and code
  as you type, up to ten pictures in a gallery or carousel, a GIF picker,
  emoji, alt text in one panel, and threads of several posts.
- **Pronouns and plural systems.** Pronoun sets on profiles and posts, and
  fronters shown on what a system posts.
- **Link cards that look right.** Zenith Social links shared in Discord and other
  chat apps unfurl with the post, picture or profile.
- **Accessible throughout.** Full keyboard use, screen reader support,
  reduced motion, larger text and higher contrast, built to WCAG Level AA.

And everything you'd expect: home, feeds, lists, threads, profiles, search,
notifications, chat, drafts, labels and content warnings, mutes, blocks,
reports, and several accounts at once.

## Docs

Design notes are in [docs/design](docs/design/README.md). Changes are listed in
[CHANGELOG.md](CHANGELOG.md).

## How it's built

Zenith Social is designed, directed and maintained by skydeval, with AI
coding agents writing most of the code. The type check and test suite
run before each release.

## License

Zenith Social is licensed under the [Apache License 2.0](LICENSE). The name is covered
separately; see [TRADEMARKS.md](TRADEMARKS.md). Files from other projects keep
their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

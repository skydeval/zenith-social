# Changelog

All notable changes to Zenith Social are listed here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and Zenith Social uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.145] - 2027-01-01

### Fixed

- The post alerts box in the Umbrae and Kryphocron tabs opens a list of those post alerts, not the public ones.

## [0.3.144] - 2027-01-01

### Fixed

- Notifications and feeds no longer leave a blank gap after a quick scroll.

## [0.3.143] - 2027-01-01

### Changed

- A profile's bell also covers their Umbrae posts and replies.

## [0.3.142] - 2027-01-01

### Changed

- A profile's bell has one Posts box and one Replies box, and each covers their kryphocron posts too.

## [0.3.140] - 2026-12-31

### Fixed

- Phones and tablets keep their own theme, backdrop and text at every size and either way up, and computers keep theirs, even in a narrow window.

## [0.3.139] - 2026-12-31

### Fixed

- A phone turned on its side keeps the phone's theme, backdrop and text, instead of switching to the ones set for wider screens.

## [0.3.138] - 2026-12-31

### Fixed

- A YouTube video (or other player) in a quoted post shows its picture across the whole player, not as a small square in its corner; a GIF in a quoted post plays and pauses from anywhere on it, with its badges in their corners.
- Notifications no longer skip days: when the newest ones don't reach back to what was shown last time, the ones in between are read straight away, so post alerts box by two days again instead of one box sitting on top of week-old notifications.

## [0.3.137] - 2026-12-31

### Fixed

- A kryphocron post opened right after you send it (View on the "Your post was sent" notice, or its link) shows at once, instead of saying Loading for up to two minutes.

## [0.3.136] - 2026-12-31

### Fixed

- GIFs picked from the GIF search now show a GIF badge in the corner, as uploaded GIFs do, with a play mark while paused. Their ALT button moves to the other corner.

## [0.3.135] - 2026-12-30

### Fixed

- In a thread you're writing, the alt text box for an image in the second
  post or later has a Done button to close it, as the first post's does.
  Ctrl or Cmd + Enter closes it too.

## [0.3.133] - 2026-12-29

### Fixed

- A quoted post from an account that hides from signed-out readers no
  longer shows as deleted where Zenith Social read the outer post signed
  out. The quote is looked up with your account and shown if you can see
  it.

## [0.3.131] - 2026-12-29

### Fixed

- A video you started or turned the sound on for is no longer muted and
  started again when it slips partly out of view, or when the page shifts
  under it (a thread taking in new replies). It pauses only once it's been
  scrolled away for a moment, and goes on with its sound as you left it
  when it's back.

## [0.3.130] - 2026-12-28

### Fixed

- In a chat, the pictures of a shared post no longer scroll over the box
  you write in.

## [0.3.129] - 2026-12-27

### Fixed

- Post alerts in All go into one box again: every new post from the last
  two days sits in a single box at the place of the newest, instead of a
  new box every few minutes with the same people in several. A box with
  one post says "New post".

## [0.3.128] - 2026-12-27

### Changed

- Closing a column on the right half of the screen slides the columns
  after it in from the right, as before. Closing one on the left half
  moves the deck left so the column before it comes into view.

## [0.3.127] - 2026-12-27

### Fixed

- A post's ⋯ menu, and the other menus inside a column, open over the
  page instead of inside the column, so a long menu no longer gives the
  column (or itself) a scroll bar.

## [0.3.126] - 2026-12-27

### Fixed

- In a thread, posts Thread Lens fills in from accounts that block you
  show their picture and name, not just a handle and a letter.

## [0.3.125] - 2026-12-27

### Fixed

- Post alerts in All stay together in one box for five minutes again;
  likes and replies coming in between no longer split them into a box
  per post.
- A name written right to left no longer scrambles the rest of its
  notification line.

## [0.3.124] - 2026-12-26

### Added

- Hashtag feeds. On a hashtag's column, choose Pin as a feed from its
  menu (or right-click its title) and the hashtag joins your feeds in the
  menu, opening on the tab you pinned it from (Top or Latest). It's yours
  alone, saved with your account, so it's there on every device you sign
  in on. Unpin it from the same menu or by right-clicking it in Feeds.

### Changed

- Post alerts in All start a new box once a box is five minutes old or
  something else has come in above it, instead of adding to the old one.

### Fixed

- Unmuting a hashtag straight after muting it now works.

## [0.3.123] - 2026-12-26

### Changed

- Closing a column moves the deck left by one column, so the column
  before it comes into view instead of leaving the view where it was.

## [0.3.122] - 2026-12-26

### Fixed

- Opening Post alerts could slow the page right down, or make the browser
  warn that it was slowing it down. The posts are now put in a few at a
  time as you scroll.

## [0.3.121] - 2026-12-26

### Changed

- You're no longer asked to sign in again every two weeks. Signing in now
  lasts much longer, and you stay signed in for as long as you keep using
  Zenith Social. Nothing to do: you'll pick it up the next time your
  sign-in renews.

## [0.3.112–0.3.120] - 2026-12-26

### Added

- Post alerts in one box. In Notifications' All, new posts from accounts
  you get alerts for are gathered into a single box saying who posted,
  instead of each post standing as its own notification. Tap the box to
  see every post alert, in a column of its own on the desktop.

### Changed

- Notifications' tabs stay at the top while you scroll the list.

### Fixed

- Rows could still vanish from Notifications: when a new like came in on
  a post you'd already seen likes of, the row you'd read was folded into a
  new one at the top. Now a row keeps its place and everyone it showed,
  and new likes come in as a row of their own.
- In the composer, italic text with its marks right after it (like
  `*this*`) could wrap differently from what you typed, so the cursor
  showed away from the text.
- Some videos wouldn't play and showed a length of over 26 hours. They
  play now, with their real length.
- In search suggestions, muted accounts' pictures were blurred like
  blocked ones. Only blocked accounts are blurred now; muted ones keep
  their Muted tag.
- In a thread, the line from the main post down to a reply was paler
  than the other thread lines.
- In feeds, when a reply was hidden by a muted word, the post it answered
  stayed with its thread line running on into the next, unrelated post.
  The post it answered is now hidden along with it.

## [0.3.108–0.3.111] - 2026-12-25

### Changed

- Video controls are shorter: Loop and Pop out moved to the video's menu
  (and the L and P keys), so the bar fits on a phone. On a touch screen
  the bar goes half a second after your last touch while the video plays,
  so it doesn't cover the picture or its subtitles, and stays up while
  it's paused. Touching the speaker opens the volume slider, which goes
  as soon as you let go of it.
- On phones, videos don't pop out when scrolled away unless you turn it
  on in Settings. Phones and larger screens each keep their own setting.

### Fixed

- Likes could still go missing from Notifications' All: with lots of
  likes coming in, its first page held only the latest hour of them
  beside days of other notifications, and the likes in between turned up
  later out of sight. All now runs in time order from page to page.
- Notifications could freeze the page for minutes when switching back to
  All after it had been open a while. A tab now builds its first rows at
  once and the rest as you scroll down to them.

## [0.3.104–0.3.107] - 2026-12-24

### Changed

- Notifications' tabs open at once: each is read ahead and kept up to
  date while Notifications is open, and comes back as you left it.

### Fixed

- Likes could be missing from Notifications' All and show only under
  Likes. All is now every tab's notifications put together, and a
  notification it has shown stays there, through refreshes, tab switches
  and reloads, instead of the list jumping back to an older copy.
- Follow-backs that Bluesky sends as their own kind show in Notifications.
- On the desktop, Notifications' "Show N new" button was squashed flat,
  its words spilling out of it.

## [0.3.96–0.3.103] - 2026-12-23

### Fixed

- Search's People results find an account you block or mute when you
  type its whole handle or DID. In the search box's list, such an
  account (or one that blocks you) is blurred and marked Blocked,
  Blocks you or Muted.
- A thread's own posts show their 1/N numbers again, and an opened post
  is joined by a line to its author's next post in the thread, or to its
  only reply, in the threaded view too, whose branch lines now match the
  thread line.
- The share and ⋯ buttons under a post sat slightly out of line with the
  others.
- Moderation lists in Settings shows the lists you subscribe to (muting
  or blocking), not only the ones you made.
- On a phone, Back closes a picture or a full-screen video instead of
  leaving the page under it.
- Replies show that they're replies everywhere. In search results, quotes
  and saved posts, and when the post they answer was already shown higher
  up a feed, they say who they're replying to, or that the post they
  answer isn't available.

## [0.3.92–0.3.94] - 2026-12-21

### Fixed

- Editing a post with pictures, a video or a link card failed to save.
- Signing in could leave out Umbrae when the first check of your
  server got no answer. It now tries again.
- Replies no longer get your default "who can reply" setting written
  onto them, which only a thread's first post can have. Replies that
  got one before no longer show the "Only users … can reply" line.

## [0.3.89–0.3.90] - 2026-12-20

### Added

- Hashtags have a menu: right-click one in a post (or long-press on a
  phone) to see its posts, see its posts by that user, post with it,
  copy it, or mute it. The hashtag page's ⋯ menu has the same options.

### Fixed

- Saving a draft works again when the post has a reply setting chosen.
- Refreshing a post, by its column's refresh button or by pulling down
  on a phone, brings in new like, repost and reply counts. A profile's
  refresh button reads its header again too, with its follower counts.

## [0.3.64] - 2026-12-16

### Fixed

- A video's controls go away as soon as you let go of the volume slider,
  instead of staying up until you clicked somewhere else.

## [0.3.50–0.3.61] - 2026-12-15

### Added

- Poll notifications: when your poll gets votes, when a poll you made or
  voted on is ending within the hour, and when it has ended. Votes are
  never shown with who cast them.
- Thread and post columns have a refresh button, like feed columns, to
  load new replies straight away.
- A link to a post with a poll shows the poll in its preview in Discord
  and other chat apps: the results when everyone can see them, otherwise
  the choices and when the results show.
- A poll can have a question when you make it, not only when you edit
  it, with its choices labelled below.
- Every account can vote on polls. With spaces, your vote is kept
  private in your account's spaces. Without spaces, it goes in your
  account for anyone to see, and the poll says so before you vote; once
  your account gets spaces, Zenith Social moves those votes there. Polls
  in kryphocron and Umbrae posts need spaces to vote.

### Changed

- Editing posts needs an account at least a week old, as on Bluesky.

### Fixed

- Editing a post keeps its links, mentions and tags, which Bluesky needs to
  accept the edit. Adding a new one, or taking one out, now says so before
  saving, instead of the edit quietly not showing on Bluesky.
- An account verified by both Bluesky and Horizon shows both badges,
  instead of only Horizon's.
- In a thread, the first post's poll and picture layout sit under the
  first post, instead of after the whole thread.

## [0.3.42–0.3.47] - 2026-12-14

### Added

- Polls. The poll button in the composer adds one to a post: up to six
  choices, one answer or several, how long it runs, and who sees the
  results (after voting, after it ends, only you, or everyone at any
  time). A poll can go on any post of a thread, on a reply or a quote
  post, and on kryphocron and Umbrae posts. Votes are private: no one
  sees who voted for what. Voting needs Umbrae on (Settings › Zenith),
  which is what keeps your vote private. The poll's author can edit it or
  end it early.
  Apps without polls show the post as a plain post.

### Changed

- Toasts are quick and have no close button. "Your post was sent" with
  View shows for two seconds, and errors for one. Confirmations of
  things you can already see, like blocking someone or copying a link,
  no longer show a toast at all (screen readers still hear them).
- A link preview for a suspended account's post or profile now just says
  who suspended the account.
- When a link preview shows a post or profile from an account that
  Bluesky or its host has suspended, the preview now says so first.

### Fixed

- Changing your password in Settings › Account works again. Asking for
  the code failed with "DPoP requests cannot be proxied" for accounts on
  Bluesky's servers.
- A link to a post or profile that Bluesky has taken down, but that
  Zenith Social still shows, gets its preview in Discord and other chat
  apps again, instead of "This post may have been deleted".

## [0.3.39–0.3.41] - 2026-12-13

### Added

- Reveal (Moderation) has two ways to use it, in Settings › Moderation
  and a thread's menu. Full works as before: threads show as though there
  were no blocks. Buttons keeps blocked posts as placeholders, so you can
  see where a block is, each with its own Reveal (Moderation) button to
  show that one post, read-only. One or the other can be on at a time.
- "Open a new column?" next to Post. Left unticked, as it starts, the
  composer closes once you post and everything stays where it is, with
  "Your post was sent" and View; a reply shows in the thread it answers.
  Tick it to open your post in a new column, as before. Your choice is
  remembered on this device.
- While writing a thread you can add a post anywhere: the + under each
  post adds a new one straight after it. Each post shows where it sits
  in the thread (2/5).

### Changed

- The format and media buttons sit under the post you're writing, and
  that post's text is larger than the rest of the thread. The buttons
  are closer together, so they fit on one row.
- The first post's character count sits under it, like the other posts'.
- "Remove post" is now "Delete". Deleting a post with something in it
  asks first, and says the rest of the thread stays.

## [0.3.26–0.3.38] - 2026-12-12

### Added

- When someone blocks you through block lists they subscribe to, their
  profile lists which lists, each linking to the list. A blocked post of
  theirs in a thread says "Post from someone who blocks you through
  lists", with Show to see them.
- Settings › Zenith › Posts: "Show when accounts joined" turns the
  built-in "Joined" label on profiles and posts on or off. It's on unless
  you turn it off.
- Scroll grabbers: small marks in your accent colour at the top and bottom
  of the gap between two columns (and between the menu and the first
  column). They show the safe place to grab and drag the columns sideways
  without picking up a column.
- In "Reposted by", the reposter's name shows their hover card when you
  point at it.

### Changed

- The "Show when accounts joined" setting's description is shorter.

### Fixed

- In dialogs with a list of accounts or lists, the outline around the
  item you're on is no longer cut off at the edge.
- A post's column shows its author's handle instead of "Post by
  @handle.invalid" when Bluesky couldn't confirm the handle.
- Emoji in Favorites look the same as in their own category, in the
  picker's emoji style and at full size.
- An emoji added to Favorites keeps the skin tone you chose, and shows at
  the same size as the rest of the picker.
- A covered quote's label ("Covered: Muted account") stays the same size
  after you press Show.
- Editing a picture's alt text in the middle no longer sends the cursor to
  the end after each letter.
- Deselecting every member to post as the account alone now also clears
  who's fronting, so the next post no longer picks the last member again.
- Blocking someone in Umbrae now says what the block covers: your Umbrae
  posts, groups and profile. It no longer says they can't reply to you or
  mention you, since an Umbrae block doesn't reach your public posts on
  Bluesky (Zenith Social still hides those from you).
- The moderation shield no longer shows a dot for old answers to Umbrae
  reports. Opening your reports on one device now clears it everywhere,
  including on your other devices.

## [0.3.23–0.3.25] - 2026-12-11

### Added

- A profile shows "Block list excepted" when that account subscribes to a
  block list you're on but follows you, so the list doesn't apply to you.
  Press it to see the lists.

### Changed

- The moderation shield shows a dot, not a number, when something in your
  moderation inbox is new.
- When something goes wrong drawing Zenith Social, the notice offers Switch
  account (with more than one account signed in) beside Reload, and says
  where it broke in Firefox too.

### Fixed

- Following someone now cancels a block list's block on them, as on
  Bluesky, so their posts show in your threads again.
- A blocked post in a thread says who blocked whom. A post hidden because
  of a block between other people in the thread no longer says the
  account blocked you.
- The moderation shield's dot shows when a moderator answers your report
  without resolving it (acknowledging, commenting or escalating it), and
  when a moderator answers your report in an Umbrae group.
- Closing a column while its feed was still loading could stop the whole
  page with "Something went wrong"; it closes as it should.
- A column that swaps one feed for another (a profile's tabs) keeps its
  refresh button.

## [0.3.21–0.3.22] - 2026-12-10

### Added

- The search box in the top bar goes straight to a post: type its author's
  handle and the post's ID, or paste a link to it, and "Go to post" is the
  first choice.

### Changed

- The filters in Notifications stay on one line and scroll sideways when the
  column is too narrow for them, by swiping, dragging or the scroll wheel.
- Going to a post from Search finds it faster.

## [0.3.17–0.3.20] - 2026-12-09

### Added

- A pinned post shows a pushpin in its top-right corner.

### Changed

- A profile's picture grows and shrinks with its column, as the banner does.
- A profile's picture sits inside its banner's bottom-left corner, larger,
  with the name starting right below the banner. The buttons share the name's
  row and move under it together in a narrow column.
- Profile pictures everywhere are squares with barely rounded corners.
- Thread lines are easier to see on light themes.
- Your follows take priority over block and mute lists you subscribe to:
  a list never blocks or mutes someone you follow. Blocking or muting that
  person yourself still applies.

### Fixed

- A column's menu is no longer covered by the column's own tabs.
- A post written as members of your plural system names them again. The
  members chosen in the composer were dropped as it closed, so the post went
  out as the account alone and the front didn't change.
- Videos loop from the start again; they stopped at the end.
- A new chat message counts as unread while the chat is open in a window
  you've left, and the tab's title counts unread chat messages too.
- A link card keeps its picture when that site's player is turned off in
  External media (a YouTube link showed no thumbnail).
- A profile's tabs scroll sideways with a mouse: drag them, or use the
  wheel over them, so every tab can be reached in a narrow column.

## [0.3.10–0.3.16] - 2026-12-08

### Added

- A label on your own account or one of your own posts can be appealed
  from its details: say why you think it was applied in error, and the
  appeal goes to the labeler that gave it.

### Changed

- A block between you and a thread's original poster no longer stops you
  replying to someone else further down that thread. Replying to someone
  you've blocked, or who has blocked you, still isn't possible.
- A post's actions stay on one line. When big counts or a narrow column
  leave no room, the numbers get a little smaller; if that's still not
  enough, Save and then Share move into the post's ⋯ menu.
- On a phone, Share is in the post's ⋯ menu.
- The opened post's text is the same size as every other post's.
- Hashtags in posts are the same size as the text around them, with a
  squarer highlight and no underline until you hover. A hashtag that
  doesn't fit at the end of a line moves to the next line whole.

### Fixed

- On a phone, selecting text in a text box by double-tapping a word or
  pressing and dragging keeps the selection and the keyboard. Text boxes on
  a phone are the phone's own: its cut, copy and paste bar, never
  Zenith Social's style menu (that's the Aa button).
- On a hidden post, Show sits beside Unhide post.
- After you reply with a thread of several posts, every one of them shows
  in its place in the thread, not only the last.
- Menus opened from a post stay inside the column, clear of its scroll
  bar.
- Right-clicking a picture in the image viewer no longer moves it.
- For moderators using Reveal (Moderation): your own posts, and posts too
  new to have been read yet, are no longer read-only.

## [0.3.4–0.3.9] - 2026-12-07

### Added

- Notifications has a Likes pill, in Public and Kryphocron.
- Search opens a post by its author and record key: type `handle/rkey`
  (or `@handle rkey`), an `at://` address or a post link, and press
  Enter.
- Every post in a thread you're writing can have its own pictures or GIF,
  each with its alt text.
- Edit profile, for your profile and your Umbrae profile: frame a new
  banner or picture right where it shows, by dragging it, scrolling or
  pinching to zoom, or with the arrow keys and + and -. Drop an image file
  on either to use it, or press the empty space to choose one. Your name,
  pronouns and bio show under them as they'll look, as you type.

### Fixed

- A column's scroll bar and the edge you drag to resize it no longer
  overlap: the edge has its own strip beside the scroll bar.
- In Chrome, Edge and Safari, the scroll bars in columns and the menu stay
  full width and can be grabbed where they're drawn, even on systems whose
  own scroll bars are thin overlays.
- In a thread you're writing, the toolbar works on the post you're in:
  pictures, GIFs, emoji, spoilers and text styles go there, not into the
  first post. Every post shows its own character ring.
- Your Umbrae profile's picture and banner show again when you open Edit
  profile later. They were saved, but weren't shown.
- With Reveal (Moderation) on, posts by others that a blocked account
  reposted can be liked, reposted and replied to as usual.
- Labels shown as colour alone keep their size when they wrap onto a
  second line, and screen readers say what they are.
- On a phone, Home always takes you to the Following feed itself, even
  with something open on it. Back still steps back the way you came.
- With Reveal (Moderation) on, a thread is read as soon as you press or
  hover its post, so it opens at once.
- After you reply to a kryphocron post, the post you answered shows above
  your reply straight away, instead of reading as deleted for a moment.
- With Reveal (Moderation) on, a post hidden by a block between two other
  people in a thread shows too.
- On a phone, tapping someone in the search suggestions opens them, not
  whoever was listed underneath.
- On a phone, going to Search, Chats or your profile from another tab
  shows that page itself, not something left open on it earlier, so Back
  goes where you came from.

## [0.2.44–0.3.3] - 2026-12-06

### Added

- Links to IMDb titles and people get a card: the poster or photo, the
  name and year, what it is and who's in it. Zenith Social shows the poster
  upright, like a DVD case.
- **Moderate, with Cairn-Mod.** For members of a labeler's team on
  Cairn-Mod, Moderate in a post's or an account's menu shows what that
  labeler holds on it (labels in force, its status, open reports and the
  latest events) and takes the actions your role allows there, sent
  straight to Cairn-Mod.
- **Reveal (Moderation), with Cairn-Mod.** For moderators who hold
  Cairn-Mod's reveal role, to moderate without going around a block another
  way:
  - A blocked profile offers Reveal (Moderation), which shows it in full,
    with every tab. Obscure folds it back.
  - A switch in a thread's menu and in Settings › Moderation shows threads,
    profiles and quoted posts as though there were no blocks. It stays on
    until you turn it off, and flips in place.
  - Posts shown this way are read-only.
- **Edit your posts.** For five minutes after posting, Edit post in a
  post's menu changes its text, its pictures' descriptions and its
  language, right where the post is. An edited post says so, and pressing
  Edited shows the earlier version.

### Fixed

- Links written without `https://` (like `www.example.com`) get their card
  too.
- A reply you just sent replaces its stand-in as soon as the thread has it.
- In chat, people whose accounts are blocked, deactivated or deleted show
  their name again instead of `missing.invalid`, wherever it can still be
  found.
- The ALT badge on an attached picture or GIF stays plain once it has a
  description.
- A profile's hover card opens almost at once, and at once for someone you
  looked at a moment ago.
- Every post in a thread you're writing gets its own link card. A card
  stays until you remove it with its ✕, even if the link is taken out of
  the text.
- Removing a post from a thread you're writing asks first, when it has
  something in it.
- A single picture in a post shows whole, at its own shape, instead of
  being cut to a fixed height.
- Pasting a link to a post into the composer shows the post it quotes, as
  Quote does. Quoted posts in the composer show in full, with their date.
- On a touch screen, holding down to select text in a text box brings up
  the device's own cut, copy and paste.

## [0.2.23–0.2.24] - 2026-12-04

### Added

- **Zenith Amp, a music player.** Make playlists from YouTube, YouTube
  Music, SoundCloud, Mixcloud, Vimeo, Bandcamp, Internet Archive items and
  links to audio files. Paste a whole YouTube or SoundCloud playlist to add
  it in one go.
  - Play, pause, stop, previous and next, repeat one song or the whole list,
    and volume with mute.
  - As many playlists as you like: reorder songs, remove them, and delete
    lists.
  - Videos play right in the player. Put the video above or below your
    playlists, in a column of its own, or open it as a page on a phone.
  - Put the player in the top bar (and slide it along), in its own window
    you can drag anywhere, or at the top or bottom of the left menu.
  - Collapse it to just its main buttons, and open your playlists in a column
    of their own.
  - Settings › Zenith › Music player turns it off, or keeps it collapsed. Long
    song titles scroll by, and Accessibility can turn that off.
  - Your playlists are kept in your account's space, or, without one, in this
    browser for 30 days from your last visit.

### Fixed

- Zenith Social links in Discord and other chat apps show a post's pictures
  when it has more than four. A post that quotes one with pictures or a link,
  and has none of its own, shows the quoted post's pictures or the link's
  picture, and a quoted link's title and site.

## [0.2.19–0.2.21] - 2026-12-03

### Added

- Share as image, in a post's share menu: the post drawn as a picture,
  light or dark, to save, copy or share. A reply can carry the post it
  answers, and a quote the quoted post. Your own posts can always be
  shared this way.
- New chat's search finds your group chats by name.
- Settings › Zenith › Posts: show view counts on your own posts, beside
  the date when you open one. Off unless you turn it on.
- The moderation inbox says what became of a reported account or post,
  and shows a removed post's words as reported.
- Page dots in the image viewer, to go straight to an image.
- Unhide post on a hidden post's cover: it stays shown for good, whether
  you hid it or a muted word, label or other rule did (not over a block).
  Hiding it again from the post menu undoes it.

### Changed

- Zenith is now called Zenith Social everywhere: on screens, in page titles,
  at sign-in and in link cards. Settings › Zenith has a new address;
  the old one still opens it.
- Home opens Following, or brings its column to the front. On a phone it
  shows Following on the Home tab.
- Long feeds and notifications stay light however far you scroll.
- Videos start sooner, with a lighter player.
- Zoomed images in the viewer are drawn sharp.
- Quick reactions in chats are now 😂 and 😭 in place of 😆 and 😢.
- Muting or blocking an account changes what's on screen at once: their
  posts leave feeds and are covered in threads, without columns reloading.

### Fixed

- Share as image on a reply to a kryphocron post brings the post it answers
  again.
- Copy image and Share image in the image viewer work for Bluesky
  pictures.
- The last post in a thread no longer jumps to the bottom of its column.
- The Update in lists dialog no longer loses its backdrop and slips under
  the profile when you add or remove someone. No dialog does that now.

## [0.2.14–0.2.18] - 2026-12-02

### Added

- Community invitations arrive as notifications, with Join and Decline,
  and show what became of them afterwards.
- Moderators can withdraw an invitation that hasn't been answered yet,
  from the community's Members › Invited list.
- When inviting someone, a moderator can choose to show their name on the
  invitation. It's off unless they turn it on.
- A listed invite-only community offers Request an invite.
- Liked by and Reposted by mark the people who follow you.
- Settings › Zenith, with switches for what opens in a new column: your
  replies, what notifications open, posts from feeds, posts from trending,
  and chats. Each is on by default, as before. Turned off, it opens in the
  column you're in, and Back returns; a sent reply's column closes and
  you're taken to your reply in the thread. They follow your account to
  your other devices.
- Umbrae and AppViews settings now live under Settings › Zenith.

### Changed

- Opening a community follows how it takes members: Join for open ones,
  Ask to join for those by request, Request an invite for listed
  invite-only ones. An unlisted invite-only community shows as not found
  to anyone who isn't invited.
- A reply to a public post can't be an Umbrae post. Quote it into Umbrae
  instead, from Who can see.
- In a community where you can read but not post, the reply button is off
  and says why.
- Threads no longer show "N more replies" under a reply; its reply count
  says it.
- The report dialog is a set of numbered steps: a category, a reason, the
  moderation service, then send. Each choice stays on screen with a button
  to change it, and details open from a link with a character count.
- Reports to moderation services that take them directly, including
  reports on Umbrae and kryphocron posts, can carry up to 20,000
  characters of details. Other services keep the usual 2,000.

### Fixed

- A chat opened inside a column (and on phones) loads instead of showing
  an error.
- A report the moderation service can't take (for example on a post that
  has since been deleted) now says so, instead of asking you to shorten
  your details.
- Moving through a dialog with the keyboard no longer scrolls the columns
  behind it.
- Settings › Umbrae no longer says your server doesn't support Umbrae when
  it does but hasn't published your account's spaces key yet. It now offers
  Set up spaces, which opens a separate page
  (spaces-setup.atzenith.social) that adds the key, and Check again for
  when it's done.

## [0.2.1–0.2.13] - 2026-12-01

### Changed

- Umbrae communities can be shared by link: Copy link on a community's page.
  Opened signed out, the link offers sign-in and comes back to the community.
- Where the server opens Umbrae to everyone, anyone signed in can see and
  join its open communities.

### Fixed

- A video that popped out when you scrolled away stops when you close its
  floating window, instead of playing on until you scroll back to it.
- A quoted post that exists is no longer shown as deleted in some threads.
- Umbrae threads left open no longer say they aren't available after a
  reload; they're looked for again until your groups are back.
- A reply you send shows in its thread within a few seconds, Umbrae
  replies included, instead of up to ten.
- An Umbrae post that can't be reached for a moment says so and tries
  again, instead of saying it was deleted.
- An Umbrae post already on your screen, or just sent, opens at once in a
  new column while the server catches up, instead of saying it was deleted.
- An Umbrae post or reply you just sent opens at once instead of saying it
  was deleted, including one sent as another account in your system.
- Following someone through Umbrae lifts block lists and mute lists for
  them too, Bluesky lists included.
- A block list no longer blocks someone you follow anywhere in Zenith Social, and
  someone else's block list no longer blocks you from them while they follow
  you. Blocking one person directly still holds.
- Umbrae: be notified of new posts in your groups, or in your groups and
  communities. Off unless you turn it on, in Settings › Notifications ›
  Umbrae or Settings › Umbrae.
- A block list or mute list no longer blocks or mutes someone you follow,
  as on Bluesky. Blocking one person directly still holds.
- Your settings and emoji favorites follow you to your other devices. Where
  your account's server supports it, they're kept by your account itself.
- Typing a link in a post no longer blanks your columns while its card
  loads.
- A link in a post that quotes another gets its link card again.
- Settings opens even when your profile picture can't be loaded.

## [0.1.1–0.2.0] - 2026-11-30

### Added

- **Umbrae.** Posts and lists for your followers, your groups or a
  community, a Private account, an Umbrae profile with a live status, a
  pinned post and content labels, Umbrae blocks, and vouches, starter packs
  and feeds.
- A labeler's profile lists its labels, each set to hide, warn or show.
- **Moderation inbox,** from the shield in the top bar or Moderation in
  Settings: your reports and where they stand, as Public, Kryphocron and
  Umbrae; your standing; what moderators did to your account or content, with
  appeals; and which updates each moderation service sends you.
- Link cards in the composer: the first link in a post gets a card with the
  page's title, description and picture, shown as it will be posted. It stays
  put while you write and add other links, until you remove it with its ✕. A
  link to a Bluesky post becomes a quote of it.
- Link cards: Zenith Social links to posts, profiles, lists, feeds and starter packs
  unfurl in Discord and other chat apps, with the post's text and pictures,
  the profile's picture, or the list's picture, edged in Zenith Social's sun yellow.
- List pictures: add, change or remove a list's picture. The list editor is
  cleaner, with what the list does as two cards, and counts on the name and
  description.
- Notifications show small pictures of the post they're about.
- Profiles and hover cards say which way a block goes, on its own line: "You
  blocked this account", "This account is blocking you", or both.
- The notification count goes up to 999+.

### Changed

- Zenith Social's own moderation service always applies, like Bluesky's. Its
  labels can still be set to hide, warn or show.
- Adding people to a group or list: press anywhere on a search result to add
  them, not only its Add.
- In a thread with many replies, yours come first, with the replies under
  them, so your own reply is easy to find again.
- Thread Lens is on by default. You can still switch it off in a thread's
  menu, and that choice is kept.
- Thread Lens placeholders for posts blocked through a list name the list.
- A reply you send opens in the column you wrote it in.
- A video you're watching pops out into a floating player when you scroll
  away from it, by default. It can be turned off in Content and media.
- Share links point at atzenith.social.
- Quoted videos, GIFs and players take their own clicks and right-click menus,
  instead of opening the quoted post.
- Error messages clear themselves, after twice as long as an ordinary message.
  Like any message, they wait while the pointer or focus is on them.
- Notifications are marked seen by the site's clock, so a computer whose clock
  is off no longer leaves the bell counting.

### Fixed

- A labelled profile's banner is covered, as its picture is.
- In the report form, the chosen reason's description is readable.
- On a phone, a link opens its page instead of Home, and a page you've
  opened stays open when your feeds refresh.
- Screen readers say "1 reply" and "1 like", not "1 replies" and "1 likes".
- Subscribing to a labeler, or unsubscribing, applies its labels at once,
  without reloading the page.
- A reply that moderation hides shows a cover with Show, as a post above
  does, instead of cutting the thread off under it.
- Umbrae is offered once your server has set your account up for it.
  Until then, Settings › Umbrae says your server isn’t ready yet.
- Umbrae recognises servers that support it but ask for sign-in before
  saying so, so their accounts can turn it on.
- Settings › About shows Zenith Social's version number instead of the date and
  time it was built.
- Accounts are named by their handle everywhere, such as system accounts
  not yet signed in on this device, instead of a long account ID.
- In a narrow column, the composer fits: its who can see and who can reply
  menus wrap onto a second line and long names shorten, so Drafts, Cancel
  and Post stay in view.
- A reply you send no longer makes its column disappear for a moment: the
  column says Loading… until the reply is posted, then shows it.
- Opening a reply in a long thread shows that reply, with the posts above it,
  instead of sometimes starting at the top of the thread.
- Adding someone to a list shows at once, and the list still shows them when
  you open it again straight away. On a mute or block list you use, they're
  muted or blocked on their profile at once too.
- Blocking or muting an account shows on its profile at once, instead of
  after a reload.
- On a touch screen, pinching a picture in the image viewer zooms the
  picture, not the page, so every edge of it can be seen. Drag to move around
  a zoomed picture, and double-tap to zoom in or back out.
- A thread whose earlier post is from someone you muted no longer looks as
  if nothing came before: that post shows a cover with Show, as on Bluesky.
- On a post with quotes turned off, the quote count sits by its button again.
- The report form's reasons stack in a list again, instead of running off the
  side of the dialog.
- Adding people to a group or list finds an account by its exact handle even
  when search doesn't know it yet.
- A post you've just sent, opened from "Posted", says Loading until it's ready
  instead of "This post was deleted".
- A video or YouTube player stops when you open something on top of its post
  in the same column, such as the quoted post it's in.
- A muted account's profile and hover card say so: "You muted this account",
  or the mute list it came through.
- The notification bell clears as soon as notifications are marked seen,
  including with a long list or a live Notifications column open.
- The video thumbnail in the composer no longer flickers while you type its
  alt text.
- A sign-in request that hangs gives up after 15 seconds, so one tab can't hold
  up the others, and start-up shows the sign-in page after 20 seconds instead
  of waiting forever.
- An error while drawing the page shows what went wrong and a Reload button,
  not a blank page.
- Across a block, profiles show only the handle and pronouns, with no labels.
- Typing in the people editor no longer makes its column flash.
- Shared links to lists, feeds, short starter pack links and support pages
  open in Zenith Social.

## [0.1.0] - 2026-11-28

The first release of Zenith Social, a Bluesky client built as a deck.

### Added

- **A deck of columns.** Home, feeds, notifications, threads, profiles, search,
  chat and drafts in resizable columns side by side, with a menu column for
  your feeds. Anything you open gets a new column beside the one you were
  reading. Columns can be pinned, moved and closed in groups, and they slide in
  and out. On narrow screens Zenith Social becomes a phone layout with tabs.
- **Quick and steady.** Built with SolidJS, so only what changed is redrawn.
  Likes, reposts and follows show the moment you press them, and the threads
  and profiles you're likely to open next are fetched ahead of time.
- **Thread Lens.** Shows the conversation around posts from people you've
  blocked or who've blocked you, and around deleted posts.
- **Backdrops and themes.** Gradient backdrops that bring their own colours, a
  seasonal backdrop, a fine grain, your own custom backdrop, and buttons and
  badges that can take on its colours, in light, dim and dark.
- **Label colours.** Each labeler's labels in their own colour and look, and
  labels that say who gave them.
- **Hover cards** on every name and avatar: profile, pronouns and "Follows
  you".
- **Video.** Zenith Social's own player for uploaded and YouTube videos: captions,
  loop, volume, save, and a pop-out player that keeps playing while you scroll.
- **Composer.** Bold, italic, strikethrough and code shown as you type; up to
  ten pictures as a gallery or carousel; video; a GIF picker; an emoji picker;
  alt text in one panel; threads of several posts; drafts; and who can reply
  and quote.
- **Posts.** Bold, italic, strikethrough and code blocks with a copy button;
  `||spoilers||` covered until pressed; the joined date on posts and profiles.
- **Pronouns and plural systems.** Pronoun sets on profiles, posts and hover
  cards, and fronters shown on what a system posts.
- **Profiles.** Links under the bio, media and video grids, and pictures that
  open with their descriptions.
- **Notifications** with filters, new ones sliding in, and replies that say
  what they answer.
- **Chat,** including group chats and reactions with any emoji.
- **Moderation.** Labels, content warnings, mutes, muted words, blocks,
  reports and labeler subscriptions, with labelers in the order you choose.
- **Several accounts at once,** switched from the top bar.
- **Right-click menus** for posts, links, images and video.
- **Accessibility throughout,** built to WCAG Level AA: full keyboard use with
  J and K between posts, screen reader support, reduced motion, larger text and
  higher contrast.

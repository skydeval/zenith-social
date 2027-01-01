import {Navigate, Route} from '@solidjs/router'
import {lazy} from 'solid-js'

import {FeedScreen} from './screens/FeedScreen'
import {Feeds} from './screens/Feeds'
import {Home} from './screens/Home'
import {Profile} from './screens/Profile'

/*
 * Screens away from the feeds load as their own chunks. Each starts loading
 * when its route is first matched; the feeds, threads and profiles are in the
 * first chunk so the first paint never waits.
 */
const KryphocronThread = lazy(() => import('./screens/KryphocronThread').then((m) => ({default: m.KryphocronThread})))
const Notifications = lazy(() => import('./screens/Notifications').then((m) => ({default: m.Notifications})))
const People = lazy(() => import('./screens/People').then((m) => ({default: m.People})))
const Saved = lazy(() => import('./screens/Saved').then((m) => ({default: m.Saved})))
const Search = lazy(() => import('./screens/Search').then((m) => ({default: m.Search})))
const Settings = lazy(() => import('./screens/Settings').then((m) => ({default: m.Settings})))
const AppearanceSettings = lazy(() => import('./screens/settings/Appearance').then((m) => ({default: m.AppearanceSettings})))
const AccessibilitySettings = lazy(() => import('./screens/settings/Accessibility').then((m) => ({default: m.AccessibilitySettings})))
const ZenithSettings = lazy(() => import('./screens/settings/Zenith').then((m) => ({default: m.ZenithSettings})))
const LanguageSettings = lazy(() => import('./screens/settings/Languages').then((m) => ({default: m.LanguageSettings})))
const contentMedia = () => import('./screens/settings/ContentMedia')
const ContentAndMediaSettings = lazy(() => contentMedia().then((m) => ({default: m.ContentAndMediaSettings})))
const ThreadPreferences = lazy(() => contentMedia().then((m) => ({default: m.ThreadPreferences})))
const FollowingFeedPreferences = lazy(() => contentMedia().then((m) => ({default: m.FollowingFeedPreferences})))
const ExternalMediaPreferences = lazy(() => contentMedia().then((m) => ({default: m.ExternalMediaPreferences})))
const moderationPages = () => import('./screens/settings/Moderation')
const ModerationSettings = lazy(() => moderationPages().then((m) => ({default: m.ModerationSettings})))
const VerificationSettings = lazy(() => moderationPages().then((m) => ({default: m.VerificationSettings})))
const moderationPeople = () => import('./screens/settings/ModerationPeople')
const MutedWordsSettings = lazy(() => moderationPeople().then((m) => ({default: m.MutedWordsSettings})))
const MutedAccounts = lazy(() => moderationPeople().then((m) => ({default: m.MutedAccounts})))
const BlockedAccounts = lazy(() => moderationPeople().then((m) => ({default: m.BlockedAccounts})))
const InteractionSettings = lazy(() => import('./screens/settings/Interaction').then((m) => ({default: m.InteractionSettings})))
const AccountSettings = lazy(() => import('./screens/settings/Account').then((m) => ({default: m.AccountSettings})))
const privacyPages = () => import('./screens/settings/Privacy')
const PrivacySettings = lazy(() => privacyPages().then((m) => ({default: m.PrivacySettings})))
const AppPasswordsSettings = lazy(() => privacyPages().then((m) => ({default: m.AppPasswordsSettings})))
const NotificationSettings = lazy(() => import('./screens/settings/Notifications').then((m) => ({default: m.NotificationSettings})))
const aboutPages = () => import('./screens/settings/About')
const AboutSettings = lazy(() => aboutPages().then((m) => ({default: m.AboutSettings})))
const PrivacyPolicy = lazy(() => aboutPages().then((m) => ({default: m.PrivacyPolicy})))
const TermsOfService = lazy(() => aboutPages().then((m) => ({default: m.TermsOfService})))
const Support = lazy(() => aboutPages().then((m) => ({default: m.Support})))
const AppViewSettings = lazy(() => aboutPages().then((m) => ({default: m.AppViewSettings})))
const ChatSettings = lazy(() => import('./screens/settings/Chat').then((m) => ({default: m.ChatSettings})))
const AudiencesSettings = lazy(() => import('./screens/settings/Audiences').then((m) => ({default: m.AudiencesSettings})))
const HiddenGroupsSettings = lazy(() => import('./screens/settings/HiddenGroups').then((m) => ({default: m.HiddenGroupsSettings})))
const Topic = lazy(() => import('./screens/Topic').then((m) => ({default: m.Topic})))
const StarterPack = lazy(() => import('./screens/StarterPack').then((m) => ({default: m.StarterPack})))
const ActivityFromSettings = lazy(() => import('./screens/settings/ActivityFrom').then((m) => ({default: m.ActivityFromSettings})))
const UnsentSettings = lazy(() => import('./screens/settings/Unsent').then((m) => ({default: m.UnsentSettings})))
const Quotes = lazy(() => import('./screens/Quotes').then((m) => ({default: m.Quotes})))
const Hashtag = lazy(() => import('./screens/Hashtag').then((m) => ({default: m.Hashtag})))
const listPages = () => import('./screens/Lists')
const ListScreen = lazy(() => listPages().then((m) => ({default: m.ListScreen})))
const MyLists = lazy(() => listPages().then((m) => ({default: m.MyLists})))
const UmbraeFeedScreen = lazy(() => import('./screens/UmbraeFeed').then((m) => ({default: m.UmbraeFeedScreen})))
const UmbraePackScreen = lazy(() => import('./screens/UmbraePack').then((m) => ({default: m.UmbraePackScreen})))
const HiddenListScreen = lazy(() => import('./screens/HiddenList').then((m) => ({default: m.HiddenListScreen})))
const CommunitiesScreen = lazy(() => import('./screens/Community').then((m) => ({default: m.CommunitiesScreen})))
const CommunityScreen = lazy(() => import('./screens/Community').then((m) => ({default: m.CommunityScreen})))
const SharedListScreen = lazy(() => import('./screens/Community').then((m) => ({default: m.SharedListScreen})))
const CommunityFeedScreen = lazy(() => import('./screens/Community').then((m) => ({default: m.CommunityFeedScreen})))
const chatPages = () => import('./screens/Messages')
const Messages = lazy(() => chatPages().then((m) => ({default: m.Messages})))
const Conversation = lazy(() => chatPages().then((m) => ({default: m.Conversation})))
const SavedFeedsSettings = lazy(() => import('./screens/settings/SavedFeeds').then((m) => ({default: m.SavedFeedsSettings})))
const InterestsSettings = lazy(() => contentMedia().then((m) => ({default: m.InterestsSettings})))
import {SpacePostThread, Thread} from './screens/Thread'
import {InboxNoticeScreen, InboxReportScreen, InboxSettingsScreen, ModInbox} from './screens/ModInbox'
import {
  AliasFeed,
  AliasFeedLikes,
  AliasList,
  AliasPage,
  AliasProfileRss,
  AliasProfileSearch,
  AliasStarterPackShort,
} from './screens/LinkAliases'

function NotFound() {
  return <p class="muted pad">This page doesn't exist.</p>
}

/*
 * Every screen the app has, by address. The app's own router uses them, and
 * so does each page column (components/Deck.tsx), which runs its own small
 * router over the same table so it can show any page by itself.
 */
export function AppRoutes() {
  return (
    <>
          <Route path="/" component={Home} />
          <Route path="/feeds" component={Feeds} />
          <Route path="/intent/compose" component={Home} />
          <Route path="/hashtag/:tag" component={Hashtag} />
          <Route path="/topic/:topic" component={Topic} />
          <Route path="/notifications" component={() => <Notifications />} />
          <Route path="/notifications/post-alerts" component={() => <Notifications only="activity" />} />
          <Route path="/notifications/post-alerts/kryphocron" component={() => <Notifications only="activity" startMode="kryphocron" />} />
          <Route path="/notifications/post-alerts/umbrae" component={() => <Notifications only="activity" startMode="hidden" />} />
          <Route path="/search" component={() => <Search />} />
          <Route path="/saved" component={() => <Saved />} />
          <Route path="/settings" component={Settings} />
          <Route path="/settings/appearance" component={AppearanceSettings} />
          <Route path="/settings/account" component={AccountSettings} />
          <Route path="/settings/about" component={AboutSettings} />
          <Route path="/settings/appviews" component={AppViewSettings} />
          <Route path="/about/support" component={Support} />
          <Route path="/about/support/privacy-policy" component={PrivacyPolicy} />
          <Route path="/about/support/tos" component={TermsOfService} />
          <Route path="/settings/notifications/activity" component={ActivityFromSettings} />
          <Route path="/settings/notifications" component={NotificationSettings} />
          <Route path="/messages/settings" component={ChatSettings} />
          <Route path="/messages" component={() => <Messages />} />
          <Route path="/messages/:convoId" component={() => <Conversation />} />
          <Route path="/settings/privacy-and-security" component={PrivacySettings} />
          <Route path="/settings/app-passwords" component={AppPasswordsSettings} />
          <Route path="/settings/accessibility" component={AccessibilitySettings} />
          <Route path="/settings/zenith-social" component={ZenithSettings} />
          {/* The page's address before it was named Zenith Social: saved columns and links still land on it. */}
          <Route path="/settings/zenith" component={() => <Navigate href="/settings/zenith-social" />} />
          <Route path="/settings/language" component={LanguageSettings} />
          <Route path="/settings/content-and-media" component={ContentAndMediaSettings} />
          <Route path="/settings/threads" component={ThreadPreferences} />
          <Route path="/settings/following-feed" component={FollowingFeedPreferences} />
          <Route path="/settings/external-embeds" component={ExternalMediaPreferences} />
          <Route path="/settings/interests" component={InterestsSettings} />
          <Route path="/settings/saved-feeds" component={SavedFeedsSettings} />
          <Route path="/moderation" component={ModerationSettings} />
          {/* A sent reply's column while it posts: Loading…, then the reply. */}
          <Route path="/sending" component={() => <p class="muted pad" role="status">Loading…</p>} />
          <Route path="/moderation/inbox" component={ModInbox} />
          <Route path="/moderation/inbox/settings" component={InboxSettingsScreen} />
          <Route path="/moderation/inbox/report/:src/:id" component={InboxReportScreen} />
          <Route path="/moderation/inbox/notice/:src/:subject" component={InboxNoticeScreen} />
          <Route path="/moderation/verification-settings" component={VerificationSettings} />
          <Route path="/moderation/muted-words" component={MutedWordsSettings} />
          <Route path="/moderation/interaction-settings" component={InteractionSettings} />
          <Route path="/settings/audiences" component={AudiencesSettings} />
          <Route path="/settings/hidden-posts" component={HiddenGroupsSettings} />
          <Route path="/settings/unsent" component={UnsentSettings} />
          <Route path="/moderation/muted-accounts" component={MutedAccounts} />
          <Route path="/moderation/blocked-accounts" component={BlockedAccounts} />
          <Route path="/profile/:actor/followers" component={() => <People kind="followers" />} />
          <Route path="/profile/:actor/follows" component={() => <People kind="follows" />} />
          <Route path="/profile/:actor/known-followers" component={() => <People kind="known-followers" />} />
          <Route path="/profile/:actor/post/:rkey/liked-by" component={() => <People kind="liked-by" />} />
          <Route path="/profile/:actor/post/:rkey/reposted-by" component={() => <People kind="reposted-by" />} />
          <Route path="/profile/:actor/post/:rkey/quotes" component={() => <Quotes />} />
          <Route path="/feed/:did/:rkey/liked-by" component={() => <People kind="feed-liked-by" />} />
          <Route path="/feed/:did/:rkey" component={() => <FeedScreen kind="feed" />} />
          <Route path="/list/:did/:rkey" component={ListScreen} />
          <Route path="/lists/umbrae/:rkey" component={HiddenListScreen} />
          <Route path="/communities" component={CommunitiesScreen} />
          <Route path="/lists/umbrae-shared/:uri" component={SharedListScreen} />
          <Route path="/community/:key/feed/:feed" component={CommunityFeedScreen} />
          <Route path="/community/:key" component={CommunityScreen} />
          <Route path="/lists" component={() => <MyLists kind="all" />} />
          <Route path="/umbrae-pack/:id" component={UmbraePackScreen} />
          <Route path="/umbrae-feed/:id" component={UmbraeFeedScreen} />
          <Route path="/starter-pack/:name/:rkey" component={StarterPack} />
          <Route path="/start/:name/:rkey" component={StarterPack} />
          <Route path="/moderation/modlists" component={() => <MyLists kind="mod" />} />
          <Route path="/profile/:actor" component={() => <Profile />} />
          <Route path="/profile/:actor/post/:rkey" component={() => <Thread />} />
          {/* Someone's reply inside a Private account (its owner's own posts use /post/). */}
          <Route path="/profile/:actor/spost/:author/:rkey" component={() => <SpacePostThread />} />
          <Route path="/profile/:actor/ppost/:rkey/liked-by" component={() => <People kind="liked-by" kryphocron />} />
          <Route path="/profile/:actor/ppost/:rkey/reposted-by" component={() => <People kind="reposted-by" kryphocron />} />
          <Route path="/profile/:actor/ppost/:rkey/quotes" component={() => <Quotes kryphocron />} />
          <Route path="/profile/:actor/ppost/:rkey" component={() => <KryphocronThread />} />
          {/* A hidden post (Umbrae): the same thread screen, read from prism. */}
          <Route path="/profile/:actor/hpost/:rkey" component={() => <KryphocronThread hidden />} />
          {/* the shared link shapes, so links shared from the shared code open here too (screens/LinkAliases.tsx). */}
          <Route path="/profile/:actor/lists/:rkey" component={AliasList} />
          <Route path="/profile/:actor/feed/:rkey/liked-by" component={AliasFeedLikes} />
          <Route path="/profile/:actor/feed/:rkey" component={AliasFeed} />
          <Route path="/profile/:actor/search" component={AliasProfileSearch} />
          <Route path="/profile/:actor/rss" component={AliasProfileRss} />
          <Route path="/starter-pack-short/:code" component={AliasStarterPackShort} />
          <Route path="/support" component={() => <AliasPage to="/about/support" />} />
          <Route path="/support/tos" component={() => <AliasPage to="/about/support/tos" />} />
          <Route path="/support/privacy" component={() => <AliasPage to="/about/support/privacy-policy" />} />
          <Route path="/support/community-guidelines" component={() => <AliasPage to="/about/support" />} />
          <Route path="/support/copyright" component={() => <AliasPage to="/about/support" />} />
          <Route path="/patch-notes" component={() => <AliasPage to="/settings/about" />} />
          <Route path="/download" component={() => <AliasPage to="/settings/about" />} />
          <Route path="*" component={NotFound} />
    </>
  )
}

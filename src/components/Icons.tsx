/* Line icons, all decorative: the control around each one carries the name. */

export function ReplyIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 5h16v11H10l-6 4z" />
    </svg>
  )
}

export function RepostIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 7h11l-3-3M17 17H6l3 3M18 7v5M6 17v-5" />
    </svg>
  )
}

export function HeartIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" />
    </svg>
  )
}

export function BellIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />
    </svg>
  )
}

export function SearchIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16.5 16.5L21 21" />
    </svg>
  )
}

export function BookmarkIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 4h12v17l-6-4-6 4z" />
    </svg>
  )
}

export function GearIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19 12l2-1-1-3-2 .3-1.4-1.4.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L6 7.3 4 7l-1 3 2 1v2l-2 1 1 3 2-.3 1.4 1.4-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.4-1.4 2 .3 1-3-2-1z" />
    </svg>
  )
}

export function QuoteIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 8h5v5H8l-2 3M14 8h5v5h-3l-2 3" />
    </svg>
  )
}

export function BackIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  )
}

export function PlayIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5l11 7-11 7z" />
    </svg>
  )
}

/** Zenith's mark: a sun high in a blue sky, as the app icon. Decorative; the name goes beside it. */
export function ZenithLogo() {
  return (
    <svg class="logo" width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#3D86D9" />
      <circle cx="16" cy="12" r="9.5" fill="#FFFFFF" fill-opacity="0.3" />
      <circle cx="16" cy="12" r="6.5" fill="#FFD04D" />
    </svg>
  )
}

export function HomeIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10" />
    </svg>
  )
}

export function HashIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16" />
    </svg>
  )
}

/** A poll: three choices, each a round selector and an answer bar of its own length. */
export function PollIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="5" cy="6" r="2" />
      <circle cx="5" cy="12" r="2" />
      <circle cx="5" cy="18" r="2" />
      <path d="M10 6h10M10 12h6M10 18h8" />
    </svg>
  )
}

export function ListIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />
    </svg>
  )
}

export function ShieldIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
    </svg>
  )
}

export function SlidersIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6" />
    </svg>
  )
}

/** A stickpin: a pinned column, or a post pinned to its author's profile. */
export function PinIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 3h6l-1 6 4 3v2H6v-2l4-3zM12 14v7" />
    </svg>
  )
}

export function RefreshIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />
    </svg>
  )
}

export function CopyIcon() {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  )
}

/* The composer's tools. */
const strokeIcon = (...d: string[]) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    {d.map((p) => (
      <path d={p} />
    ))}
  </svg>
)
export const ImageIcon = () => strokeIcon('M4 5h16v14H4z', 'M4 16l5-5 4 4 2-2 5 5', 'M15.5 9.5a1.5 1.5 0 1 0 0-.01')
export const FilmIcon = () => strokeIcon('M4 5h16v14H4z', 'M8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4')
export const SmileIcon = () => strokeIcon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8', 'M9 9.5v.5M15 9.5v.5')
export const AlertIcon = () => strokeIcon('M12 4l9 16H3z', 'M12 10v4M12 17v.5')
export const EyeOffIcon = () => strokeIcon('M3 3l18 18', 'M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6-.5 1-1.5 2.5-3 3.8M6.5 7.6C4.6 8.9 3.2 10.7 2.5 12c1 2 4.5 6 9.5 6 1.6 0 3-.4 4.2-1', 'M9.9 9.9a3 3 0 0 0 4.2 4.2')
export const PlusIcon = () => strokeIcon('M12 5v14M5 12h14')
export const GlobeIcon = () => strokeIcon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M3 12h18', 'M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z')
export const LockIcon = () => strokeIcon('M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3')
export const PeopleIcon = () => strokeIcon('M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5', 'M16 4.5a3.2 3.2 0 0 1 0 6.2M18 14.8c2 .7 3.2 2.5 3.5 5.2')
export const ChevronDownIcon = () => strokeIcon('M7 10l5 5 5-5')
export const CloseIcon = () => strokeIcon('M6 6l12 12M18 6L6 18')
export const CheckIcon = () => strokeIcon('M5 12.5l4.5 4.5L19 7.5')
export const SendIcon = () => strokeIcon('M21 3L10.5 13.5', 'M21 3l-6.5 18-4-7.5-7.5-4z')
export const InfoIcon = () => strokeIcon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 11v5', 'M12 7.5v.5')
export const PersonIcon = () => strokeIcon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20c.8-3.6 3.8-6 7.5-6s6.7 2.4 7.5 6')
export const ChainIcon = () => strokeIcon('M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1', 'M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1')
export const GripDotsIcon = () => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    {[7, 12, 17].flatMap((y) => [9, 15].map((x) => <circle cx={x} cy={y} r="1.6" fill="currentColor" stroke="none" />))}
  </svg>
)
export const CameraIcon = () => strokeIcon('M4 8h3l2-3h6l2 3h3v11H4z', 'M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z')
export const TrashIcon = () => strokeIcon('M5 7h14', 'M9 7V4h6v3', 'M7 7l1 13h8l1-13')
export const ArrowUpIcon = () => strokeIcon('M12 19V5', 'M6 11l6-6 6 6')
export const ArrowDownIcon = () => strokeIcon('M12 5v14', 'M6 13l6 6 6-6')
export const ArrowRightIcon = () => strokeIcon('M5 12h14', 'M13 6l6 6-6 6')
/** Download: an arrow into a tray. */
export const DownloadIcon = () => strokeIcon('M12 4v11', 'M7 10l5 5 5-5', 'M5 20h14')
/* A drag handle: two columns of dots. */
export const GripIcon = () => (
  <svg class="icon icon-grip" viewBox="0 0 24 24" aria-hidden="true">
    {[6, 12, 18].map((y) => (
      <>
        <circle cx="9" cy={y} r="1.6" />
        <circle cx="15" cy={y} r="1.6" />
      </>
    ))}
  </svg>
)

/* The phone's tab bar and new-post button. */
export const MenuIcon = () => strokeIcon('M4 7h16M4 12h16M4 17h16')
/* Chats: the shared speech bubble with two dots (Message_Stroke2_Corner0_Rounded), a filled outline. */
export const ChatIcon = () => (
  <svg class="icon icon-filled" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M11.25 12a1.5 1.5 0 1 1-1.5-1.5 1.5 1.5 0 0 1 1.5 1.5Zm3-1.5a1.5 1.5 0 1 0 1.5 1.5 1.5 1.5 0 0 0-1.5-1.5Zm7.875 1.5a10.125 10.125 0 0 1-14.74 9.014l-3.041 1.017a1.875 1.875 0 0 1-2.375-2.375l1.013-3.041A10.125 10.125 0 1 1 22.125 12Zm-2.25 0a7.875 7.875 0 1 0-14.693 3.943 1.13 1.13 0 0 1 .093.92l-.931 2.793 2.793-.931a1.1 1.1 0 0 1 .356-.058 1.1 1.1 0 0 1 .563.151A7.875 7.875 0 0 0 19.875 12Z" />
  </svg>
)
export const PenIcon = () => strokeIcon('M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3')

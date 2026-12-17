/** 设置页里复用的小图标（与其它页面共用同一套 18px 线框风格） */

export const VoiceIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3.2 7.2h2.1l3.1-2.5v8.6L5.3 10.8H3.2V7.2Z" />
    <path d="M11 6.1c1.55 1.6 1.55 4.2 0 5.8" />
    <path d="M12.6 4.5c2 2.5 2 6.5 0 9" />
  </svg>
)

export const MicIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="6.6" y="2.4" width="4.8" height="8" rx="2.4" />
    <path d="M4 8.4a5 5 0 0 0 10 0" />
    <path d="M9 13.4v2.2M6.6 15.6h4.8" />
  </svg>
)

export const InfoBadge = ({ glyph = 'i' }: { glyph?: string }) => (
  <span
    style={{
      display: 'grid',
      placeItems: 'center',
      width: 12,
      height: 12,
      border: '1.5px solid currentColor',
      borderRadius: '50%',
      fontSize: 10,
      fontWeight: 'bold',
      lineHeight: '12px',
    }}
  >
    {glyph}
  </span>
)

export const PolicyIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4.4 2.75h6.8c.8 0 1.4.6 1.4 1.4v5.9" />
    <path d="M4.4 2.75c-.8 0-1.4.6-1.4 1.4v9.1c0 .8.6 1.4 1.4 1.4h2.9" />
    <path d="M6 5.8h5M6 8.5h3.3" />
    <path d="m10.1 13.3 3.65-3.65 1.55 1.55-3.65 3.65-2.05.5.5-2.05Z" />
  </svg>
)

export const LogoutIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M8.2 3H5.6A1.6 1.6 0 0 0 4 4.6v8.8A1.6 1.6 0 0 0 5.6 15h2.6" />
    <path d="M10.7 5.7 14 9l-3.3 3.3M7.5 9H14" />
  </svg>
)

export function KnightEmblem({
  className = 'h-9 w-9',
  showBoard = true,
}: {
  className?: string;
  showBoard?: boolean;
}) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={`${className} shrink-0`} aria-hidden="true">
      {showBoard && (
        <g>
          {/* Minimal 2x2 institutional chessboard base */}
          <rect
            x="4"
            y="4"
            width="56"
            height="56"
            rx="12"
            fill="#070B16"
            stroke="#D4AF37"
            strokeOpacity="0.4"
            strokeWidth="1.5"
          />
          <rect x="10" y="10" width="22" height="22" rx="3" fill="#0F172A" />
          <rect x="32" y="10" width="22" height="22" rx="3" fill="#070B16" />
          <rect x="10" y="32" width="22" height="22" rx="3" fill="#070B16" />
          <rect x="32" y="32" width="22" height="22" rx="3" fill="#0F172A" />
        </g>
      )}
      {/* Sculpted geometric chess knight silhouette */}
      <path
        d="M21 48H44V43.5H21V48ZM23.5 41.5H41.5L39.6 31.2C38.7 26.4 39.2 21.8 41.5 18.2L43.5 15L38 14.5L36.2 11.5L33 14.2C27.5 14.6 22.8 18.5 20.4 23.6L19 26.8L23.5 28.4L27.8 26.2C29.4 25.4 31.2 26.3 31.4 28.1C31.6 30.1 29.8 31.8 27.6 33.4C24.8 35.4 23.7 38.2 23.5 41.5Z"
        fill="#F8FAFC"
      />
      {/* Refined gold bridle / crest highlight */}
      <circle cx="29.5" cy="20" r="1.6" fill="#D4AF37" />
    </svg>
  );
}

export function KnightEmblem({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={`${className} shrink-0`} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="8"
        fill="#0B1222"
        stroke="#D4AF37"
        strokeOpacity="0.45"
        strokeWidth="1.25"
      />
      <path
        d="M11 25V11H15.5V16.8L21.2 11H26L19.4 17.6L26.2 25H21.2L15.5 18.8V25H11Z"
        fill="#F8FAFC"
      />
      <circle cx="25.5" cy="10.5" r="2.2" fill="#10B981" />
    </svg>
  );
}

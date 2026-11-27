/** Remounts on every route change: a quick fade only, so page-level stagger stays the single entrance moment. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div style={{ animation: 'fade 0.25s ease both' }}>{children}</div>;
}

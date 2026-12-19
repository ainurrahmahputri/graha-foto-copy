export const LOGO_SVG = (
  <svg viewBox="8 8 104 104" aria-hidden="true">
    <rect x="8" y="8" width="104" height="104" rx="28" style={{ fill: "var(--logo-bg,#f6f9f7)" }} />
    <path d="M82 39A30 30 0 1 0 90 61H62" fill="none" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--logo-g,#0f3a2d)" }} />
    <path d="M86 8h-2v26a2 2 0 0 0 2 2h26v-2C112 19 101 8 86 8Z" style={{ fill: "var(--logo-fold,#1a8660)" }} />
  </svg>
);
export default function Logo(props) {
  return <div className="logo" data-logo {...props}>{LOGO_SVG}</div>;
}

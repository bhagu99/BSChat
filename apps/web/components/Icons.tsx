// Small original line icons, 20×20, drawn with currentColor.
const base = { width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const IconPlus = () => <svg {...base}><path d="M10 4v12M4 10h12" /></svg>;
export const IconMenu = () => <svg {...base}><path d="M3 6h14M3 10h14M3 14h14" /></svg>;
export const IconClose = () => <svg {...base}><path d="M5 5l10 10M15 5L5 15" /></svg>;
export const IconSend = () => <svg {...base}><path d="M10 16V4M5 9l5-5 5 5" /></svg>;
export const IconStop = () => <svg {...base}><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" /></svg>;
export const IconCopy = () => <svg {...base}><rect x="7" y="7" width="9" height="9" rx="2" /><path d="M4 13V5a1 1 0 0 1 1-1h8" /></svg>;
export const IconCheck = () => <svg {...base}><path d="M4 10.5l4 4 8-9" /></svg>;
export const IconRetry = () => <svg {...base}><path d="M15.5 8A6 6 0 1 0 16 11" /><path d="M16 4v4h-4" /></svg>;
export const IconEdit = () => <svg {...base}><path d="M4 16l1-4 8-8 3 3-8 8z" /></svg>;
export const IconPin = ({ filled = false }: { filled?: boolean }) => <svg {...base}><path d="M7 3h6l-1 5 3 3H5l3-3z" fill={filled ? "currentColor" : "none"} /><path d="M10 11v6" /></svg>;
export const IconTrash = () => <svg {...base}><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" /></svg>;
export const IconSun = () => <svg {...base}><circle cx="10" cy="10" r="3.2" /><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" /></svg>;
export const IconMoon = () => <svg {...base}><path d="M16 11.5A6.5 6.5 0 0 1 8.5 4a6.5 6.5 0 1 0 7.5 7.5z" /></svg>;
export const IconGhost = () => <svg {...base}><path d="M5 17V9a5 5 0 0 1 10 0v8l-2.5-2-2.5 2-2.500-2z" /><path d="M8 9.5h.01M12 9.5h.01" /></svg>;
export const IconSearch = () => <svg {...base}><circle cx="9" cy="9" r="5" /><path d="M13 13l4 4" /></svg>;
/** Battery outline filled to `level` (0-100), with a bolt when `bolt` is set. */
export const IconBattery = ({ level, bolt = false }: { level: number; bolt?: boolean }) => (
  <svg width={26} height={20} viewBox="0 0 26 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="1.5" y="5" width="20" height="10" rx="2.5" />
    <path d="M24 8.5v3" />
    <rect x="3.5" y="7" width={Math.max(1, (16 * Math.min(100, Math.max(0, level))) / 100)} height="6" rx="1" fill="currentColor" stroke="none" opacity={bolt ? 0.35 : 1} />
    {bolt && <path d="M12.5 5.5l-3 5h4l-3 5" strokeWidth={1.8} />}
  </svg>
);

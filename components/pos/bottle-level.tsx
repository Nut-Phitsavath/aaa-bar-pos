/** A bottle outline filled to `level` (0-1), for picking and reading how much is left. */
export function BottleLevel({ level, className = "w-8 h-16" }: { level: number; className?: string }) {
    const path = "M13 2h8v12c0 3 7 6 7 13v31a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V27c0-7 7-10 7-13z"
    const h = 46 * level
    return (
        <svg className={className} viewBox="0 0 34 64" aria-hidden>
            <clipPath id={`bottle-${level}`}><path d={path} /></clipPath>
            <rect x="0" y={58 - h} width="34" height={h + 6} className="fill-amber-500" opacity=".85" clipPath={`url(#bottle-${level})`} />
            <path d={path} fill="none" className="stroke-slate-700" strokeWidth="2" />
        </svg>
    )
}

export const KEEP_LEVELS = [1, 0.75, 0.5, 0.25]

/** "Full", "¾", "Half", "¼", "Finished" - a picture word, not a percentage. */
export function levelWord(level: number, t: Record<string, string>): string {
    return level === 1 ? t.level_full : level === 0.75 ? "¾" : level === 0.5 ? t.level_half : level === 0.25 ? "¼" : t.level_none
}

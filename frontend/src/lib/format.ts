export function formatBytes(n: number): string {
    if (!n || n <= 0) return '—'
    const units = ['B', 'KB', 'MB', 'GB']
    let i = 0
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
    return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

export function formatDuration(sec: number): string {
    if (!isFinite(sec) || sec < 0) return '—'
    sec = Math.round(sec)
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60
    const mm = h ? String(m).padStart(2, '0') : String(m)
    return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`
}

export function formatViews(n: number): string {
    return new Intl.NumberFormat(undefined, {notation: 'compact'}).format(n) + ' views'
}

export function errorMessage(e: unknown): string {
    if (typeof e === 'string') return e
    if (e instanceof Error) return e.message
    return String(e)
}

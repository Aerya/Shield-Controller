/** Passive TiviMate accessibility observations. No IPTV traffic or player controls. */
export interface Observation {
    seq: number;
    time_ms: number;
    kind: string;
    tivimate_foreground?: boolean;
    music_active_global?: boolean;
    event_text?: string[];
    nodes?: { text: string; description?: string; selected?: boolean; focused?: boolean }[];
    same_snapshot?: boolean;
}
export interface Reading {
    title: string;
    type: 'movie' | 'episode';
    season?: number;
    episode?: number;
    position: number;
    duration: number;
    at: number;
    paused?: boolean;
}
export interface ParserState {
    section: 'movie' | 'episode' | 'tv' | 'unknown';
    selected: string;
    selectedAt: number;
    background?: boolean;
    lastEpisode?: { title: string; season: number; episode: number } | null;
    nodes: { text: string; description?: string }[];
    candidate?: { title: string; at: number };
}
export const emptyParser = (): ParserState => ({
    section: 'unknown',
    selected: '',
    selectedAt: 0,
    background: false,
    lastEpisode: null,
    nodes: [],
});
export function normalized(title: string): string {
    return title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}
export function cleanTitle(title: string): string {
    return title
        .replace(/^E\d+\.\s*/i, '')
        .replace(/\|[^|]{1,12}\|/g, '')
        .replace(/\((?:multi|vf|vostfr|vo|fr)\)/gi, '')
        .replace(/\b(?:FHD|UHD|HD|4K|1080p|720p|2160p)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}
function seconds(value: string): number | undefined {
    if (!/^\d{1,3}:\d{2}(?::\d{2})?$/.test(value)) return undefined;
    const parts = value.split(':').map(Number);
    if (parts.slice(1).some((n) => n > 59)) return undefined;
    return parts.reduce((s, n) => s * 60 + n, 0);
}
export function observe(state: ParserState, row: Observation): Reading | null {
    if (row.nodes) state.nodes = row.nodes;
    else if (!row.same_snapshot) state.nodes = [];
    if (row.kind === 'connected' || row.kind === 'expired') {
        Object.assign(state, emptyParser());
        delete state.candidate;
        return null;
    }
    if (row.kind === 'read_error') {
        state.nodes = [];
        state.background = true;
        return null;
    }
    // Backgrounding is not navigation to TV. Keep VOD context, discard stale nodes,
    // and require a fresh foreground observation before reporting any position.
    if (row.tivimate_foreground === false) {
        state.nodes = [];
        state.background = true;
        return null;
    }
    if (state.background && row.tivimate_foreground !== true) return null;
    if (row.tivimate_foreground === true) state.background = false;
    // Recover navigation from an explicitly selected sidebar, never from a programme title
    // or a focused menu item alone. All three navigation entries must be visible.
    const navigation = row.nodes ?? [];
    const tvLabels = new Set(['tv', 'television', 'guide', 'channels', 'chaines']);
    const movieLabels = new Set(['films', 'movies']);
    const seriesLabels = new Set(['series', 'tv shows']);
    const has = (labels: Set<string>) => navigation.some((n) => labels.has(normalized(n.text)));
    let confirmedVodNavigation = false;
    if (has(tvLabels) && has(movieLabels) && has(seriesLabels)) {
        const selected = navigation.filter(
            (n) =>
                n.selected === true &&
                [tvLabels, movieLabels, seriesLabels].some((labels) => labels.has(normalized(n.text))),
        );
        if (selected.length === 1) {
            const label = normalized(selected[0]!.text);
            const section = tvLabels.has(label) ? 'tv' : movieLabels.has(label) ? 'movie' : 'episode';
            confirmedVodNavigation = section !== 'tv';
            if (state.section !== section) {
                state.section = section;
                state.selected = '';
                state.lastEpisode = null;
                delete state.candidate;
            }
        }
    }
    const labels = row.event_text ?? [];
    if (row.kind === 'TYPE_VIEW_CLICKED') {
        const section = labels.length === 1 ? normalized(labels[0]!) : '';
        const sections: Record<string, ParserState['section']> = {
            films: 'movie',
            movies: 'movie',
            series: 'episode',
            'tv shows': 'episode',
            tv: 'tv',
            television: 'tv',
            guide: 'tv',
            channels: 'tv',
            chaines: 'tv',
            rechercher: 'unknown',
            search: 'unknown',
            'ma liste': 'unknown',
            'my list': 'unknown',
        };
        if (section in sections) {
            state.section = sections[section]!;
            state.selected = '';
            state.lastEpisode = null;
            delete state.candidate;
        } else {
            const title = labels.find(
                (s) =>
                    s.length > 10 &&
                    !/^(?:reprendre|regarder|lire|play|resume|watch|ouvrir|ajouter|bande annonce)\b/i.test(s),
            );
            if (title) {
                state.selected = title;
                state.selectedAt = row.time_ms;
            }
        }
    }
    // Remote navigation sometimes selects a poster without a click event. Remember only
    // a candidate; it becomes playback only after matching the real VOD player below.
    if (confirmedVodNavigation && (row.kind === 'TYPE_VIEW_SELECTED' || row.kind === 'TYPE_VIEW_FOCUSED')) {
        const title = labels.find(
            (s) =>
                s.length > 10 &&
                !/^(?:reprendre|regarder|lire|play|resume|watch|ouvrir|ajouter|bande annonce)\b/i.test(s),
        );
        if (title) state.candidate = { title, at: row.time_ms };
    }
    if (confirmedVodNavigation) {
        const posters = navigation.filter(
            (n) =>
                (n.selected || n.focused) &&
                n.text.length > 10 &&
                !/^(?:reprendre|regarder|lire|play|resume|watch|ouvrir|ajouter|bande annonce)\b/i.test(n.text),
        );
        if (posters.length === 1) state.candidate = { title: posters[0]!.text, at: row.time_ms };
    }
    if (state.section !== 'movie' && state.section !== 'episode') return null;
    // A selected poster alone is never playback. Require the player's time fraction AND video metrics.
    const texts = state.nodes.map((n) => n.text);
    const slash = texts.indexOf('/');
    if (slash < 1 || !texts.some((s) => /^\d{3,5}x\d{3,5}$/.test(s) || /^\d+(?:\.\d+)? FPS$/i.test(s))) return null;
    const position = seconds(texts[slash - 1]!);
    const duration = seconds(texts[slash + 1] ?? '');
    if (position === undefined || !duration || position > duration || typeof row.music_active_global !== 'boolean')
        return null;
    const choices = [
        { title: state.selected, at: state.selectedAt },
        ...(state.candidate ? [state.candidate] : []),
    ].filter((c) => c.title && row.time_ms >= c.at && row.time_ms - c.at <= 6 * 3600000);
    let title = texts.find((s) => choices.some((c) => normalized(cleanTitle(s)) === normalized(cleanTitle(c.title))));
    // Auto-next needs a previously confirmed VOD series, the same show and an explicit next episode
    // in the actual player. A bare SxxExx title or a TV programme never establishes this context.
    if (
        !title &&
        state.section === 'episode' &&
        state.lastEpisode &&
        row.time_ms >= state.selectedAt &&
        row.time_ms - state.selectedAt <= 6 * 3600000
    ) {
        const previous = state.lastEpisode;
        const candidates = texts.filter((text) => {
            const cleaned = cleanTitle(text);
            const ep = /\bS(\d{1,3})\s*E(\d{1,3})\b/i.exec(cleaned);
            return (
                ep &&
                normalized(cleaned.slice(0, ep.index)) === normalized(previous.title) &&
                ((Number(ep[1]) === previous.season && Number(ep[2]) === previous.episode + 1) ||
                    (Number(ep[1]) === previous.season + 1 && Number(ep[2]) === 1))
            );
        });
        if (candidates.length === 1) {
            title = candidates[0]!;
            state.selected = title;
            state.selectedAt = row.time_ms;
        }
    }
    if (!title) return null;
    // Heartbeats with a hidden/unchanged screen are not new position measurements.
    if (!row.nodes || row.kind === 'heartbeat') return null;
    state.selected = title;
    state.selectedAt = row.time_ms;
    const clean = cleanTitle(title);
    const ep = /\b(?:S(\d{1,3})\s*E(\d{1,3})|(\d{1,3})x(\d{1,3}))\b/i.exec(clean);
    if (state.section === 'episode') {
        if (!ep) return null;
        state.lastEpisode = {
            title: clean.slice(0, ep.index).replace(/[\s-]+$/, ''),
            season: Number(ep[1] ?? ep[3]),
            episode: Number(ep[2] ?? ep[4]),
        };
        return {
            title: clean.slice(0, ep.index).replace(/[\s-]+$/, ''),
            type: 'episode',
            season: Number(ep[1] ?? ep[3]),
            episode: Number(ep[2] ?? ep[4]),
            position,
            duration,
            at: row.time_ms,
            paused: !row.music_active_global,
        };
    }
    if (ep) return null;
    return { title: clean, type: 'movie', position, duration, at: row.time_ms, paused: !row.music_active_global };
}

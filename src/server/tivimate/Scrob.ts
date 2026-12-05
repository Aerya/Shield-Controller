import { normalized, type Reading } from './parser';
export interface ScrobConfig {
    url: string;
    apiKey: string;
}
export interface ScrobItem {
    type: 'movie' | 'episode';
    title: string;
    showtitle?: string;
    season?: number;
    episode?: number;
    uniqueid: { tmdb: string; imdb?: string; tvdb?: string };
}
export function scrobUrl(raw: string): string {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        throw new Error('Use an HTTP(S) Scrob URL without credentials, query or fragment.');
    return url.href.replace(/\/$/, '');
}
export async function scrobRequest(config: ScrobConfig, route: string, body?: unknown): Promise<any> {
    const response = await fetch(`${scrobUrl(config.url)}/api/proxy${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { 'X-Api-Key': config.apiKey, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`Scrob HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 2000000) throw new Error('Scrob response too large');
    return JSON.parse(text);
}
export async function identify(config: ScrobConfig, reading: Reading): Promise<ScrobItem> {
    const type = reading.type === 'movie' ? 'movie' : 'series';
    const result = await scrobRequest(config, `/media/search?type=${type}&q=${encodeURIComponent(reading.title)}`);
    // Never use the first fuzzy result. Duplicate titles/remakes stay unresolved.
    const matches = (result.results ?? []).filter(
        (x: any) =>
            x.type === type &&
            x.tmdb_id &&
            [x.title, x.original_title].some(
                (t) => typeof t === 'string' && normalized(t) === normalized(reading.title),
            ),
    );
    const unique = [...new Map<number, any>(matches.map((x: any) => [x.tmdb_id, x])).values()];
    if (unique.length !== 1 || result.total_pages > 1) throw new Error('Ambiguous or unidentified title');
    const match = unique[0]!;
    if (reading.type === 'movie')
        return { type: 'movie', title: match.title, uniqueid: { tmdb: String(match.tmdb_id) } };
    const show = await scrobRequest(config, `/shows/${match.tmdb_id}`);
    if (!show.tvdb_id && !show.imdb_id) throw new Error('Series external identity unavailable');
    const episode = await scrobRequest(config, `/shows/${match.tmdb_id}/season/${reading.season}/${reading.episode}`);
    if (!episode.tmdb_id || episode.season_number !== reading.season || episode.episode_number !== reading.episode)
        throw new Error('Episode identity mismatch');
    return {
        type: 'episode',
        title: episode.title,
        showtitle: show.title,
        season: reading.season!,
        episode: reading.episode!,
        uniqueid: {
            tmdb: String(episode.tmdb_id),
            ...(show.tvdb_id ? { tvdb: String(show.tvdb_id) } : {}),
            ...(show.imdb_id ? { imdb: show.imdb_id } : {}),
        },
    };
}

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TivimateBridge } from '../Bridge';
import { emptyParser, type Observation, observe } from '../parser';
import { identify, scrobUrl } from '../Scrob';

const now = Date.now();
const episode = 'E1. Example Show (MULTI) FHD - S02E01 - Episode name';
const playerTitle = episode.replace(/^E1\. /, '');
function row(texts: string[], extra: Partial<Observation> = {}): Observation {
    return {
        seq: 1,
        time_ms: now,
        kind: 'TYPE_WINDOW_CONTENT_CHANGED',
        tivimate_foreground: true,
        music_active_global: true,
        nodes: texts.map((text) => ({ text })),
        ...extra,
    };
}
function state(section = 'Séries', title = episode) {
    const s = emptyParser();
    observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: [section] }));
    observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: [title] }));
    return s;
}
const frame = () => row([playerTitle, '1920x1080', '23 FPS', '01:13', '/', '1:16:07']);
afterEach(() => vi.unstubAllGlobals());
describe('TiviMate observation safety', () => {
    it('requires a series selection AND a matching real player', () => {
        expect(observe(state(), frame())).toMatchObject({
            title: 'Example Show',
            type: 'episode',
            season: 2,
            episode: 1,
            position: 73,
            duration: 4567,
        });
        expect(observe(emptyParser(), frame())).toBeNull();
        expect(observe(state(), row([episode, '01:13', '/', '1:16:07']))).toBeNull();
    });
    it('never classifies a TV episode or film as VOD', () => {
        expect(observe(state('TV'), frame())).toBeNull();
        const s = state();
        observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: ['TV'] }));
        expect(observe(s, frame())).toBeNull();
    });
    it('ignores focus, merely browsed titles and mismatched playback', () => {
        const s = state('Séries', 'Another Show S02E01');
        expect(observe(s, frame())).toBeNull();
        expect(observe(emptyParser(), row([], { kind: 'TYPE_VIEW_FOCUSED', event_text: [episode] }))).toBeNull();
    });
    it('does not turn heartbeats, hidden controls or wall time into progress', () => {
        const s = state();
        observe(s, frame());
        expect(observe(s, { ...frame(), kind: 'heartbeat' })).toBeNull();
        expect(observe(s, { seq: 3, time_ms: now + 1800000, kind: 'heartbeat', same_snapshot: true })).toBeNull();
    });
    it('resumes VOD after returning without inventing background progress', () => {
        const s = state();
        observe(s, row([], { tivimate_foreground: false }));
        const unknownForeground = frame();
        delete unknownForeground.tivimate_foreground;
        expect(observe(s, unknownForeground)).toBeNull();
        expect(observe(s, { ...frame(), kind: 'heartbeat' })).toBeNull();
        expect(observe(s, frame())).toMatchObject({ episode: 1, position: 73 });
        expect(observe(state(), row([playerTitle, '1920x1080', '99:99', '/', '1:16:07']))).toBeNull();
    });
    it('recognises movie VOD separately', () => {
        expect(
            observe(
                state('Films', 'Example Movie FHD'),
                row(['Example Movie FHD', '1920x1080', '00:10', '/', '2:00:00']),
            ),
        ).toMatchObject({ type: 'movie', title: 'Example Movie', position: 10 });
        expect(observe(state('Films'), frame())).toBeNull();
    });
});
describe('Scrob identification and transport', () => {
    it('rejects credentials and query strings in URLs', () => {
        for (const url of ['ftp://example.org', 'https://key@example.org', 'https://example.org?key=x'])
            expect(() => scrobUrl(url)).toThrow();
    });
    it('rejects fuzzy matches and remakes rather than picking the first result', async () => {
        const reading = observe(state(), frame())!;
        for (const results of [
            [{ type: 'series', title: 'Example Show Extra', tmdb_id: 1 }],
            [
                { type: 'series', title: 'Example Show', tmdb_id: 1 },
                { type: 'series', title: 'Example Show', tmdb_id: 2 },
            ],
        ]) {
            vi.stubGlobal(
                'fetch',
                vi.fn().mockResolvedValue(new Response(JSON.stringify({ results, total_pages: 1 }))),
            );
            await expect(identify({ url: 'https://scrob.example', apiKey: 'secret' }, reading)).rejects.toThrow(
                'Ambiguous',
            );
        }
    });
    it('sends the episode ID and series external ID, never the show TMDB ID as episode', async () => {
        const fetcher = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ results: [{ type: 'series', title: 'Example Show', tmdb_id: 10 }] })),
            )
            .mockResolvedValueOnce(new Response(JSON.stringify({ title: 'Example Show', tvdb_id: 20 })))
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ title: 'Episode', tmdb_id: 30, season_number: 2, episode_number: 1 })),
            );
        vi.stubGlobal('fetch', fetcher);
        expect(
            await identify({ url: 'https://scrob.example', apiKey: 'secret' }, observe(state(), frame())!),
        ).toMatchObject({ uniqueid: { tmdb: '30', tvdb: '20' }, season: 2, episode: 1 });
        expect(fetcher.mock.calls[0]![1]).toMatchObject({ redirect: 'error', headers: { 'X-Api-Key': 'secret' } });
    });
    it('persists ambiguous writes and never retries them automatically', async () => {
        const root = mkdtempSync(join(tmpdir(), 'tivimate-test-'));
        try {
            const bridge = new TivimateBridge({ shell: vi.fn(), installApk: vi.fn() }, root);
            const r = bridge.read('test-device');
            Object.assign(r, { enabled: true, url: 'https://scrob.example', apiKey: 'secret' });
            vi.stubGlobal(
                'fetch',
                vi
                    .fn()
                    .mockResolvedValueOnce(
                        new Response(
                            JSON.stringify({ results: [{ type: 'movie', title: 'Example Movie', tmdb_id: 1 }] }),
                        ),
                    )
                    .mockRejectedValueOnce(new Error('Timeout after server may have committed')),
            );
            await expect(
                bridge.accept(r, { title: 'Example Movie', type: 'movie', position: 10, duration: 600, at: now }),
            ).rejects.toThrow();
            expect(bridge.read('test-device').pending).toBe(true);
            expect(bridge.status('test-device')).not.toHaveProperty('apiKey');
            await bridge.poll('test-device');
            expect(fetch).toHaveBeenCalledTimes(2);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('progress cadence and pauses', () => {
    it('sends start then real progress, throttles updates and sends a confirmed pause immediately', async () => {
        const root = mkdtempSync(join(tmpdir(), 'tivimate-cadence-'));
        try {
            const bridge = new TivimateBridge({ shell: vi.fn(), installApk: vi.fn() }, root);
            const r = bridge.read('test-device');
            Object.assign(r, { enabled: true, url: 'https://scrob.example', apiKey: 'secret' });
            const sent: any[] = [];
            vi.stubGlobal(
                'fetch',
                vi.fn(async (_url: string, init: any) => {
                    if (init.method === 'GET')
                        return new Response(
                            JSON.stringify({ results: [{ type: 'movie', title: 'Example Movie', tmdb_id: 1 }] }),
                        );
                    sent.push(JSON.parse(init.body));
                    return new Response(JSON.stringify({ status: 'ok' }));
                }),
            );
            const reading = {
                title: 'Example Movie',
                type: 'movie' as const,
                position: 100,
                duration: 600,
                at: Date.now(),
                paused: false,
            };
            await bridge.accept(r, reading);
            await bridge.accept(r, { ...reading, position: 110, at: reading.at + 10000 });
            expect(sent.map((s) => s.event)).toEqual(['playback_started', 'playback_seeked']);
            await bridge.accept(r, { ...reading, position: 111, paused: true, at: reading.at + 11000 });
            expect(sent.at(-1)).toMatchObject({ event: 'playback_paused', position_seconds: 111 });
            expect(sent.every((s) => s.source === 'tivimate' && !s.item.id && !s.ended)).toBe(true);
            expect(new Set(sent.map((s) => s.session_id)).size).toBe(1);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
    it('never sends a paused screen as a fresh start', async () => {
        const root = mkdtempSync(join(tmpdir(), 'tivimate-pause-'));
        try {
            const bridge = new TivimateBridge({ shell: vi.fn(), installApk: vi.fn() }, root);
            const fetcher = vi.fn();
            vi.stubGlobal('fetch', fetcher);
            await bridge.accept(bridge.read('test'), {
                title: 'Example Movie',
                type: 'movie',
                position: 100,
                duration: 600,
                at: Date.now(),
                paused: true,
            });
            expect(fetcher).not.toHaveBeenCalled();
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('automatic next episode', () => {
    it('requires an already confirmed VOD series and an explicit next episode in the player', () => {
        const s = state();
        observe(s, frame());
        const next = row(['Example Show S02E02 - Next', '1920x1080', '00:02', '/', '1:00:00']);
        expect(observe(s, next)).toMatchObject({ type: 'episode', season: 2, episode: 2 });
        expect(observe(emptyParser(), next)).toBeNull();
        observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: ['TV'] }));
        expect(observe(s, row(['Example Show S02E03 - Next', '1920x1080', '00:02', '/', '1:00:00']))).toBeNull();
    });
});

describe('return from background', () => {
    it('follows a newly selected episode and its successor without clicking Series again', () => {
        const s = state();
        observe(s, frame());
        observe(s, row([], { kind: 'heartbeat', tivimate_foreground: false }));
        const selected = 'E6. Example Show S02E06 - Sixth';
        observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: [selected] }));
        expect(observe(s, row([selected.slice(4), '1920x1080', '00:14', '/', '1:00:00']))).toMatchObject({
            episode: 6,
            position: 14,
        });
        expect(observe(s, row(['Example Show S02E07 - Seventh', '1920x1080', '00:03', '/', '1:00:00']))).toMatchObject({
            episode: 7,
            position: 3,
        });
    });
    it('still rejects TV, mismatches, expired context and observer resets on return', () => {
        for (const kind of ['connected', 'expired']) {
            const s = state();
            observe(s, frame());
            observe(s, row([], { kind }));
            expect(observe(s, frame())).toBeNull();
        }
        const s = state();
        observe(s, frame());
        observe(s, row([], { tivimate_foreground: false }));
        expect(observe(s, row(['Other Show S02E01', '1920x1080', '00:14', '/', '1:00:00']))).toBeNull();
        expect(observe(s, { ...frame(), time_ms: now + 7 * 3600000 })).toBeNull();
        observe(s, row([], { kind: 'TYPE_VIEW_CLICKED', event_text: ['TV'] }));
        expect(observe(s, frame())).toBeNull();
    });
    it('reports background and missing context honestly without sending stale positions', async () => {
        const root = mkdtempSync(join(tmpdir(), 'tivimate-background-'));
        try {
            let rows = [row([], { seq: 1, kind: 'heartbeat', tivimate_foreground: false })];
            const shell = vi.fn(async (_serial, command) =>
                command === 'am get-current-user'
                    ? '0'
                    : 'payload=' +
                      Buffer.from(JSON.stringify({ version: 1, first: 1, last: rows.at(-1)!.seq, rows })).toString(
                          'base64',
                      ),
            );
            const bridge = new TivimateBridge({ shell, installApk: vi.fn() }, root);
            const r = bridge.read('test');
            Object.assign(r, { enabled: true, parser: state() });
            bridge.save(r);
            const fetcher = vi.fn();
            vi.stubGlobal('fetch', fetcher);
            await bridge.poll('test');
            expect(bridge.status('test').status).toBe('TiviMate in background; waiting for visible playback');
            rows = [row([], { seq: 2, kind: 'heartbeat' })];
            await bridge.poll('test');
            expect(bridge.status('test').status).toBe('Waiting for a fresh visible playback position');
            rows = [row([], { seq: 3, kind: 'connected' })];
            await bridge.poll('test');
            expect(bridge.status('test').status).toBe('Waiting for confirmed VOD context');
            expect(fetcher).not.toHaveBeenCalled();
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('continuous foreground observations', () => {
    const navigation = (selected: string) =>
        ['TV', 'Films', 'Séries'].map((text) => ({ text, selected: text === selected }));
    it('recovers VOD from the selected navigation sidebar without a click', () => {
        const s = emptyParser();
        observe(s, { ...row([]), kind: 'sample', nodes: navigation('Séries') });
        observe(s, { ...row([], { kind: 'TYPE_VIEW_FOCUSED', event_text: [episode] }), nodes: navigation('Séries') });
        expect(observe(s, { ...frame(), kind: 'sample' })).toMatchObject({ episode: 1, position: 73 });
    });
    it('recovers the selected poster from a sample but never reports the catalogue as playback', () => {
        const s = emptyParser();
        const catalogue = {
            ...row([]),
            kind: 'sample',
            nodes: [...navigation('Séries'), { text: episode, focused: true }],
        };
        expect(observe(s, catalogue)).toBeNull();
        expect(observe(s, { ...frame(), kind: 'sample' })).toMatchObject({ episode: 1 });
        observe(s, { ...row([]), kind: 'sample', nodes: navigation('TV') });
        expect(observe(s, frame())).toBeNull();
    });
    it('never classifies focused navigation or a lone programme label as VOD', () => {
        for (const nodes of [
            [{ text: 'Séries', selected: true }],
            navigation('').map((n) => ({ ...n, focused: n.text === 'Séries' })),
            navigation('TV').map((n) => ({ ...n, selected: true })),
        ]) {
            const s = emptyParser();
            observe(s, { ...row([]), nodes });
            observe(s, row([], { kind: 'TYPE_VIEW_FOCUSED', event_text: [episode] }));
            expect(observe(s, frame())).toBeNull();
        }
    });
    it('clears VOD when the visible navigation explicitly selects TV', () => {
        const s = state();
        observe(s, { ...row([]), kind: 'sample', nodes: navigation('TV') });
        expect(s.section).toBe('tv');
        expect(observe(s, frame())).toBeNull();
    });
    it('keeps confirmed context across one read error but requires a fresh foreground player', () => {
        const s = state();
        observe(s, frame());
        expect(observe(s, row([], { kind: 'read_error' }))).toBeNull();
        expect(observe(s, { seq: 2, time_ms: now, kind: 'sample', same_snapshot: true })).toBeNull();
        expect(observe(s, { ...frame(), kind: 'sample', music_active_global: false })).toMatchObject({
            position: 73,
            paused: true,
        });
    });
    it('retains the clicked title when focus moves to unrelated controls', () => {
        const s = state();
        observe(s, row([], { kind: 'TYPE_VIEW_FOCUSED', event_text: ['Unrelated control label'] }));
        expect(observe(s, { ...frame(), kind: 'sample' })).toMatchObject({ episode: 1 });
    });
    it('refreshes context only from actual player observations during long sessions', () => {
        const s = state();
        expect(observe(s, { ...frame(), kind: 'sample', time_ms: now + 5 * 3600000 })).not.toBeNull();
        expect(observe(s, { ...frame(), kind: 'sample', time_ms: now + 10 * 3600000 })).not.toBeNull();
        const expired = state();
        observe(expired, frame());
        expect(
            observe(expired, {
                ...row(['Example Show S02E02', '1920x1080', '00:02', '/', '1:00:00']),
                time_ms: now + 7 * 3600000,
            }),
        ).toBeNull();
    });
});

describe('foreground and background polling cadence', () => {
    it.each([true, false])('does not add ADB latency to the polling interval (foreground=%s)', async (foreground) => {
        const root = mkdtempSync(join(tmpdir(), 'tivimate-poll-'));
        let clock = now;
        const date = vi.spyOn(Date, 'now').mockImplementation(() => clock);
        let seq = 0;
        const shell = vi.fn(async (_serial, command) => {
            clock += 200;
            if (command === 'am get-current-user') return '0';
            const event = row([], { seq: ++seq, time_ms: clock, kind: 'sample', tivimate_foreground: foreground });
            return (
                'payload=' +
                Buffer.from(
                    JSON.stringify({ version: 1, observer_version: 2, first: 1, last: seq, rows: [event] }),
                ).toString('base64')
            );
        });
        try {
            const bridge = new TivimateBridge({ shell, installApk: vi.fn() }, root);
            const r = bridge.read('test');
            r.enabled = true;
            bridge.save(r);
            await bridge.tick();
            clock = now + 5000;
            await bridge.tick();
            expect(shell).toHaveBeenCalledTimes(foreground ? 4 : 2);
            if (!foreground) {
                clock = now + 10000;
                await bridge.tick();
                expect(shell).toHaveBeenCalledTimes(2);
                clock = now + 15000;
                await bridge.tick();
                expect(shell).toHaveBeenCalledTimes(4);
            }
            expect(bridge.status('test').observerUpdateAvailable).toBe(false);
        } finally {
            date.mockRestore();
            rmSync(root, { recursive: true, force: true });
        }
    });
});

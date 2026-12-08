import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdbClient } from '../AdbClient';
import { writeFileAtomicSync } from '../util/atomicFile';
import { emptyParser, type Observation, observe, type ParserState, type Reading } from './parser';
import { identify, type ScrobItem, scrobRequest, scrobUrl } from './Scrob';
export const PACKAGE = 'org.shieldcontroller.tivimate';
export const APK_SHA256 = 'a764a3be637981235b0b4ee8c2c5429ed0fb2d0f88f98107e46246d64e8c9b34';
interface Session {
    id: string;
    key: string;
    item: ScrobItem;
    reading: Reading;
    sentAt: number;
}
export interface RecordState {
    serial: string;
    url: string;
    apiKey: string;
    enabled: boolean;
    intervalMinutes: number;
    cursor: number;
    parser: ParserState;
    session: Session | null;
    pending: boolean;
    status: string;
    lastPoll: number;
    lastSent: number;
    observerVersion?: number;
}
export class TivimateBridge {
    private busy = new Set<string>();
    private nextPoll = new Map<string, number>();
    private timer?: ReturnType<typeof setInterval>;
    constructor(
        private readonly adb: Pick<AdbClient, 'shell' | 'installApk'>,
        private readonly root: string,
    ) {}
    start(): void {
        this.timer = setInterval(() => {
            void this.tick();
        }, 5000);
        this.timer.unref();
    }
    stop(): void {
        if (this.timer) clearInterval(this.timer);
    }
    private path(serial: string): string {
        return join(this.root, `${createHash('sha256').update(serial).digest('hex')}.json`);
    }
    read(serial: string): RecordState {
        try {
            return JSON.parse(readFileSync(this.path(serial), 'utf8'));
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            return {
                serial,
                url: '',
                apiKey: '',
                enabled: false,
                intervalMinutes: 30,
                cursor: 0,
                parser: emptyParser(),
                session: null,
                pending: false,
                status: 'Disabled',
                lastPoll: 0,
                lastSent: 0,
            };
        }
    }
    save(record: RecordState): void {
        mkdirSync(this.root, { recursive: true, mode: 0o700 });
        writeFileAtomicSync(this.path(record.serial), JSON.stringify(record), { mode: 0o600 });
    }
    status(serial: string) {
        const r = this.read(serial);
        return {
            enabled: r.enabled,
            url: r.url,
            hasKey: !!r.apiKey,
            intervalMinutes: r.intervalMinutes,
            status: r.status,
            lastPoll: r.lastPoll,
            lastSent: r.lastSent,
            pending: r.pending,
            section: r.parser.section,
            title: r.session?.reading.title ?? null,
            position: r.session?.reading.position ?? null,
            observedAt: r.session?.reading.at ?? null,
            observerUpdateAvailable: (r.observerVersion ?? 1) < 2,
        };
    }
    async configure(serial: string, body: Record<string, unknown>) {
        if (this.busy.has(serial)) throw new Error('Observation in progress; retry shortly.');
        this.busy.add(serial);
        try {
            return await this.configureUnlocked(serial, body);
        } finally {
            this.busy.delete(serial);
        }
    }
    private async configureUnlocked(serial: string, body: Record<string, unknown>) {
        const r = this.read(serial);
        if (typeof body['enabled'] !== 'boolean') throw new Error('Choose enabled or disabled.');
        if (body['enabled'] === false) {
            r.enabled = false;
            r.status = 'Disabled';
            this.save(r);
            return this.status(serial);
        }
        const url = scrobUrl(String(body['url'] ?? r.url));
        const apiKey = typeof body['apiKey'] === 'string' && body['apiKey'] ? body['apiKey'] : r.apiKey;
        if (!apiKey || apiKey.length > 512 || /[\r\n]/.test(apiKey)) throw new Error('Scrob API key required');
        const interval = Number(body['intervalMinutes'] ?? 30);
        if (!Number.isInteger(interval) || interval < 1 || interval > 30)
            throw new Error('Interval must be 1–30 minutes');
        if (r.pending) throw new Error('Uncertain delivery: inspect Scrob before resetting the bridge state.');
        await scrobRequest({ url, apiKey }, '/history/now-playing');
        if (r.url !== url || r.apiKey !== apiKey || !r.enabled) {
            r.session = null;
            r.parser = emptyParser();
        }
        Object.assign(r, {
            url,
            apiKey,
            enabled: true,
            intervalMinutes: interval,
            status: 'Waiting for confirmed VOD playback',
        });
        this.save(r);
        return this.status(serial);
    }
    async install(serial: string): Promise<void> {
        if ((await this.adb.shell(serial, 'am get-current-user')).trim() !== '0')
            throw new Error('Android user 0 required');
        const path = join(process.cwd(), 'assets', 'launchers', 'shield-tivimate.apk');
        if (createHash('sha256').update(readFileSync(path)).digest('hex') !== APK_SHA256)
            throw new Error('Companion checksum mismatch');
        if (!/\bSuccess\b/.test(await this.adb.installApk(serial, path)))
            throw new Error('Companion installation failed');
    }
    async accessibility(serial: string, enabled: boolean): Promise<void> {
        if ((await this.adb.shell(serial, 'am get-current-user')).trim() !== '0')
            throw new Error('Android user 0 required');
        const component = `${PACKAGE}/${PACKAGE}.ObserverService`;
        const raw = (await this.adb.shell(serial, 'settings get secure enabled_accessibility_services')).trim();
        const previous = raw === 'null' || raw === '' ? [] : raw.split(':');
        // Never enable other services that are globally disabled.
        if (
            enabled &&
            previous.length &&
            (await this.adb.shell(serial, 'settings get secure accessibility_enabled')).trim() !== '1'
        )
            throw new Error('Enable accessibility from Android settings first.');
        const next = previous.filter((s) => s !== component && s !== `${PACKAGE}/.ObserverService`);
        if (enabled) next.push(component);
        if (!next.every((s) => /^[\w./]+$/.test(s))) throw new Error('Unexpected accessibility configuration');
        await this.adb.shell(serial, `settings put secure enabled_accessibility_services '${next.join(':')}'`);
        if (enabled && previous.length === 0)
            await this.adb.shell(serial, 'settings put secure accessibility_enabled 1');
        const actual = (await this.adb.shell(serial, 'settings get secure enabled_accessibility_services')).trim();
        if (actual !== next.join(':')) throw new Error('Accessibility change could not be verified');
    }
    async tick(): Promise<void> {
        let files: string[];
        try {
            files = readdirSync(this.root).filter((f) => /^[a-f0-9]{64}\.json$/.test(f));
        } catch {
            return;
        }
        for (const file of files) {
            try {
                const r: RecordState = JSON.parse(readFileSync(join(this.root, file), 'utf8'));
                if (
                    r.enabled &&
                    !r.pending &&
                    !this.busy.has(r.serial) &&
                    Date.now() >= (this.nextPoll.get(r.serial) ?? 0)
                )
                    await this.poll(r.serial);
            } catch {
                /* Per-device failure must not stop other configured devices. */
            }
        }
    }
    async poll(serial: string): Promise<void> {
        if (this.busy.has(serial)) return;
        this.busy.add(serial);
        const pollStartedAt = Date.now();
        const r = this.read(serial);
        try {
            if (!r.enabled || r.pending) return;
            if ((await this.adb.shell(serial, 'am get-current-user')).trim() !== '0')
                throw new Error('Android user changed');
            const out = await this.adb.shell(
                serial,
                `content call --user 0 --uri content://${PACKAGE} --method events --arg ${r.cursor}`,
            );
            const encoded = /payload=([A-Za-z0-9+/=]+)/.exec(out)?.[1];
            if (!encoded) throw new Error('Observer unavailable');
            const batch = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
            if (batch.version !== 1 || !Array.isArray(batch.rows)) throw new Error('Invalid observer response');
            r.observerVersion = Number.isSafeInteger(batch.observer_version) ? batch.observer_version : 1;
            if (Number.isSafeInteger(batch.last) && batch.last < r.cursor) {
                r.cursor = 0;
                r.parser = emptyParser();
                r.session = null;
                r.status = 'Observer reset; waiting for new playback';
            }
            if (batch.first > r.cursor + 1) {
                r.parser = emptyParser();
                r.session = null;
                r.status = 'Observation gap; waiting for new playback';
            }
            for (const row of batch.rows as Observation[]) {
                if (!Number.isSafeInteger(row.seq) || row.seq <= r.cursor) continue;
                const reading = observe(r.parser, row);
                // Old data rebuilds navigation context, but never replays history as current playback.
                if (Date.now() - row.time_ms < 120000 && row.time_ms <= Date.now() + 5000) {
                    const returnedToMenu =
                        row.tivimate_foreground === true &&
                        row.music_active_global === false &&
                        (row.nodes ?? []).some((n) =>
                            /^(?:regarder depuis le debut|regarder depuis le début|watch from beginning|play from beginning|reprendre s\d|resume s\d)/i.test(
                                n.text,
                            ),
                        );
                    if (r.session && (r.parser.section === 'tv' || returnedToMenu)) {
                        await this.send(r, 'playback_stopped');
                        r.session = null;
                    }
                    if (reading) await this.accept(r, reading);
                    else if (r.parser.background) r.status = 'TiviMate in background; waiting for visible playback';
                    else if (r.parser.section === 'unknown') r.status = 'Waiting for confirmed VOD context';
                    else if (r.parser.section === 'tv') r.status = 'Live TV excluded';
                    else if (returnedToMenu) r.status = 'VOD menu; waiting for playback';
                    else r.status = 'Waiting for a fresh visible playback position';
                }
                r.cursor = row.seq;
                this.save(r);
            }
            r.lastPoll = Date.now();
        } catch (error) {
            r.status = r.pending
                ? 'Delivery uncertain; automatic sending suspended'
                : error instanceof Error &&
                    /^(Ambiguous|Episode|Series|Scrob HTTP|Observer unavailable|Android user)/.test(error.message)
                  ? error.message
                  : 'Observation or Scrob unavailable';
        } finally {
            this.save(r);
            // Foreground devices are eligible at the next five-second tick. Adding
            // another five seconds after ADB completes would skip that whole tick.
            this.nextPoll.set(serial, r.parser.background ? pollStartedAt + 15000 : 0);
            this.busy.delete(serial);
        }
    }
    async accept(r: RecordState, reading: Reading): Promise<void> {
        const key = `${reading.type}:${reading.title}:${reading.season ?? ''}:${reading.episode ?? ''}`;
        if (r.session?.key !== key) {
            if (r.session) {
                await this.send(r, 'playback_stopped');
                r.session = null;
            }
            if (reading.paused) return;
            const item = await identify(r, reading);
            r.session = { id: randomUUID(), key, item, reading, sentAt: 0 };
            await this.send(r, 'playback_started');
            await this.send(r, 'playback_seeked'); // Scrob ignores the position on start.
        } else {
            const wasPaused = r.session.reading.paused;
            r.session.reading = reading;
            if (reading.paused !== wasPaused) {
                await this.send(r, reading.paused ? 'playback_paused' : 'playback_resumed');
            }
            if (reading.at - r.session.sentAt >= r.intervalMinutes * 60000)
                await this.send(r, reading.paused ? 'playback_paused' : 'playback_seeked');
        }
        r.status = 'Tracking confirmed VOD; progress uses visible positions only';
    }
    private async send(r: RecordState, event: string): Promise<void> {
        const session = r.session!;
        r.pending = true;
        this.save(r); // A crash/network timeout must never silently replay an ambiguous write.
        const ack = await scrobRequest(r, '/webhooks/kodi', {
            source: 'tivimate',
            session_id: session.id,
            event,
            position_seconds: session.reading.position,
            total_seconds: session.reading.duration,
            item: session.item,
        });
        if (ack.status !== 'ok') throw new Error('Scrob did not accept the event');
        r.pending = false;
        r.lastSent = Date.now();
        session.sentAt = r.lastSent;
        this.save(r);
    }
}

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const css = readFileSync('src/style/devicelist.css', 'utf8');

for (const width of [1578, 1100, 390]) {
    test(`device tools remain visible inside the real tracker grid at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        // Keep the tracker wrapper: mounting a workspace directly under .device-list
        // misses the auto-fill grid that previously collapsed the panel to zero pixels.
        await page.setContent(`<!doctype html><html><head><style>body{margin:0}</style></head><body class="list">
            <div id="devices"><div class="device-list"><div id="tracker">
                <div class="tracker-name">Connected Devices</div>
                <div class="device-workspace">
                    <div class="device active"><p>SHIELD Android TV</p><button>DNS / IPv4 / IPv6</button></div>
                    <section class="device-detail-panel"><dialog open class="modal device-panel-dialog">
                        <div class="modal-frame device-manager"><div class="modal-body">Device information and DNS tools</div></div>
                    </dialog></section>
                </div>
            </div></div></div></body></html>`);
        await page.addStyleTag({ content: css });
        const tracker = await page.locator('#tracker').boundingBox();
        const workspace = await page.locator('.device-workspace').boundingBox();
        const card = await page.locator('.device').boundingBox();
        const panel = await page.locator('.device-detail-panel').boundingBox();
        const content = await page.locator('.modal-body').boundingBox();
        expect(workspace!.width).toBeCloseTo(tracker!.width, 0);
        expect(content!.width).toBeGreaterThan(280);
        if (width > 850) {
            expect(panel!.x).toBeGreaterThanOrEqual(card!.x + card!.width);
            expect(panel!.width).toBeGreaterThan(tracker!.width * 0.45);
        } else {
            expect(panel!.y).toBeGreaterThanOrEqual(card!.y + card!.height);
            expect(panel!.width).toBeCloseTo(workspace!.width, 0);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
}

// Execute the actual panel implementation, with only translation and ADB HTTP mocked.
for (const width of [1100, 390]) {
    test(`optimization protects playback and performs explicit reversible actions at ${width}px`, async ({ page }) => {
        const { transformSync } = await import('@swc/core');
        const catalog = readFileSync('src/app/googDevice/client/OptimizationCatalog.ts', 'utf8').replace(
            'export function',
            'function',
        );
        const source =
            catalog +
            readFileSync('src/app/googDevice/client/OptimizationPanel.ts', 'utf8')
                .replace("import { optimizationDescription } from './OptimizationCatalog';", '')
                .replace("import { t } from '../../client/Language';", 'const t = (value: string): string => value;')
                .replace('export class OptimizationPanel', 'class OptimizationPanel');
        const code = transformSync(source, { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }).code;
        let disabled = false;
        const actions: string[] = [];
        await page.route('http://shield.test/api/manager/optimization?serial=tv', async (route) => {
            if (route.request().method() === 'POST') {
                const body = route.request().postDataJSON();
                actions.push(body.action);
                disabled = body.action === 'disable';
                await route.fulfill({ json: { success: true } });
            } else
                await route.fulfill({
                    json: {
                        user: 0,
                        reliable: true,
                        processes: 'CPU sample',
                        memory: 'Memory sample',
                        storage: '/data',
                        history: [],
                        apps: [
                            {
                                packageName: 'com.home.launcher',
                                category: 'Application',
                                disabled: false,
                                protection: 'Active launcher',
                                manual: false,
                            },
                            {
                                packageName: 'com.nvidia.stats',
                                category: 'Telemetry / feedback',
                                disabled,
                                protection: null,
                                manual: false,
                            },
                        ],
                    },
                });
        });
        await page.route('http://shield.test/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<html><body><div class="device-manager" id="panel"></div></body></html>',
            }),
        );
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('http://shield.test/');
        await page.addStyleTag({ content: readFileSync('src/style/device-manager.css', 'utf8') });
        await page.addScriptTag({ content: `${code}\nnew OptimizationPanel(document.getElementById("panel"), "tv");` });
        const launcher = page.locator('.manager-app').filter({ hasText: 'com.home.launcher' });
        const telemetry = page.locator('.manager-app').filter({ hasText: 'com.nvidia.stats' });
        await expect(launcher.getByRole('button', { name: 'Disable', exact: true })).toBeDisabled();
        expect(actions).toEqual([]);
        page.once('dialog', (dialog) => dialog.dismiss());
        await telemetry.getByRole('button', { name: 'Disable', exact: true }).click();
        expect(actions).toEqual([]);
        page.once('dialog', (dialog) => dialog.accept());
        await telemetry.getByRole('button', { name: 'Disable', exact: true }).click();
        await expect(telemetry.getByRole('button', { name: 'Enable', exact: true })).toBeVisible();
        await telemetry.getByRole('button', { name: 'Enable', exact: true }).click();
        await expect(telemetry.getByRole('button', { name: 'Disable', exact: true })).toBeVisible();
        expect(actions).toEqual(['disable', 'enable']);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
}

for (const width of [1100, 390]) {
    test(`optimization inventory stays readable and complete at ${width}px`, async ({ page }) => {
        const { transformSync } = await import('@swc/core');
        const catalog = readFileSync('src/app/googDevice/client/OptimizationCatalog.ts', 'utf8').replace(
            'export function',
            'function',
        );
        const translations = readFileSync('src/common/locales/fr.json', 'utf8');
        const source =
            catalog +
            readFileSync('src/app/googDevice/client/OptimizationPanel.ts', 'utf8')
                .replace("import { optimizationDescription } from './OptimizationCatalog';", '')
                .replace(
                    "import { t } from '../../client/Language';",
                    `const translations: Record<string, string> = ${translations}; const t = (value: string): string => translations[value] ?? value;`,
                )
                .replace('export class OptimizationPanel', 'class OptimizationPanel');
        const code = transformSync(source, { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }).code;
        const known = [
            ['com.nvidia.stats', 'Telemetry / feedback', null],
            ['com.nvidia.feedback', 'Telemetry / feedback', null],
            ['com.nvidia.diagtools', 'NVIDIA diagnostics', null],
            ['com.plexapp.mediaserver.smb', 'Local Plex server', null],
            ['com.plexapp.android', 'Plex player', 'Media session'],
            ['com.google.android.tvlauncher', 'Application', 'Active launcher'],
        ].map(([packageName, category, protection]) => ({
            packageName,
            category,
            protection,
            system: true,
            disabled: false,
            manual: false,
        }));
        const extra = Array.from({ length: 30 }, (_, i) => ({
            packageName: `com.system.package${i}`,
            category: 'Application',
            protection: null,
            system: true,
            disabled: false,
            manual: false,
        }));
        let posts = 0;
        await page.route('http://shield.test/api/manager/optimization?serial=tv', async (route) => {
            if (route.request().method() !== 'GET') posts++;
            await route.fulfill({
                json: {
                    user: 0,
                    reliable: true,
                    apps: [...known, ...extra],
                    processes: 'CPU sample',
                    memory: 'MemTotal: 3000000 kB',
                    storage: '/data',
                    history: [],
                },
            });
        });
        await page.route('http://shield.test/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<html><head><style>body{margin:0;background:#202124;color:#eee;font:15px system-ui}</style></head><body><div class="device-manager" id="panel"></div></body></html>',
            }),
        );
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('http://shield.test/');
        await page.addStyleTag({ content: readFileSync('src/style/device-manager.css', 'utf8') });
        await page.addScriptTag({ content: `${code}\nnew OptimizationPanel(document.getElementById("panel"), "tv");` });
        await expect(page.locator('.manager-app')).toHaveCount(6);
        await expect(page.getByText('Statistiques d’utilisation NVIDIA', { exact: true })).toBeVisible();
        const diagnostic = await page.locator('.optimization-diagnostics').boundingBox();
        const list = await page.locator('.optimization-list').boundingBox();
        expect(diagnostic!.y).toBeLessThan(list!.y);
        const firstRow = page.locator('.manager-app').first();
        const actions = await firstRow.locator('.optimization-actions').boundingBox();
        const details = await firstRow.locator(':scope > div').first().boundingBox();
        if (width > 640) expect(actions!.x).toBeGreaterThan(details!.x + details!.width);
        else expect(actions!.y).toBeGreaterThan(details!.y + details!.height);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (test.info().project.name === 'chromium')
            await page.screenshot({ path: `../../outputs/optimisation-${width}.png`, fullPage: true });
        await page.getByRole('combobox').selectOption('all');
        await expect(page.locator('.manager-app')).toHaveCount(12);
        const seen = new Set<string>();
        for (let currentPage = 0; currentPage < 4; currentPage++) {
            for (const pkg of await page.locator('.manager-app [data-i18n-skip]').allTextContents()) seen.add(pkg);
            if (await page.getByRole('button', { name: 'Suivant', exact: true }).isDisabled()) break;
            await page.getByRole('button', { name: 'Suivant', exact: true }).click();
        }
        expect(seen.size).toBe(36);
        await page.getByRole('searchbox').fill('statistiques');
        await expect(page.locator('.manager-app')).toHaveCount(1);
        await expect(page.locator('.manager-app')).toContainText('com.nvidia.stats');
        expect(posts).toBe(0);
    });
}

for (const width of [1100, 390]) {
    test(`TV maintenance previews, selects and confirms changes at ${width}px`, async ({ page }) => {
        const { transformSync } = await import('@swc/core');
        const tivimate = readFileSync('src/app/googDevice/client/TivimatePanel.ts', 'utf8')
            .replace("import { t } from '../../client/Language';", '')
            .replace('export function tivimatePanel', 'function tivimatePanel');
        const source =
            `const t = (value: string): string => value;
             const tivimatePanel = (() => { ${tivimate}; return tivimatePanel; })();` +
            readFileSync('src/app/googDevice/client/MaintenancePanel.ts', 'utf8')
                .replace("import { t } from '../../client/Language';", '')
                .replace("import { tivimatePanel } from './TivimatePanel';", '')
                .replace('export class MaintenancePanel', 'class MaintenancePanel');
        await page.route('http://shield.test/api/tivimate?serial=tv', (route) =>
            route.fulfill({ json: { url: '', intervalMinutes: 30, enabled: false, status: 'Disabled' } }),
        );
        const code = transformSync(source, { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }).code;
        const actions: Record<string, unknown>[] = [];
        const launcher = 'com.home.app/com.home.app.MainActivity';
        const status = {
            user: 0,
            model: 'SHIELD',
            manufacturer: 'NVIDIA',
            sdk: '30',
            googleTv: false,
            home: launcher,
            launchers: [launcher],
            flagsAvailable: true,
            components: [
                {
                    packageName: 'com.android.bluetooth',
                    role: 'Bluetooth and remote control',
                    protected: true,
                    persistent: true,
                },
            ],
            baselineAt: '2026-10-27T00:00:00Z',
            before: null,
            detox: { version: '1.5.6', installed: true },
            cleanLauncher: { version: '3.1', installed: true, minSdk: 26 },
            profile: {
                model: 'SHIELD TV Pro 2019',
                notes: ['Keep TV recommendations enabled: the NVIDIA phone remote can depend on it after reboot.'],
            },
        };
        await page.route('http://shield.test/api/manager/maintenance?serial=tv', async (route) => {
            if (route.request().method() === 'GET') {
                await route.fulfill({ json: status });
                return;
            }
            const body = route.request().postDataJSON();
            actions.push(body);
            if (body.action === 'privacy')
                await route.fulfill({
                    json: {
                        entries: [
                            {
                                packageName: 'com.nvidia.stats',
                                category: 'telemetry',
                                note: 'NVIDIA usage statistics.',
                                declared: null,
                                accessed: null,
                                sharedSystemUid: true,
                            },
                        ],
                        skipped: 0,
                    },
                });
            else if (body.action === 'benchmark')
                await route.fulfill({
                    json: {
                        before: null,
                        after: {
                            at: '2026-10-29T06:00:00Z',
                            home: launcher,
                            coldMs: 120,
                            homeMs: null,
                            frames: 15,
                            janky: 2,
                            pssKiB: 12000,
                        },
                    },
                });
            else if (body.action === 'check')
                await route.fulfill({
                    json: {
                        revision: status.baselineAt,
                        steps: [
                            { kind: 'disable', target: 'com.nvidia.stats', from: 'enabled', to: 'disabled' },
                            { kind: 'setting', target: 'hdmi_cec', from: '0', to: '1' },
                        ],
                        skipped: [{ target: 'com.android.bluetooth', reason: 'Essential TV component' }],
                    },
                });
            else if (body.action === 'home-test')
                await route.fulfill({ json: { success: false, actual: 'com.other.app/.Main', restored: false } });
            else if (body.action === 'repair')
                await route.fulfill({
                    json: {
                        steps: [{ kind: 'setting', target: 'hdmi_cec', from: '0', to: '1', result: 'success' }],
                        skipped: [],
                    },
                });
            else await route.fulfill({ json: { success: true } });
        });
        await page.route('http://shield.test/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<html><body><main class="device-manager"><div id="panel"></div></main></body></html>',
            }),
        );
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('http://shield.test/');
        await page.addStyleTag({ content: readFileSync('src/style/device-manager.css', 'utf8') });
        await page.addScriptTag({ content: `${code}\nnew MaintenancePanel(document.getElementById('panel'), 'tv');` });
        await expect(page.getByRole('heading', { name: 'TV maintenance', exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'TiviMate → Scrob', exact: true })).toBeVisible();
        expect(actions).toEqual([]);
        await page.getByRole('button', { name: 'Check my configuration' }).click();
        await expect(page.getByText('Skipped: com.android.bluetooth')).toBeVisible();
        await page.getByRole('button', { name: 'Restore selected differences' }).click();
        await expect(page.locator('#panel > [role="status"]')).toContainText('Select differences');
        expect(actions.map((a) => a.action)).toEqual(['check']);
        await page.getByLabel('setting hdmi_cec:', { exact: false }).check();
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByRole('button', { name: 'Restore selected differences' }).click();
        await expect(page.getByText('setting hdmi_cec: 0 → 1 — success')).toBeVisible();
        expect(actions[1]).toMatchObject({ action: 'repair', selected: ['setting:hdmi_cec'], user: 0 });
        page.once('dialog', (dialog) => dialog.dismiss());
        await page.getByRole('button', { name: 'Test Home button', exact: true }).click();
        expect(actions).toHaveLength(2);
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByRole('button', { name: 'Test Home button', exact: true }).click();
        await expect(page.getByText('Home did not open the expected launcher.')).toBeVisible();
        await page.getByLabel('Launcher applications in order').fill('com.netflix.ninja, com.plexapp.android');
        await page.getByLabel('sound', { exact: true }).check();
        await page.getByLabel('Clock format').selectOption('24');
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByRole('button', { name: 'Configure and open TV Detox' }).click();
        await expect(page.getByText('Configuration sent. Check the layout on the TV.')).toBeVisible();
        expect(actions.at(-1)).toMatchObject({
            action: 'configure-detox',
            apps: ['com.netflix.ninja', 'com.plexapp.android'],
            quick: ['sound'],
            clock: '24',
        });
        await page.getByRole('button', { name: 'Audit privacy', exact: true }).click();
        await expect(page.getByText('Shared system UID:', { exact: false })).toBeVisible();
        await expect(page.getByText('Microphone access in returned history: Unknown', { exact: true })).toBeVisible();
        const previousCount = actions.length;
        page.once('dialog', (dialog) => dialog.dismiss());
        await page.getByRole('button', { name: 'Benchmark launcher', exact: true }).click();
        expect(actions).toHaveLength(previousCount);
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByRole('button', { name: 'Benchmark launcher', exact: true }).click();
        await expect(page.getByText('Cold start: 120 ms', { exact: true })).toBeVisible();
        await expect(page.getByText('Return to Home: Unavailable', { exact: true })).toBeVisible();
        expect(actions.at(-1)).toMatchObject({ action: 'benchmark', confirmed: true, user: 0 });
        page.once('dialog', (dialog) => dialog.dismiss());
        await page.getByRole('button', { name: 'Install CleanYourTV', exact: true }).click();
        expect(actions.at(-1)?.action).toBe('benchmark');
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByRole('button', { name: 'Open CleanYourTV', exact: true }).click();
        await expect.poll(() => actions.at(-1)?.action).toBe('open-clean');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
}

for (const width of [1100, 390]) {
    test(`launcher recovery and remote mapping at ${width}px`, async ({ page }) => {
        const { transformSync } = await import('@swc/core');
        const tivimate = readFileSync('src/app/googDevice/client/TivimatePanel.ts', 'utf8')
            .replace("import { t } from '../../client/Language';", '')
            .replace('export function tivimatePanel', 'function tivimatePanel');
        const source =
            `const t = (value: string): string => value;
             const tivimatePanel = (() => { ${tivimate}; return tivimatePanel; })();` +
            readFileSync('src/app/googDevice/client/MaintenancePanel.ts', 'utf8')
                .replace("import { t } from '../../client/Language';", '')
                .replace("import { tivimatePanel } from './TivimatePanel';", '')
                .replace('export class MaintenancePanel', 'class MaintenancePanel');
        await page.route('http://shield.test/api/tivimate?serial=tv', (route) =>
            route.fulfill({ json: { url: '', intervalMinutes: 30, enabled: false, status: 'Disabled' } }),
        );
        const code = transformSync(source, { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }).code;
        const actions: Record<string, unknown>[] = [];
        const target = 'com.alternative.home/com.alternative.home.Main';
        const stock = 'com.google.android.tvlauncher';
        let recovery = false;
        let bindings: unknown[] = [];
        let enabled = true;
        let connected = true;
        await page.route('http://shield.test/api/manager/maintenance?serial=tv', async (route) => {
            if (route.request().method() === 'GET') {
                await route.fulfill({
                    json: {
                        user: 0,
                        manufacturer: 'NVIDIA',
                        model: 'Shield',
                        sdk: '30',
                        home: `${stock}/.Main`,
                        launchers: [target],
                        components: [],
                        flagsAvailable: true,
                        baselineAt: null,
                        before: null,
                        detox: { version: '1.5.6', installed: false },
                    },
                });
                return;
            }
            const body = route.request().postDataJSON();
            actions.push(body);
            if (body.action === 'launcher-diagnose') {
                await route.fulfill({
                    json: {
                        home: `${stock}/.Main`,
                        launchers: [target],
                        candidates: [stock],
                        recovery: recovery ? { stock } : null,
                    },
                });
            } else if (body.action === 'launcher-recover' || body.action === 'launcher-restore') {
                recovery = body.action === 'launcher-recover';
                await route.fulfill({ json: { success: true } });
            } else if (
                body.action === 'remote-status' ||
                body.action === 'remote-save' ||
                body.action === 'remote-accessibility'
            ) {
                if (body.action === 'remote-save') bindings = body.bindings;
                if (body.action === 'remote-accessibility') {
                    enabled = body.enabled;
                    connected = false;
                }
                await route.fulfill({
                    json: {
                        installed: true,
                        appVersion: 2,
                        registered: true,
                        enabled,
                        active: connected,
                        lastKey: 82,
                        lastAt: 1000,
                        bindings,
                        apps: [{ packageName: 'com.example.player', label: 'TV Player' }],
                    },
                });
            } else await route.fulfill({ json: { success: true } });
        });
        await page.route('http://shield.test/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<html><body><main class="device-manager"><div id="panel"></div></main></body></html>',
            }),
        );
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('http://shield.test/');
        await page.addStyleTag({ content: readFileSync('src/style/device-manager.css', 'utf8') });
        await page.addScriptTag({ content: `${code}\nnew MaintenancePanel(document.getElementById('panel'), 'tv');` });
        await page.getByRole('button', { name: 'Diagnose launcher routing' }).click();
        await expect(page.getByLabel('Alternative launcher')).toHaveValue(target);
        page.once('dialog', (d) => d.dismiss());
        await page.getByRole('button', { name: 'Verify alternative and replace Home' }).click();
        expect(actions.map((a) => a.action)).toEqual(['launcher-diagnose']);
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Verify alternative and replace Home' }).click();
        await expect(page.getByText('Home verified.', { exact: false })).toBeVisible();
        expect(actions.at(-1)).toMatchObject({ action: 'launcher-recover', user: 0, target, stock, confirmed: true });
        await page.getByRole('button', { name: 'Diagnose launcher routing' }).click();
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Restore stock launcher', exact: true }).click();
        await expect(page.getByText('Original launcher restored.', { exact: false })).toBeVisible();
        await page.getByRole('button', { name: 'Load remote configuration' }).click();
        await expect(page.getByText('Remote service connected.')).toBeVisible();
        page.once('dialog', (d) => d.dismiss());
        await page.getByRole('button', { name: 'Disable remote service (ADB)', exact: true }).click();
        expect(actions.at(-1)?.action).toBe('remote-status');
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Disable remote service (ADB)', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Enable remote service (ADB)', exact: true })).toBeVisible();
        expect(actions.at(-1)).toMatchObject({
            action: 'remote-accessibility',
            enabled: false,
            confirmed: true,
            user: 0,
        });
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Enable remote service (ADB)', exact: true }).click();
        await expect(page.getByText('Enabled but not connected.', { exact: false })).toBeVisible();
        await expect(page.getByText('Remote service connected.', { exact: true })).toHaveCount(0);
        await page.getByRole('button', { name: 'Add button mapping' }).click();
        await page.getByLabel('Short press', { exact: true }).selectOption('app:com.example.player');
        await page.getByLabel('Long press (600 ms)', { exact: true }).selectOption('back');
        await page.getByLabel('Double press (300 ms)', { exact: true }).selectOption('recents');
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Save button mappings' }).click();
        await expect(page.getByLabel('Short press', { exact: true })).toHaveValue('app:com.example.player');
        expect(bindings).toEqual([{ key: 82, tap: 'app:com.example.player', hold: 'back', double: 'recents' }]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: `test-results/remote-${width}-${test.info().project.name}.png`, fullPage: true });
        page.once('dialog', (d) => d.accept());
        await page.getByRole('button', { name: 'Reset all button mappings' }).click();
        await expect(page.getByLabel('Short press', { exact: true })).toHaveCount(0);
        expect(bindings).toEqual([]);
    });
}

for (const width of [1100, 390]) {
    test(`TiviMate fields and actions remain spaced and readable at ${width}px`, async ({ page }) => {
        const { transformSync } = await import('@swc/core');
        const translations = JSON.parse(readFileSync('src/common/locales/fr.json', 'utf8'));
        const source = readFileSync('src/app/googDevice/client/TivimatePanel.ts', 'utf8')
            .replace(
                "import { t } from '../../client/Language';",
                `const translations = ${JSON.stringify(translations)}; const t = (value: string): string => translations[value] || value;`,
            )
            .replace('export function tivimatePanel', 'function tivimatePanel');
        const code = transformSync(source, { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }).code;
        await page.route('http://shield.test/api/tivimate?serial=tv', (route) =>
            route.fulfill({
                json: {
                    url: 'https://scrob.example.org',
                    enabled: false,
                    intervalMinutes: 30,
                    status: 'Disabled',
                },
            }),
        );
        await page.route('http://shield.test/', (route) =>
            route.fulfill({
                contentType: 'text/html',
                body: '<html><body style="margin:16px;background:#282828;color:#ddd;font:14px monospace"><div class="device-manager maintenance-panel" id="panel"></div></body></html>',
            }),
        );
        await page.setViewportSize({ width, height: 1100 });
        await page.goto('http://shield.test/');
        await page.addStyleTag({ content: readFileSync('src/style/device-manager.css', 'utf8') });
        await page.addScriptTag({ content: `${code}\ndocument.getElementById('panel').append(tivimatePanel('tv'));` });
        await expect(page.getByLabel('URL de Scrob')).toHaveValue('https://scrob.example.org');
        await expect(page.getByLabel('Intervalle de suivi de progression (minutes)')).toBeVisible();
        await expect(page.getByText(/Affichez de temps en temps la barre/)).toBeVisible();
        await expect(page.getByRole('link', { name: 'Scrob Arvio' })).toHaveAttribute(
            'href',
            'https://github.com/Aerya/scrob-arvio',
        );
        const geometry = await page.evaluate(() => {
            const fields = [...document.querySelectorAll('.tivimate-fields label')].map((label) => {
                const text = label.querySelector('span')!.getBoundingClientRect();
                const input = label.querySelector('input')!.getBoundingClientRect();
                return { gap: input.top - text.bottom, width: input.width };
            });
            const buttons = [...document.querySelectorAll('.tivimate-actions button')].map((button) => {
                const r = button.getBoundingClientRect();
                return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
            });
            return { fields, buttons, overflow: document.documentElement.scrollWidth > innerWidth };
        });
        expect(geometry.overflow).toBe(false);
        for (const field of geometry.fields) expect(field.gap).toBeGreaterThanOrEqual(8);
        expect(geometry.fields[0]!.width).toBeGreaterThan(width === 1100 ? 600 : 280);
        for (let i = 1; i < geometry.buttons.length; i++) {
            const previous = geometry.buttons[i - 1]!;
            const current = geometry.buttons[i]!;
            expect(current.left - previous.right >= 9 || current.top - previous.bottom >= 9).toBe(true);
        }
        await page.screenshot({ path: `/tmp/tivimate-panel-${width}.png`, fullPage: true });
    });
}

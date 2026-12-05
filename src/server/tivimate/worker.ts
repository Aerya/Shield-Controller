/** Optional pilot runner for an existing installation; do not run beside the integrated server. */
import { join } from 'node:path';
import { AdbClient } from '../AdbClient';
import { TivimateBridge } from './Bridge';

const root = process.env['DATA_ROOT'];
const adbPath = process.env['TIVIMATE_ADB_PATH'];
if (!root || !adbPath) throw new Error('DATA_ROOT and TIVIMATE_ADB_PATH are required');
const bridge = new TivimateBridge(new AdbClient(adbPath), join(root, 'tivimate'));
let running = false;
const tick = async () => {
    if (running) return;
    running = true;
    try {
        await bridge.tick();
    } finally {
        running = false;
    }
};
void tick();
const timer = setInterval(() => {
    void tick();
}, 15000);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => {
        clearInterval(timer);
        process.exit(0);
    });

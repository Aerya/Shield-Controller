import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { AdbClient } from '../AdbClient';
import { requireOperator } from '../auth/requireOperator';
import { Config } from '../Config';
import { TivimateBridge } from '../tivimate/Bridge';
import { readJsonBody } from './utils';
export class TivimateApi {
    readonly bridge: TivimateBridge;
    constructor() {
        const config = Config.getInstance();
        this.bridge = new TivimateBridge(
            new AdbClient(config.adbPath),
            join(config.dataRoot ?? config.dependenciesPath, 'tivimate'),
        );
        this.bridge.start();
    }
    async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== '/api/tivimate') return false;
        if (!requireOperator(req, res)) return true;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        try {
            const serial = url.searchParams.get('serial');
            if (!serial || serial.length > 200 || !/^[\w.:[\]-]+$/.test(serial)) throw new Error('Invalid device');
            if (req.method === 'GET') {
                res.end(JSON.stringify(this.bridge.status(serial)));
                return true;
            }
            if (req.method !== 'POST') {
                res.writeHead(405);
                res.end('{}');
                return true;
            }
            const body = await readJsonBody(req, 4096);
            switch (body['action']) {
                case 'configure':
                    await this.bridge.configure(serial, body);
                    break;
                case 'install':
                    await this.bridge.install(serial);
                    break;
                case 'observe':
                    if (typeof body['enabled'] !== 'boolean') throw new Error('Choose enabled or disabled.');
                    await this.bridge.accessibility(serial, body['enabled']);
                    break;
                default:
                    throw new Error('Unknown action');
            }
            res.end(JSON.stringify(this.bridge.status(serial)));
        } catch {
            res.writeHead(400);
            res.end(JSON.stringify({ error: 'TiviMate operation failed. Check the observer, Scrob URL and API key.' }));
        }
        return true;
    }
}

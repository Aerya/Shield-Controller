// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tivimatePanel } from '../TivimatePanel';

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});
describe('TiviMate setup', () => {
    it('saves the chosen instance and interval without rendering the secret', async () => {
        const fetcher = vi.fn().mockImplementation(
            async () =>
                new Response(
                    JSON.stringify({
                        enabled: false,
                        url: 'https://scrob.example',
                        hasKey: true,
                        intervalMinutes: 30,
                        status: 'Disabled',
                        position: 115,
                        observedAt: 1796400000000,
                    }),
                ),
        );
        vi.stubGlobal('fetch', fetcher);
        const panel = tivimatePanel('example-device');
        document.body.append(panel);
        await vi.waitFor(() => expect(panel.querySelector('input')?.value).toBe('https://scrob.example'));
        const secret = panel.querySelector<HTMLInputElement>('input[type=password]')!;
        expect(secret.value).toBe('');
        secret.value = 'private-test-key';
        panel.querySelector<HTMLInputElement>('input[type=number]')!.value = '20';
        [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Save and enable Scrob sync')!.click();
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
        expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toMatchObject({
            action: 'configure',
            enabled: true,
            apiKey: 'private-test-key',
            intervalMinutes: 20,
        });
        await vi.waitFor(() => expect(secret.value).toBe(''));
        expect(panel.textContent).not.toContain('private-test-key');
        expect(panel.textContent).toContain('1:55');
    });
});

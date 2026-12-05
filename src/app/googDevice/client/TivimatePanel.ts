import { t } from '../../client/Language';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
};
/** Operator-only API; secrets are write-only and never returned to the browser. */
export function tivimatePanel(serial: string): HTMLElement {
    const panel = el('section');
    panel.className = 'optimization-section';
    panel.append(
        el('h4', 'TiviMate → Scrob'),
        el(
            'p',
            t(
                'Track VOD movies and episodes. Live TV and ambiguous titles are excluded. Positions are available only when TiviMate exposes them.',
            ),
        ),
    );
    const url = el('input');
    url.type = 'url';
    url.placeholder = 'https://scrob.example.org';
    const key = el('input');
    key.type = 'password';
    key.autocomplete = 'new-password';
    const interval = el('input');
    interval.type = 'number';
    interval.min = '1';
    interval.max = '30';
    interval.value = '30';
    for (const [label, input] of [
        [t('Scrob URL'), url],
        [t('Scrob API key (leave empty to keep)'), key],
        [t('Progress interval (minutes)'), interval],
    ] as const) {
        const wrapper = el('label', label);
        wrapper.append(input);
        panel.append(wrapper);
    }
    const status = el('p');
    const position = el('p');
    status.setAttribute('role', 'status');
    const request = async (body?: unknown) => {
        const response = await fetch(
            `/api/tivimate?serial=${encodeURIComponent(serial)}`,
            body === undefined
                ? {}
                : {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(body),
                  },
        );
        const data = await response.json();
        if (!response.ok) throw new Error(t(data.error));
        position.textContent =
            Number.isFinite(data.position) && data.observedAt
                ? `${t('Last observed position')}: ${Math.floor(data.position / 60)}:${String(data.position % 60).padStart(2, '0')} · ${new Date(data.observedAt).toLocaleString()}`
                : t('No observed position yet');
        url.value = data.url;
        interval.value = String(data.intervalMinutes);
        key.value = '';
        status.textContent = `${data.enabled ? t('Enabled') : t('Disabled')} · ${t(data.status)}${data.title ? ` · ${data.title}` : ''}${data.lastSent ? ` · ${new Date(data.lastSent).toLocaleString()}` : ''}`;
    };
    let busy = false;
    const button = (text: string, action: () => Promise<void>) => {
        const b = el('button', t(text));
        b.type = 'button';
        b.onclick = async () => {
            if (busy) return;
            busy = true;
            const buttons = panel.querySelectorAll('button');
            buttons.forEach((v) => {
                v.disabled = true;
            });
            try {
                await action();
            } catch (e) {
                status.textContent = String(e);
            } finally {
                busy = false;
                buttons.forEach((v) => {
                    v.disabled = false;
                });
            }
        };
        panel.append(b);
    };
    button('Install TiviMate observer', () => request({ action: 'install' }));
    button('Enable TiviMate observation', () => request({ action: 'observe', enabled: true }));
    button('Save and enable Scrob sync', () =>
        request({
            action: 'configure',
            enabled: true,
            url: url.value,
            apiKey: key.value,
            intervalMinutes: Number(interval.value),
        }),
    );
    button('Disable Scrob sync', () => request({ action: 'configure', enabled: false }));
    button('Disable TiviMate observation', () => request({ action: 'observe', enabled: false }));
    button('Refresh', () => request());
    panel.append(status, position);
    void request().catch(() => {
        status.textContent = t('TiviMate settings unavailable');
    });
    return panel;
}

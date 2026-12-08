import { t } from '../../client/Language';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
};
/** Operator-only API; secrets are write-only and never returned to the browser. */
export function tivimatePanel(serial: string): HTMLElement {
    const panel = el('section');
    panel.className = 'optimization-section tivimate-panel';
    panel.append(
        el('h4', 'TiviMate → Scrob'),
        el('p', t('Track VOD movies and episodes. Live TV and ambiguous titles are excluded.')),
    );
    panel.append(
        el(
            'p',
            t(
                'The Android TV accessibility service reads playback information exposed by TiviMate. Display the playback progress bar from time to time so the observer can read the current position. When the bar is hidden, progress may be unavailable; the tracking interval does not reveal the bar or estimate your position.',
            ),
        ),
    );
    const project = el('a', 'Scrob Arvio');
    project.href = 'https://github.com/Aerya/scrob-arvio';
    project.target = '_blank';
    project.rel = 'noopener noreferrer';
    panel.append(project);
    panel.append(
        el(
            'p',
            t(
                'Observation stays active while TiviMate is in the foreground. Only text events are stored, with about 8 MiB of rotating logs; no images or videos are recorded. The interval below controls Scrob progress updates, not observation.',
            ),
        ),
    );
    const upgrade = el('p');
    panel.append(upgrade);
    const fields = el('div');
    fields.className = 'tivimate-fields';
    panel.append(fields);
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
        [t('Progress tracking interval (minutes)'), interval],
    ] as const) {
        const wrapper = el('label');
        wrapper.append(el('span', label), input);
        fields.append(wrapper);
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
        upgrade.textContent = data.observerUpdateAvailable
            ? t('Update the TiviMate observer with the install button to enable continuous foreground sampling.')
            : '';
        url.value = data.url;
        interval.value = String(data.intervalMinutes);
        key.value = '';
        status.textContent = `${data.enabled ? t('Enabled') : t('Disabled')} · ${t(data.status)}${data.title ? ` · ${data.title}` : ''}${data.lastSent ? ` · ${new Date(data.lastSent).toLocaleString()}` : ''}`;
    };
    const actions = el('div');
    actions.className = 'tivimate-actions';
    panel.append(actions);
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
        actions.append(b);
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

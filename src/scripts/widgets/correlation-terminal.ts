// Q29 — correlation terminal.
import { $, slug } from './shared';

// ── Q29: correlation terminal ─────────────────────────────────────────────────
const q29Form = $<HTMLFormElement>('q29-terminal');
if (q29Form) {
	const input = $<HTMLInputElement>('q29-command')!;
	const out = $('q29-output')!;
	q29Form.addEventListener('submit', async (e) => {
		e.preventDefault();
		const command = input.value;
		const res = await fetch(`/${slug}/terminal`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ command }),
		});
		const data: any = await res.json().catch(() => ({}));
		out.textContent = `> ${command}\n${data.output ?? 'TERMINAL OFFLINE.'}`;
		input.value = '';
	});
}

// Q9 — archive file viewer.
import { $, slug } from './shared';

// ── Q9: archive file viewer ───────────────────────────────────────────────────
const q9Viewer = $('q9-viewer');
if (q9Viewer) {
	const show = async (path: string) => {
		$('q9-viewer-path')!.textContent = path;
		const res = await fetch(`/${slug}/evidence/9/${path.split('/').pop()}`);
		$('q9-viewer-content')!.textContent = res.ok ? await res.text() : '[binary file — no text preview. Size matches manifest.]';
		const n = $('q9-viewer-note')!;
		n.textContent = path.endsWith('dolls-figures.csv') ? 'File is 449 bytes larger than the manifest records.' : '';
		n.className = 'mt-2 font-mono text-[10px] text-amber-600';
		q9Viewer.classList.remove('hidden');
	};
	document.querySelectorAll<HTMLElement>('[data-q9-file]').forEach((tr) => {
		tr.addEventListener('click', () => show(tr.dataset.q9File!));
	});
	$('q9-viewer-close')?.addEventListener('click', () => q9Viewer.classList.add('hidden'));
}

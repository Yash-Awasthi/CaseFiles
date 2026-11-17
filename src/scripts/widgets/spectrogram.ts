// Spectrogram view for audio evidence.
export {}

// ── Spectrogram view for audio evidence ──────────────────────────────────────
function fft(re: Float64Array, im: Float64Array) {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
	}
	for (let len = 2; len <= n; len <<= 1) {
		const a = (-2 * Math.PI) / len;
		for (let i = 0; i < n; i += len) {
			for (let k = 0; k < len / 2; k++) {
				const c = Math.cos(a * k), s = Math.sin(a * k);
				const xr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
				const xi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
				re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi;
				re[i + k] += xr; im[i + k] += xi;
			}
		}
	}
}

document.querySelectorAll<HTMLButtonElement>('[data-spectrogram]').forEach((btn) => {
	btn.addEventListener('click', async () => {
		btn.disabled = true;
		btn.textContent = 'Rendering…';
		const buf = await (await fetch(btn.dataset.spectrogram!)).arrayBuffer();
		const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(buf);
		const x = audio.getChannelData(0);
		const N = 256, hop = 64, bins = N / 2;
		const frames = Math.max(1, Math.floor((x.length - N) / hop));
		const canvas = document.createElement('canvas');
		canvas.width = frames;
		canvas.height = bins;
		canvas.style.cssText = `width:${Math.ceil(frames / 2)}px;height:256px;max-width:none`;
		canvas.style.imageRendering = 'pixelated';
		const ctx = canvas.getContext('2d')!;
		const img = ctx.createImageData(frames, bins);
		const re = new Float64Array(N), im = new Float64Array(N);
		for (let f = 0; f < frames; f++) {
			for (let i = 0; i < N; i++) { re[i] = x[f * hop + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
			fft(re, im);
			for (let b = 0; b < bins; b++) {
				const db = 10 * Math.log10(re[b] * re[b] + im[b] * im[b] + 1e-9);
				const v = Math.max(0, Math.min(255, (db + 20) * 6));
				const p = ((bins - 1 - b) * frames + f) * 4;
				img.data[p] = v; img.data[p + 1] = v * 0.8; img.data[p + 2] = 255 - v * 0.6; img.data[p + 3] = 255;
			}
		}
		ctx.putImageData(img, 0, 0);
		const note = document.createElement('p');
		note.className = 'mt-1 font-mono text-[9px] text-neutral-600';
		note.textContent = `0–4 kHz (bottom to top) · ${audio.duration.toFixed(1)} s (scroll left to right)`;
		const scroller = document.createElement('div');
		scroller.className = 'mt-3 overflow-x-auto rounded border border-neutral-800';
		scroller.appendChild(canvas);
		btn.parentElement!.appendChild(scroller);
		btn.parentElement!.appendChild(note);
		btn.remove();
	});
});

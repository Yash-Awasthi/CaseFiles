#!/usr/bin/env node
// Generate the two assets this repo can honestly make itself (m5.5):
//
//   assets/textures/paper-grain.svg  — deterministic grain tile, no photo rights
//   assets/audio/room-tone-loop.wav  — a seamless 6 s room tone
//
// Both are byte-identical on every run (fixed seed, no clock, no randomness from
// the environment), which is what lets them live in the repo: `pnpm assets:check`
// re-runs this script and fails if the committed files drifted.
//
// Run: node scripts/make-assets.mjs [--check]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const TEXTURE = join(ROOT, 'assets', 'textures', 'paper-grain.svg');
const ROOM_TONE = join(ROOT, 'assets', 'audio', 'room-tone-loop.wav');
const check = process.argv.includes('--check');

/** Deterministic PRNG (mulberry32) — same sequence on every machine. */
function prng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function paperGrain() {
	// A 160x160 tile of low-opacity speckles plus a few fibres. Small enough to be
	// an inline-friendly data URI, large enough not to visibly repeat on a page.
	const random = prng(0x71c0ffee);
	const speckles = [];
	for (let i = 0; i < 520; i += 1) {
		const x = Math.round(random() * 160);
		const y = Math.round(random() * 160);
		const r = 0.3 + random() * 0.9;
		const dark = random() > 0.55;
		speckles.push(
			`<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${dark ? '#3b3229' : '#fdf8ee'}" opacity="${(0.05 + random() * 0.12).toFixed(2)}"/>`,
		);
	}
	const fibres = [];
	for (let i = 0; i < 26; i += 1) {
		const x = Math.round(random() * 160);
		const y = Math.round(random() * 160);
		const len = 6 + Math.round(random() * 26);
		const angle = Math.round(random() * 180);
		fibres.push(
			`<line x1="${x}" y1="${y}" x2="${x + len}" y2="${y}" stroke="#4a4136" stroke-width="0.4" opacity="${(0.04 + random() * 0.07).toFixed(2)}" transform="rotate(${angle} ${x} ${y})"/>`,
		);
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" role="presentation">
<rect width="160" height="160" fill="#efe7d8"/>
${fibres.join('\n')}
${speckles.join('\n')}
</svg>
`;
}

function roomTone() {
	// 6 s mono, 22.05 kHz, 16-bit. Brown-ish noise (integrated white) rolled off
	// above ~1.5 kHz, then crossfaded with its own head so the loop is seamless —
	// a click at the loop point is the one thing a room tone must not have.
	const SAMPLE_RATE = 22050;
	const SECONDS = 4;
	const total = SAMPLE_RATE * SECONDS;
	const random = prng(0x5eed_1e55);

	const raw = new Float64Array(total);
	let brown = 0;
	for (let i = 0; i < total; i += 1) {
		const white = random() * 2 - 1;
		brown = (brown + 0.02 * white) / 1.02;
		raw[i] = brown * 5.5;
	}

	// One-pole low-pass to take the hiss off, then normalise to a quiet bed.
	const cutoff = 1500 / SAMPLE_RATE;
	const alpha = Math.exp(-2 * Math.PI * cutoff);
	let filtered = 0;
	const shaped = new Float64Array(total);
	for (let i = 0; i < total; i += 1) {
		filtered = (1 - alpha) * raw[i] + alpha * filtered;
		shaped[i] = filtered;
	}

	let peak = 0;
	for (const v of shaped) peak = Math.max(peak, Math.abs(v));
	const gain = peak > 0 ? 0.18 / peak : 1;

	// Crossfade the last 0.25 s into the first, so sample[total-1] → sample[0] is smooth.
	const fade = Math.round(SAMPLE_RATE * 0.25);
	const out = new Float64Array(total);
	for (let i = 0; i < total; i += 1) out[i] = shaped[i] * gain;
	for (let i = 0; i < fade; i += 1) {
		const t = i / fade;
		out[total - fade + i] = out[total - fade + i] * (1 - t) + out[i] * t;
	}

	const data = Buffer.alloc(total * 2);
	for (let i = 0; i < total; i += 1) {
		const clamped = Math.max(-1, Math.min(1, out[i]));
		data.writeInt16LE(Math.round(clamped * 32767), i * 2);
	}

	const header = Buffer.alloc(44);
	header.write('RIFF', 0);
	header.writeUInt32LE(36 + data.length, 4);
	header.write('WAVE', 8);
	header.write('fmt ', 12);
	header.writeUInt32LE(16, 16); // PCM chunk size
	header.writeUInt16LE(1, 20); // PCM
	header.writeUInt16LE(1, 22); // mono
	header.writeUInt32LE(SAMPLE_RATE, 24);
	header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
	header.writeUInt16LE(2, 32); // block align
	header.writeUInt16LE(16, 34); // bits per sample
	header.write('data', 36);
	header.writeUInt32LE(data.length, 40);

	return Buffer.concat([header, data]);
}

function write(file, bytes) {
	const buf = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : bytes;
	if (check) {
		if (!existsSync(file)) {
			console.error(`missing generated asset: ${file}`);
			process.exitCode = 1;
			return;
		}
		const onDisk = readFileSync(file);
		if (!onDisk.equals(buf)) {
			console.error(`generated asset drifted: ${file} — run pnpm assets:make`);
			process.exitCode = 1;
			return;
		}
		const rel = file.slice(ROOT.length + 1);
		console.log(`ok ${rel} (${createHash('sha256').update(buf).digest('hex').slice(0, 12)})`);
		return;
	}
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, buf);
	console.log(`wrote ${file} (${buf.length} bytes)`);
}

write(TEXTURE, paperGrain());
write(ROOM_TONE, roomTone());

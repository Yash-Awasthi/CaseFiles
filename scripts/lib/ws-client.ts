/**
 * A minimal RFC 6455 client, for measuring the live channel (m3.2).
 *
 * Why not `WebSocket`: Node's built-in one cannot send a `Cookie` header — its
 * `options.headers` argument is ignored (verified: an `upgrade` handler on a test
 * server sees `cookie = undefined`). The live socket is authenticated by the same
 * session cookie as every other route, so without a header there is nothing to
 * measure. `ws` is only present as a transitive dependency of wrangler, and adding
 * a real dependency for a measurement script is not worth it.
 *
 * Scope, deliberately tiny: connect, receive text frames, answer pings, close.
 * The client never sends a message (the app's socket is listen-only — cursors
 * travel in the connect URL), so masking is only implemented for the pong we owe
 * the server. Binary frames are ignored, not buffered.
 */
import { connect, type Socket } from 'node:net';

export interface MiniSocket {
	/** Text frames received so far. */
	frames: number;
	/** Bytes received from the socket (frames + handshake) — a sanity signal. */
	bytes: number;
	/** Resolves true on a 101 handshake, false on a rejected upgrade. */
	opened: Promise<boolean>;
	close(): void;
}

const KEY = 'dGhlIHNhbXBsZSBub25jZQ=='; // any 16-byte base64; the server echoes the digest

/**
 * Open a `ws://` connection with extra headers (a cookie, in practice).
 * `wss://` is not implemented: the load harness only talks to `wrangler dev`.
 */
export function openWebSocket(
	url: string,
	headers: Record<string, string>,
	onFrame: (text: string) => void,
): MiniSocket {
	const target = new URL(url);
	if (target.protocol !== 'ws:') throw new Error(`only ws:// is supported, got ${target.protocol}`);

	let frames = 0;
	let bytes = 0;
	let settled = false;
	let resolveOpened: (value: boolean) => void = () => {};
	const opened = new Promise<boolean>((resolve) => {
		resolveOpened = resolve;
	});

	const socket: Socket = connect({ host: target.hostname, port: Number(target.port || 80) });
	let handshakeDone = false;
	let buffer = Buffer.alloc(0);

	const handshake = [
		`GET ${target.pathname}${target.search} HTTP/1.1`,
		`Host: ${target.host}`,
		'Upgrade: websocket',
		'Connection: Upgrade',
		`Sec-WebSocket-Key: ${KEY}`,
		'Sec-WebSocket-Version: 13',
		...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
		'',
		'',
	].join('\r\n');

	socket.on('connect', () => socket.write(handshake));
	socket.on('data', (chunk: Buffer) => {
		bytes += chunk.length;
		buffer = Buffer.concat([buffer, chunk]);

		if (!handshakeDone) {
			const end = buffer.indexOf('\r\n\r\n');
			if (end < 0) return;
			const reply = buffer.subarray(0, end).toString('latin1');
			buffer = buffer.subarray(end + 4);
			handshakeDone = true;
			settled = true;
			resolveOpened(reply.startsWith('HTTP/1.1 101') || reply.startsWith('HTTP/1.0 101'));
			if (!reply.startsWith('HTTP/1.1 101') && !reply.startsWith('HTTP/1.0 101')) {
				socket.destroy();
				return;
			}
		}

		// Frames. Server→client is unmasked; length is 7 bits, 16, or 64.
		for (;;) {
			if (buffer.length < 2) return;
			const opcode = buffer[0] & 0x0f;
			const masked = (buffer[1] & 0x80) !== 0;
			let length = buffer[1] & 0x7f;
			let offset = 2;
			if (length === 126) {
				if (buffer.length < 4) return;
				length = buffer.readUInt16BE(2);
				offset = 4;
			} else if (length === 127) {
				if (buffer.length < 10) return;
				length = Number(buffer.readBigUInt64BE(2));
				offset = 10;
			}
			const maskOffset = offset;
			if (masked) offset += 4;
			if (buffer.length < offset + length) return;

			const payload = buffer.subarray(offset, offset + length);
			buffer = buffer.subarray(offset + length);

			if (opcode === 0x1) {
				frames += 1;
				onFrame(payload.toString('utf8'));
			} else if (opcode === 0x9) {
				// Ping → masked pong, or the server eventually drops us.
				socket.write(maskedFrame(0x0a, payload));
			} else if (opcode === 0x8) {
				socket.end();
				return;
			}
			void maskOffset;
		}
	});
	socket.on('close', () => {
		if (!settled) {
			settled = true;
			resolveOpened(false);
		}
	});
	socket.on('error', () => {
		if (!settled) {
			settled = true;
			resolveOpened(false);
		}
	});

	return {
		get frames() {
			return frames;
		},
		get bytes() {
			return bytes;
		},
		opened,
		close() {
			socket.destroy();
		},
	} as MiniSocket;
}

/** Client→server frames must be masked (RFC 6455 §5.3); only pong is ever sent. */
function maskedFrame(opcode: number, payload: Buffer): Buffer {
	const mask = Buffer.from([1, 2, 3, 4]);
	const masked = Buffer.from(payload);
	for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
	return Buffer.concat([Buffer.from([0x80 | opcode, 0x80 | payload.length]), mask, masked]);
}

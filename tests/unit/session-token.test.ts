import { describe, expect, it } from 'vitest';
import {
	constantTimeEqual,
	hashAccessCode,
	normalizeAccessCode,
	validateParticipantCredentials,
} from '../../src/lib/auth/credentials';
import { generateSessionToken, hashSessionToken } from '../../src/lib/auth/session-token';
import type { ParticipantRow } from '../../src/lib/auth/types';

/** SHA-256 of the ASCII string "abc", the FIPS 180-4 worked example. */
const SHA256_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

function participant(over: Partial<ParticipantRow> = {}): ParticipantRow {
	return {
		id: 1,
		eventId: 1,
		rollNumber: 25_115_007,
		accessCodeHash: null,
		currentChallenge: 1,
		score: 0,
		status: 'registered',
		createdAt: new Date('2026-06-01T00:00:00Z'),
		lastActiveAt: null,
		teamId: null,
		...over,
	} as unknown as ParticipantRow;
}

describe('session tokens', () => {
	it('generates 32 random bytes as unpadded base64url', () => {
		const token = generateSessionToken();
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(token).not.toContain('=');
		const bytes = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
		expect(bytes).toHaveLength(32);
	});

	it('never repeats a token', () => {
		const tokens = new Set(Array.from({ length: 50 }, () => generateSessionToken()));
		expect(tokens.size).toBe(50);
	});

	it('hashes deterministically to hex SHA-256', async () => {
		expect(await hashSessionToken('abc')).toBe(SHA256_ABC);
		expect(await hashSessionToken('abc')).toBe(await hashSessionToken('abc'));
		expect(await hashSessionToken('')).toBe(
			'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
		);
	});
});

describe('constant-time comparison', () => {
	it('accepts identical strings, including empty ones', () => {
		expect(constantTimeEqual('', '')).toBe(true);
		expect(constantTimeEqual('k7pd-xq3m', 'k7pd-xq3m')).toBe(true);
	});

	it('rejects a differing byte, a differing length, and a prefix', () => {
		expect(constantTimeEqual('k7pd-xq3m', 'k7pd-xq3n')).toBe(false);
		expect(constantTimeEqual('short', 'longer')).toBe(false);
		expect(constantTimeEqual('abc', 'abcd')).toBe(false);
		expect(constantTimeEqual('', 'a')).toBe(false);
	});
});

describe('access codes', () => {
	it('normalises case, spaces and separators away', () => {
		expect(normalizeAccessCode(' k7pd-xq3m ')).toBe('K7PDXQ3M');
		expect(normalizeAccessCode('K7PD XQ3M')).toBe('K7PDXQ3M');
		expect(normalizeAccessCode('')).toBe('');
	});

	it('hashes the normalised form, so formatting does not matter', async () => {
		// Normalisation uppercases, so the digest is SHA-256("ABC"), not SHA-256("abc").
		expect(await hashAccessCode('abc')).toBe('b5d4045c3f466fa91fe2cc6abe79232a1a57cdf104f7a26e716e0a1e2789df78');
		expect(await hashAccessCode(' a-b-c ')).toBe(await hashAccessCode('abc'));
		expect(await hashAccessCode('abc')).not.toBe(await hashAccessCode('abd'));
	});
});

describe('participant credentials', () => {
	it('compares a real access code against its stored hash', async () => {
		const row = participant({ accessCodeHash: await hashAccessCode('k7pd-xq3m') });
		expect(await validateParticipantCredentials(row, 'K7PD-XQ3M')).toBe(true);
		expect(await validateParticipantCredentials(row, 'k7pd-xq3n')).toBe(false);
		expect(await validateParticipantCredentials(row, '')).toBe(false);
	});

	it('falls back to the roll number for the dev roster without a code', async () => {
		const row = participant();
		expect(await validateParticipantCredentials(row, '25115007')).toBe(true);
		expect(await validateParticipantCredentials(row, '25115008')).toBe(false);
		expect(await validateParticipantCredentials(row, '')).toBe(false);
	});
});

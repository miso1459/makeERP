import { Secret, TOTP } from 'otpauth';
import { expect, it } from 'vitest';
import { checkCode, decrypt, encrypt } from './totp.ts';
import { verifyClaims } from './google.ts';

const secret = new Secret({ size: 20 }).base32;
const now = 1_800_000_000_000;
const codeAt = (timestamp: number) => new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp });

it('TOTP: 앞뒤 30초까지 맞고, 쓴 번호는 다시 쓸 수 없다', () => {
	const step = now / 30000;
	expect(checkCode(secret, codeAt(now), null, now)).toBe(step);
	expect(checkCode(secret, codeAt(now - 30000), null, now)).toBe(step - 1);
	expect(checkCode(secret, codeAt(now - 90000), null, now)).toBeNull();
	expect(checkCode(secret, codeAt(now), step, now)).toBeNull();
	expect(checkCode(secret, 'abcdef', null, now)).toBeNull();
});

it('비밀 암호화', () => {
	const key = Buffer.alloc(32, 7);
	expect(decrypt(encrypt(secret, key), key)).toBe(secret);
	expect(() => decrypt(encrypt(secret, key), Buffer.alloc(32, 8))).toThrow();
});

it('구글 ID 토큰', () => {
	const claims = { iss: 'https://accounts.google.com', aud: 'me', exp: now / 1000 + 60, nonce: 'n', sub: '1', email: 'a@example.com', email_verified: true, name: '가' };
	const check = (change: object) => () => verifyClaims({ ...claims, ...change }, 'me', 'n', now);
	expect(check({})()).toEqual({ sub: '1', email: 'a@example.com', name: '가' });
	for (const bad of [{ iss: 'x' }, { aud: 'x' }, { exp: now / 1000 - 1 }, { nonce: 'x' }, { email_verified: false }])
		expect(check(bad)).toThrow();
});

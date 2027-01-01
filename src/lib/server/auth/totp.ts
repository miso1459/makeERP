import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';
import { toDataURL } from 'qrcode';
import { audit } from '../audit.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { env } from '../env.ts';
import { passMfa } from './session.ts';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

/** AES-256-GCM: 초기값 12바이트 + 인증값 16바이트 + 암호문 */
export function encrypt(text: string, key = env().appSecret): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}
export function decrypt(text: string, key = env().appSecret): string {
	const data = Buffer.from(text, 'base64');
	const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
	decipher.setAuthTag(data.subarray(12, 28));
	return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

const totpOf = (secret: string, label = '') =>
	new TOTP({ issuer: 'MakeERP', label, secret: Secret.fromBase32(secret), digits: 6, period: 30 });

/** 맞으면 30초 단위 차례 번호를, 틀리거나 이미 쓴 번호면 null을 돌려준다. */
export function checkCode(
	secret: string,
	code: string,
	lastStep: number | null,
	now = Date.now()
): number | null {
	if (!/^\d{6}$/.test(code)) return null;
	const delta = totpOf(secret).validate({ token: code, timestamp: now, window: 1 });
	if (delta === null) return null;
	const step = Math.floor(now / 30000) + delta;
	return lastStep !== null && step <= lastStep ? null : step;
}

/** 등록 화면에 보일 QR. 비밀이 없으면 만든다. */
export async function enrollment(userId: number) {
	const { secret, email } = await db().transaction(async (tx) => {
		const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
		if (user.totp_secret_enc) return { secret: decrypt(user.totp_secret_enc), email: user.email };
		const secret = new Secret({ size: 20 }).base32;
		await tx.update(users).set({ totp_secret_enc: encrypt(secret) }).where(eq(users.id, userId));
		return { secret, email: user.email };
	});
	return { secret, qr: await toDataURL(totpOf(secret, email).toString(), { margin: 1, width: 200 }) };
}

/** 인증번호를 확인한다. 맞으면 null, 틀리면 이유를 돌려준다. */
export async function submitCode(
	userId: number,
	tokenHash: string,
	code: string,
	now = new Date()
): Promise<string | null> {
	return db().transaction(async (tx) => {
		const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
		if (!user?.totp_secret_enc) return '2단계 인증을 다시 등록하세요.';
		if (user.totp_locked_until && user.totp_locked_until > now)
			return `${MAX_FAILS}번 틀려 ${LOCK_MINUTES}분 동안 막았습니다. 잠시 뒤에 다시 입력하세요.`;

		const step = checkCode(
			decrypt(user.totp_secret_enc),
			code.trim(),
			user.totp_last_step,
			now.getTime()
		);
		if (step === null) {
			const fails = user.totp_fail_count + 1;
			const locked = fails >= MAX_FAILS;
			await tx
				.update(users)
				.set({
					totp_fail_count: locked ? 0 : fails,
					totp_locked_until: locked ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null
				})
				.where(eq(users.id, userId));
			return locked
				? `${MAX_FAILS}번 틀려 ${LOCK_MINUTES}분 동안 막았습니다. 잠시 뒤에 다시 입력하세요.`
				: `인증번호가 맞지 않습니다. 새 번호로 다시 입력하세요. (${fails}/${MAX_FAILS})`;
		}

		await tx
			.update(users)
			.set({
				totp_last_step: step,
				totp_fail_count: 0,
				totp_locked_until: null,
				totp_confirmed_at: user.totp_confirmed_at ?? now
			})
			.where(eq(users.id, userId));
		if (!user.totp_confirmed_at)
			await audit(tx, { userId, source: 'web' }, {
				table: 'users',
				rowId: userId,
				action: 'mfa_enroll'
			});
		await passMfa(tx, tokenHash);
		return null;
	});
}

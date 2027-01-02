import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { db, type Tx } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';

const COOKIE = 'erp_session';
const IDLE = sql`interval '16 hours'`;
const MAX = sql`interval '7 days'`;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** 로그인할 때마다 새 세션을 만든다. 끝내지 못한 2단계 인증 등록은 처음부터 다시 한다. */
export async function createSession(tx: Tx, userId: number): Promise<string> {
	const token = randomBytes(32).toString('base64url');
	await tx
		.delete(sessions)
		.where(
			or(
				lt(sessions.last_seen_at, sql`now() - ${IDLE}`),
				lt(sessions.created_at, sql`now() - ${MAX}`)
			)
		);
	await tx
		.update(users)
		.set({ totp_secret_enc: null })
		.where(and(eq(users.id, userId), isNull(users.totp_confirmed_at)));
	await tx.insert(sessions).values({ token_hash: hash(token), user_id: userId });
	await tx.update(users).set({ last_login_at: sql`now()` }).where(eq(users.id, userId));
	return token;
}

/** 쓰지 않은 지 16시간, 로그인한 지 7일이 지난 세션은 없는 것으로 본다. */
export async function findSession(token: string | undefined) {
	if (!token) return null;
	const [row] = await db()
		.select({
			token_hash: sessions.token_hash,
			mfa_passed: sessions.mfa_passed,
			stale: sql<boolean>`${sessions.last_seen_at} < now() - interval '1 minute'`,
			user: users
		})
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.user_id))
		.where(
			and(
				eq(sessions.token_hash, hash(token)),
				sql`${sessions.last_seen_at} > now() - ${IDLE}`,
				sql`${sessions.created_at} > now() - ${MAX}`
			)
		);
	if (row?.stale)
		await db()
			.update(sessions)
			.set({ last_seen_at: sql`now()` })
			.where(eq(sessions.token_hash, row.token_hash));
	return row ?? null;
}

export const deleteSession = (tokenHash: string) =>
	db().delete(sessions).where(eq(sessions.token_hash, tokenHash));

export const passMfa = (tx: Tx, tokenHash: string) =>
	tx.update(sessions).set({ mfa_passed: true }).where(eq(sessions.token_hash, tokenHash));

export const readSessionCookie = (cookies: Cookies) => cookies.get(COOKIE);
export const writeSessionCookie = (cookies: Cookies, token: string, secure: boolean) =>
	cookies.set(COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		maxAge: 7 * 24 * 60 * 60
	});
export const clearSessionCookie = (cookies: Cookies, secure: boolean) =>
	cookies.delete(COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure });

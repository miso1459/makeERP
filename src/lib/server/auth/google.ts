import { decodeIdToken, generateCodeVerifier, generateState, Google } from 'arctic';
import { AppError } from '../errors.ts';
import { env } from '../env.ts';

export type GoogleProfile = { sub: string; email: string; name: string };

const client = (origin: string) =>
	new Google(env().googleClientId, env().googleClientSecret, `${origin}/login/google/callback`);

/** 구글로 보낼 주소와, 돌아왔을 때 맞춰 볼 값을 만든다. */
export function startGoogle(origin: string) {
	const check = {
		state: generateState(),
		verifier: generateCodeVerifier(),
		nonce: generateState()
	};
	const url = client(origin).createAuthorizationURL(check.state, check.verifier, [
		'openid',
		'email',
		'profile'
	]);
	url.searchParams.set('nonce', check.nonce);
	url.searchParams.set('prompt', 'select_account');
	return { url, check };
}

/** ID 토큰은 구글 서버에서 TLS로 직접 받으므로 서명 대신 내용만 검사한다. */
export async function finishGoogle(origin: string, code: string, check: { verifier: string; nonce: string }) {
	const tokens = await client(origin).validateAuthorizationCode(code, check.verifier);
	return verifyClaims(decodeIdToken(tokens.idToken()), env().googleClientId, check.nonce);
}

export function verifyClaims(
	claims: object,
	clientId: string,
	nonce: string,
	now = Date.now()
): GoogleProfile {
	const c = claims as Record<string, unknown>;
	const valid =
		(c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com') &&
		c.aud === clientId &&
		typeof c.exp === 'number' &&
		c.exp * 1000 > now &&
		c.nonce === nonce &&
		typeof c.sub === 'string' &&
		c.sub !== '';
	if (!valid) throw new AppError('구글 로그인 정보를 확인할 수 없습니다. 다시 로그인하세요.');
	if (c.email_verified !== true || typeof c.email !== 'string')
		throw new AppError('이메일을 확인한 구글 계정만 쓸 수 있습니다.');
	return {
		sub: c.sub as string,
		email: c.email,
		name: typeof c.name === 'string' && c.name ? c.name : c.email
	};
}

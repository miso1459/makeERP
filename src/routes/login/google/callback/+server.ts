import { redirect } from '@sveltejs/kit';
import { finishGoogle } from '#lib/server/auth/google.ts';
import { loginWithGoogle } from '#lib/server/auth/login.ts';
import { writeSessionCookie } from '#lib/server/auth/session.ts';
import { AppError } from '#lib/server/errors.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, cookies }) => {
	const saved = cookies.get('erp_oauth');
	cookies.delete('erp_oauth', { path: '/login/google' });
	let message = '구글 로그인을 마치지 못했습니다. 다시 로그인하세요.';
	try {
		const check = JSON.parse(saved ?? 'null') as Record<'state' | 'verifier' | 'nonce', string> | null;
		const code = url.searchParams.get('code');
		if (check && code && url.searchParams.get('state') === check.state) {
			const profile = await finishGoogle(url.origin, code, check);
			const token = await loginWithGoogle(profile, locals.where.localhost);
			writeSessionCookie(cookies, token, locals.where.secure);
			message = '';
		}
	} catch (problem) {
		if (problem instanceof AppError) message = problem.message;
		else console.error('구글 로그인 오류', problem);
	}
	redirect(303, message ? `/login?message=${encodeURIComponent(message)}` : '/');
};

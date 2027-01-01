import { redirect } from '@sveltejs/kit';
import { startGoogle } from '#lib/server/auth/google.ts';
import { env } from '#lib/server/env.ts';
import { LOCAL_PORT } from '#lib/server/net.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url, cookies }) => {
	if (!env().googleClientId) redirect(303, '/login');
	// 구글에는 localhost만 등록한다. 127.0.0.1은 쿠키가 달라 먼저 옮겨 간다.
	if (!locals.where.secure && url.hostname !== 'localhost')
		redirect(303, `http://localhost:${LOCAL_PORT}/login/google`);

	const { url: target, check } = startGoogle(url.origin);
	cookies.set('erp_oauth', JSON.stringify(check), {
		path: '/login/google',
		httpOnly: true,
		sameSite: 'lax',
		secure: locals.where.secure,
		maxAge: 600
	});
	redirect(303, target);
};

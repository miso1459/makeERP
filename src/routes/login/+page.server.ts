import { redirect, type Actions } from '@sveltejs/kit';
import { writeSessionCookie } from '#lib/server/auth/session.ts';
import { loginAsTester, needsFirstAdmin } from '#lib/server/auth/login.ts';
import { db } from '#lib/server/db/index.ts';
import { env } from '#lib/server/env.ts';
import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) redirect(303, locals.waiting ? `/login/${locals.waiting}` : '/');
	return {
		host: url.hostname,
		localhost: locals.where.localhost,
		testLogin: env().testLogin && locals.where.localhost,
		google: env().googleClientId !== '',
		first: await needsFirstAdmin(db()),
		message: url.searchParams.get('message')
	};
};

export const actions: Actions = {
	test: async ({ locals, cookies }) => {
		if (!env().testLogin || !locals.where.localhost)
			error(403, '테스트 로그인은 서버에서 localhost로 접속했을 때만 쓸 수 있습니다.');
		writeSessionCookie(cookies, await loginAsTester(), locals.where.secure);
		redirect(303, '/');
	}
};

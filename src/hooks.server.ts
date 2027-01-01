import { dev } from '$app/env';
import { error, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { clearSessionCookie, deleteSession, findSession, readSessionCookie } from '#lib/server/auth/session.ts';
import { db } from '#lib/server/db/index.ts';
import { env } from '#lib/server/env.ts';
import { systemMenuAllowed, whereFrom } from '#lib/server/net.ts';
import { combine, isAnyAdmin, loadGrants, requireScreen } from '#lib/server/permissions.ts';
import { networkRule } from '#lib/server/settings.ts';
import { MODULES, screenOfPath } from '#lib/screens.ts';

export const init: ServerInit = () => {
	try {
		env();
	} catch (problem) {
		console.error((problem as Error).message);
		process.exit(1);
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	const { locals } = event;
	locals.user = null;
	locals.sessionHash = null;
	locals.permissions = null;
	locals.waiting = null;
	locals.where = whereFrom(event, dev);
	locals.systemAllowed = false;

	const token = readSessionCookie(event.cookies);
	const session = await findSession(token);
	// 테스트 관리자는 요청마다 조건을 다시 확인하고, 맞지 않으면 세션을 끝낸다.
	const testerBlocked = session?.user.is_test && !(env().testLogin && locals.where.localhost);
	if (session && (session.user.status === 'suspended' || testerBlocked)) {
		await deleteSession(session.token_hash);
		clearSessionCookie(event.cookies, locals.where.secure);
	} else if (session) {
		const grants = await loadGrants(db(), session.user.id);
		const rule = await networkRule(db());
		locals.user = session.user;
		locals.sessionHash = session.token_hash;
		const mfaNeeded =
			!session.user.is_test &&
			(rule.mfa_target === 'all' || (rule.mfa_target === 'admin' && isAnyAdmin(grants)));
		if (session.user.status === 'pending') locals.waiting = 'pending';
		else if (mfaNeeded && !session.mfa_passed) locals.waiting = 'mfa';
		else {
			locals.permissions = combine(grants);
			locals.systemAllowed = systemMenuAllowed(rule, locals.where);
		}
	}

	if (event.route.id?.startsWith('/(app)')) {
		if (!locals.user) redirect(303, '/login');
		if (locals.waiting) redirect(303, `/login/${locals.waiting}`);
		// 주소를 %69tems처럼 써도 같은 화면으로 열리므로, 주소가 아니라 찾은 경로로 권한을 정한다.
		const path = event.route.id
			.replace('/(app)', '')
			.replace(/\[(\w+)(=\w+)?\]/g, (_, name: string) => (event.params as Record<string, string>)[name] ?? '');
		const screen = screenOfPath(path);
		if (!screen && MODULES.some((m) => path.startsWith(`/${m.id}/`))) error(404, '없는 화면입니다.');
		if (screen) {
			if (screen.module === 'system' && !locals.systemAllowed)
				error(403, '시스템 메뉴는 허용된 사내 주소에서만 열 수 있습니다.');
			requireScreen(event, screen.id, 'read');
		}
	}

	const response = await resolve(event);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	// 로그인한 화면을 브라우저나 프록시가 저장하지 않게 한다.
	if (locals.user) response.headers.set('Cache-Control', 'private, no-store');
	return response;
};

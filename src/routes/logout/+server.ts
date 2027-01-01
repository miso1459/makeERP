import { redirect } from '@sveltejs/kit';
import { clearSessionCookie, deleteSession } from '#lib/server/auth/session.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, cookies }) => {
	if (locals.sessionHash) await deleteSession(locals.sessionHash);
	clearSessionCookie(cookies, locals.where.secure);
	redirect(303, '/login');
};

import { fail, redirect, type Actions } from '@sveltejs/kit';
import { enrollment, submitCode } from '#lib/server/auth/totp.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user || locals.waiting !== 'mfa') redirect(303, '/');
	return {
		enroll: locals.user.totp_confirmed_at ? null : await enrollment(locals.user.id)
	};
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		if (!locals.user || !locals.sessionHash || locals.waiting !== 'mfa') redirect(303, '/');
		const code = String((await request.formData()).get('code') ?? '');
		const message = await submitCode(locals.user.id, locals.sessionHash, code);
		if (message) return fail(400, { message });
		redirect(303, '/');
	}
};

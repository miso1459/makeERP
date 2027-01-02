import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user || locals.waiting !== 'pending') redirect(303, '/');
	return { email: locals.user.email };
};

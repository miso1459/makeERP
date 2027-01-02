import { db } from '#lib/server/db/index.ts';
import { homeCounts } from '#lib/server/queries/home.ts';
import { homeNotices, readNotice } from '#lib/server/queries/notices.ts';
import { AppError } from '#lib/server/errors.ts';
import { fail, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
	counts: await homeCounts(db(), locals.permissions!),
	notices: await homeNotices(db())
});

export const actions = {
	/** 공지사항의 내용. 로그인한 사람은 누구나 본다. */
	notice: async ({ request }) => {
		const { id } = JSON.parse(String((await request.formData()).get('json') ?? '{}'));
		try {
			return { result: await readNotice(db(), Number(id) || 0) };
		} catch (problem) {
			if (!(problem instanceof AppError)) throw problem;
			return fail(problem.status, { message: problem.message, fields: {} });
		}
	}
} satisfies Actions;

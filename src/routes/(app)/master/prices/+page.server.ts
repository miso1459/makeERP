import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { today } from '#lib/server/input.ts';
import { addPrice, listPrices, removePrice } from '#lib/server/master/prices.ts';
import type { PageServerLoad } from './$types';

// 단가를 볼 수 없는 사람은 hooks에서 이 화면에 들어오지 못한다.
export const load: PageServerLoad = async ({ locals }) => ({
	rows: await listPrices(db()),
	today: today(),
	writable: locals.permissions!.prices.scope === 'write'
});

export const actions = {
	save: screenAction('prices', 'write', (input, { actor }) => addPrice(actor, input)),
	remove: screenAction('prices', 'write', (input, { actor }) => removePrice(actor, input))
};

import { AUTO_CONFIRM, isAuto } from '#lib/doc-kinds.ts';
import { screenAction } from '#lib/server/action.ts';
import { db } from '#lib/server/db/index.ts';
import { serverSubnets } from '#lib/server/net.ts';
import { listNetworks, loadSettings } from '#lib/server/settings.ts';
import { saveSettings } from '#lib/server/system/settings.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const row = await loadSettings(db());
	return {
		settings: {
			id: row.id,
			version: row.version,
			mfa_target: row.mfa_target,
			system_external: row.system_external,
			allow_server_subnet: row.allow_server_subnet,
			auto_confirm: Object.fromEntries(AUTO_CONFIRM.map((a) => [a.id, isAuto(a.id, row.auto_confirm)])),
			networks: (await listNetworks(db())).map(({ id, name, cidr }) => ({ id, name, cidr }))
		},
		subnets: serverSubnets(),
		address: locals.where.localhost ? '서버에서 직접 접속' : (locals.where.address ?? '알 수 없음'),
		addable: locals.where.localhost ? null : locals.where.address,
		writable: locals.permissions!.settings.scope === 'write'
	};
};

export const actions = {
	save: screenAction('settings', 'write', (input, { actor, event }) =>
		saveSettings(actor, input, event.locals.where)
	)
};

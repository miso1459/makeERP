import { asc } from 'drizzle-orm';
import { AUTO_CONFIRM, isAuto } from '#lib/doc-kinds.ts';
import { screenAction } from '#lib/server/action.ts';
import { auditOf } from '#lib/server/audit.ts';
import { db } from '#lib/server/db/index.ts';
import { allowed_networks } from '#lib/server/db/schema.ts';
import { serverSubnets } from '#lib/server/net.ts';
import { loadSettings } from '#lib/server/settings.ts';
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
			qty_scale: row.qty_scale,
			price_scale: row.price_scale,
			amount_scale: row.amount_scale,
			networks: await db()
				.select({ id: allowed_networks.id, name: allowed_networks.name, cidr: allowed_networks.cidr, audit: auditOf('allowed_networks') })
				.from(allowed_networks)
				.orderBy(asc(allowed_networks.id))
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

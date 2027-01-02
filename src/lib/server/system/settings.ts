import { AUTO_CONFIRM } from '../../doc-kinds.ts';
import { FORMAT_LIMITS } from '../../formats.ts';
import type { Actor } from '../audit.ts';
import { deleteRow, insertRow, lockRow, save, updateRow } from '../crud.ts';
import { allowed_networks, settings } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { Input } from '../input.ts';
import { normalizeCidr, systemMenuAllowed } from '../net.ts';
import { listNetworks } from '../settings.ts';

type Where = { localhost: boolean; address: string | null };

export function saveSettings(actor: Actor, data: Record<string, unknown>, where: Where) {
	const input = new Input(data);
	const id = input.id('id', '설정');
	const version = input.int('version', '버전');
	const mfa_target = input.choice('mfa_target', '2단계 인증', ['none', 'admin', 'all']);
	const system_external = input.bool('system_external');
	const allow_server_subnet = input.bool('allow_server_subnet');
	const qty_scale = input.int('qty_scale', '수량 자릿수', { max: FORMAT_LIMITS.qty });
	const price_scale = input.int('price_scale', '단가 자릿수', { max: FORMAT_LIMITS.price });
	const amount_scale = input.int('amount_scale', '금액 자릿수', { max: FORMAT_LIMITS.amount });
	const given = (data.auto_confirm ?? {}) as Record<string, unknown>;
	const auto_confirm = Object.fromEntries(AUTO_CONFIRM.map((a) => [a.id, given[a.id] === true]));

	const networks = (Array.isArray(data.networks) ? data.networks : []).map((row) => {
		const line = new Input(row);
		const name = line.text('name', '이름', { required: true, max: 50 });
		const text = line.text('cidr', '주소', { required: true, max: 60 });
		const cidr = normalizeCidr(text);
		if (text && !cidr) line.fail('cidr', `"${text}"은 IP 주소나 대역이 아닙니다.`);
		if (cidr?.endsWith('/0')) line.fail('cidr', '모든 주소를 뜻하는 대역은 넣을 수 없습니다.');
		line.done();
		return { id: line.optionalId('id', '주소'), name, cidr: cidr! };
	});
	input.done();

	return save(async (tx) => {
		const before = await lockRow(tx, settings, id, version);
		const old = await listNetworks(tx);
		for (const row of old)
			if (!networks.some((n) => n.id === row.id)) await deleteRow(tx, actor, allowed_networks, row);
		for (const row of networks) {
			const same = old.find((o) => o.id === row.id);
			if (!same) await insertRow(tx, actor, allowed_networks, { name: row.name, cidr: row.cidr });
			else if (same.name !== row.name || same.cidr !== row.cidr)
				await updateRow(tx, actor, allowed_networks, same, { name: row.name, cidr: row.cidr });
		}
		await updateRow(tx, actor, settings, before, {
			mfa_target,
			system_external,
			allow_server_subnet,
			auto_confirm,
			qty_scale,
			price_scale,
			amount_scale
		});
		const rule = { system_external, allow_server_subnet, networks: networks.map((n) => n.cidr) };
		if (!systemMenuAllowed(rule, where))
			throw new AppError(
				'이대로 저장하면 지금 접속한 주소에서 시스템 메뉴를 열 수 없습니다. 지금 주소를 먼저 추가하세요.'
			);
	});
}

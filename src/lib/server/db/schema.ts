import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = () => bigint({ mode: 'number' });
const at = () => timestamp({ withTimezone: true, mode: 'date' });

/** 모든 편집 테이블이 갖는 열 */
const editable = () => ({
	id: id(),
	remark: text().notNull().default(''),
	created_by: ref().references((): AnyPgColumn => users.id),
	created_at: at().notNull().defaultNow(),
	modified_by: ref().references((): AnyPgColumn => users.id),
	modified_at: at().notNull().defaultNow(),
	version: integer().notNull().default(1)
});
const active = () => ({ is_active: boolean().notNull().default(true) });

/** 값이 목록 안에 있는지 검사하는 제약 */
const oneOf = (name: string, column: AnyPgColumn, values: string[]) =>
	check(name, sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`);

// ── 사용자와 권한 ─────────────────────────────────────────────

export const users = pgTable(
	'users',
	{
		...editable(),
		google_sub: text().unique(),
		email: text().notNull(),
		name: text().notNull(),
		kind: text().notNull().default('internal'),
		partner_id: ref().references((): AnyPgColumn => partners.id),
		status: text().notNull().default('pending'),
		is_test: boolean().notNull().default(false),
		totp_secret_enc: text(),
		totp_confirmed_at: at(),
		totp_last_step: bigint({ mode: 'number' }),
		totp_fail_count: integer().notNull().default(0),
		totp_locked_until: at(),
		last_login_at: at()
	},
	(t) => [
		oneOf('users_kind_check', t.kind, ['internal', 'external']),
		oneOf('users_status_check', t.status, ['pending', 'active', 'suspended']),
		check('users_google_sub_check', sql`${t.is_test} or ${t.google_sub} is not null`),
		uniqueIndex('users_is_test_unique').on(t.is_test).where(sql`${t.is_test}`)
	]
);

export const sessions = pgTable('sessions', {
	token_hash: text().primaryKey(),
	user_id: ref()
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	mfa_passed: boolean().notNull().default(false),
	created_at: at().notNull().defaultNow(),
	last_seen_at: at().notNull().defaultNow()
});

export const roles = pgTable(
	'roles',
	{
		...editable(),
		module: text().notNull(),
		grade: text(),
		name: text().notNull().unique('roles_name_unique')
	},
	(t) => [
		unique('roles_module_grade_unique').on(t.module, t.grade),
		oneOf('roles_module_check', t.module, [
			'sales',
			'purchase',
			'production',
			'stock',
			'quality',
			'master',
			'system'
		]),
		oneOf('roles_grade_check', t.grade, ['admin', 'user', 'viewer', 'limited'])
	]
);

export const role_screens = pgTable(
	'role_screens',
	{
		role_id: ref()
			.notNull()
			.references(() => roles.id, { onDelete: 'cascade' }),
		screen: text().notNull(),
		scope: text().notNull(),
		can_price: boolean().notNull().default(false),
		can_confirm: boolean().notNull().default(false),
		can_close: boolean().notNull().default(false),
		can_edit_others: boolean().notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.role_id, t.screen] }),
		oneOf('role_screens_scope_check', t.scope, ['read', 'write'])
	]
);

export const user_roles = pgTable(
	'user_roles',
	{
		user_id: ref()
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		role_id: ref()
			.notNull()
			.references(() => roles.id)
	},
	(t) => [primaryKey({ columns: [t.user_id, t.role_id] })]
);

export const settings = pgTable(
	'settings',
	{
		...editable(),
		only_one: boolean().notNull().default(true).unique('settings_only_one_unique'),
		mfa_target: text().notNull().default('none'),
		system_external: boolean().notNull().default(false),
		allow_server_subnet: boolean().notNull().default(true),
		auto_confirm: jsonb().$type<Record<string, boolean>>().notNull(),
		/** 숫자 포맷: 소수 자릿수 */
		qty_scale: integer().notNull().default(2),
		price_scale: integer().notNull().default(2),
		amount_scale: integer().notNull().default(0)
	},
	(t) => [
		check('settings_scale_check', sql`${t.qty_scale} between 0 and 6 and ${t.price_scale} between 0 and 4 and ${t.amount_scale} between 0 and 2`),
		oneOf('settings_mfa_target_check', t.mfa_target, ['none', 'admin', 'all']),
		check('settings_only_one_check', sql`${t.only_one}`)
	]
);

export const allowed_networks = pgTable('allowed_networks', {
	...editable(),
	name: text().notNull(),
	cidr: text().notNull().unique('allowed_networks_cidr_unique')
});

export const company = pgTable(
	'company',
	{
		...editable(),
		only_one: boolean().notNull().default(true).unique('company_only_one_unique'),
		name: text().notNull(),
		biz_no: text().notNull().default(''),
		ceo: text().notNull().default(''),
		address: text().notNull().default(''),
		phone: text().notNull().default('')
	},
	(t) => [check('company_only_one_check', sql`${t.only_one}`)]
);

// ── 기준정보 ──────────────────────────────────────────────────

export const items = pgTable(
	'items',
	{
		...editable(),
		...active(),
		code: text().notNull().unique('items_code_unique'),
		name: text().notNull(),
		spec: text().notNull().default(''),
		category: text().notNull(),
		unit: text().notNull(),
		procurement: text().notNull(),
		issue_method: text(),
		allow_negative: boolean().notNull().default(false),
		inspect_in: boolean().notNull().default(false),
		inspect_final: boolean().notNull().default(false),
		inspect_ship: boolean().notNull().default(false),
		lot_mode: text().notNull().default('none'),
		lot_date_format: text(),
		lot_use_seq: boolean(),
		shelf_days: integer(),
		safety_stock: numeric({ precision: 18, scale: 6 }),
		/** 품목별공정이 없을 때 쓰는 공정 */
		standard_routing_id: ref().references((): AnyPgColumn => standard_routings.id)
	},
	(t) => [
		oneOf('items_category_check', t.category, ['product', 'semi', 'raw', 'sub']),
		oneOf('items_procurement_check', t.procurement, ['buy', 'make', 'outsource']),
		oneOf('items_issue_method_check', t.issue_method, ['by_process', 'first', 'last']),
		check(
			'items_issue_method_make_check',
			sql`(${t.procurement} = 'make') = (${t.issue_method} is not null)`
		),
		oneOf('items_lot_mode_check', t.lot_mode, ['none', 'auto', 'manual']),
		oneOf('items_lot_date_format_check', t.lot_date_format, ['YYYYMMDD', 'YYMMDD']),
		check(
			'items_lot_auto_check',
			sql`(${t.lot_mode} = 'auto') = (${t.lot_date_format} is not null and ${t.lot_use_seq} is not null)`
		),
		index('items_standard_routing_index').on(t.standard_routing_id),
		check('items_standard_routing_check', sql`${t.procurement} <> 'buy' or ${t.standard_routing_id} is null`),
		check('items_shelf_days_check', sql`${t.shelf_days} > 0`),
		check('items_safety_stock_check', sql`${t.safety_stock} >= 0`)
	]
);

export const item_units = pgTable(
	'item_units',
	{
		...editable(),
		item_id: ref()
			.notNull()
			.references(() => items.id, { onDelete: 'cascade' }),
		unit: text().notNull(),
		factor: numeric({ precision: 18, scale: 6 }).notNull(),
		/** 켜면 1 재고 단위 = factor unit, 끄면 1 unit = factor 재고 단위 */
		per_base: boolean().notNull().default(false)
	},
	(t) => [
		unique('item_units_item_unit_unique').on(t.item_id, t.unit),
		check('item_units_factor_check', sql`${t.factor} > 0`)
	]
);

/** 1 unit = factor base_unit. 재고 단위가 둘 중 하나인 모든 품목에 적용한다. */
export const unit_conversions = pgTable(
	'unit_conversions',
	{
		...editable(),
		unit: text().notNull(),
		factor: numeric({ precision: 18, scale: 6 }).notNull(),
		base_unit: text().notNull()
	},
	(t) => [
		unique('unit_conversions_unit_base_unique').on(t.unit, t.base_unit),
		check('unit_conversions_factor_check', sql`${t.factor} > 0`),
		check('unit_conversions_unit_check', sql`${t.unit} <> ${t.base_unit}`)
	]
);

export const partners = pgTable(
	'partners',
	{
		...editable(),
		...active(),
		code: text().notNull().unique('partners_code_unique'),
		name: text().notNull(),
		biz_no: text().notNull().default(''),
		is_customer: boolean().notNull().default(false),
		is_supplier: boolean().notNull().default(false),
		is_subcontractor: boolean().notNull().default(false),
		no_return_free: boolean().notNull().default(false)
	},
	(t) => [
		check(
			'partners_role_check',
			sql`${t.is_customer} or ${t.is_supplier} or ${t.is_subcontractor}`
		)
	]
);

export const warehouses = pgTable(
	'warehouses',
	{
		...editable(),
		...active(),
		code: text().notNull().unique('warehouses_code_unique'),
		name: text().notNull(),
		kind: text().notNull().default('own'),
		partner_id: ref()
			.unique('warehouses_partner_unique')
			.references(() => partners.id)
	},
	(t) => [
		check(
			'warehouses_kind_check',
			sql`(${t.kind} = 'own' and ${t.partner_id} is null) or (${t.kind} = 'subcontractor' and ${t.partner_id} is not null)`
		)
	]
);

export const processes = pgTable('processes', {
	...editable(),
	...active(),
	code: text().notNull().unique('processes_code_unique'),
	name: text().notNull()
});

export const defect_types = pgTable('defect_types', {
	...editable(),
	...active(),
	code: text().notNull().unique('defect_types_code_unique'),
	name: text().notNull()
});

/** (item_id, seq) 유일 제약은 순서를 맞바꿀 수 있게 0001_constraints.sql에서 만든다. */
export const item_processes = pgTable(
	'item_processes',
	{
		...editable(),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		seq: integer().notNull(),
		process_id: ref()
			.notNull()
			.references(() => processes.id),
		inspect: boolean().notNull().default(false)
	},
	(t) => [check('item_processes_seq_check', sql`${t.seq} > 0`)]
);

/** 여러 품목이 함께 쓰는 공정 목록. name이 품목등록에서 고르는 별칭이다. */
export const standard_routings = pgTable('standard_routings', {
	...editable(),
	...active(),
	name: text().notNull().unique('standard_routings_name_unique')
});

/** (standard_routing_id, seq) 유일 제약은 0007에서 만든다. */
export const standard_routing_lines = pgTable(
	'standard_routing_lines',
	{
		...editable(),
		standard_routing_id: ref()
			.notNull()
			.references(() => standard_routings.id, { onDelete: 'cascade' }),
		seq: integer().notNull(),
		process_id: ref()
			.notNull()
			.references(() => processes.id),
		inspect: boolean().notNull().default(false)
	},
	(t) => [check('standard_routing_lines_seq_check', sql`${t.seq} > 0`)]
);

/** 기간 겹침 제약은 0001_constraints.sql에서 만든다. loss_rate는 비율이다(1% = 0.01). */
export const bom_lines = pgTable(
	'bom_lines',
	{
		...editable(),
		...active(),
		parent_id: ref()
			.notNull()
			.references(() => items.id),
		child_id: ref()
			.notNull()
			.references(() => items.id),
		qty: numeric({ precision: 18, scale: 6 }).notNull(),
		loss_rate: numeric({ precision: 7, scale: 4 }).notNull().default('0'),
		supply: text(),
		/** 사용 공정. 품목에 적용되는 공정에서 process_id가 process_nth번째로 나오는 것 */
		process_id: ref().references(() => processes.id),
		process_nth: integer(),
		start_date: date({ mode: 'string' }).notNull(),
		end_date: date({ mode: 'string' })
	},
	(t) => [
		index('bom_lines_child_index').on(t.child_id),
		oneOf('bom_lines_supply_check', t.supply, ['free', 'paid']),
		check('bom_lines_process_check', sql`(${t.process_id} is null) = (${t.process_nth} is null) and ${t.process_nth} > 0`),
		check('bom_lines_self_check', sql`${t.parent_id} <> ${t.child_id}`),
		check('bom_lines_qty_check', sql`${t.qty} > 0`),
		check('bom_lines_loss_rate_check', sql`${t.loss_rate} >= 0`),
		check('bom_lines_period_check', sql`${t.end_date} >= ${t.start_date}`)
	]
);

export const part_lists = pgTable(
	'part_lists',
	{
		...editable(),
		...active(),
		partner_id: ref()
			.notNull()
			.references(() => partners.id),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		no_return_free: boolean().notNull().default(false)
	},
	(t) => [unique('part_lists_partner_item_unique').on(t.partner_id, t.item_id)]
);

export const part_list_lines = pgTable(
	'part_list_lines',
	{
		...editable(),
		part_list_id: ref()
			.notNull()
			.references(() => part_lists.id, { onDelete: 'cascade' }),
		child_id: ref()
			.notNull()
			.references(() => items.id),
		qty: numeric({ precision: 18, scale: 6 }).notNull(),
		loss_rate: numeric({ precision: 7, scale: 4 }).notNull().default('0'),
		supply: text().notNull(),
		start_date: date({ mode: 'string' }).notNull(),
		end_date: date({ mode: 'string' })
	},
	(t) => [
		oneOf('part_list_lines_supply_check', t.supply, ['free', 'paid']),
		check('part_list_lines_qty_check', sql`${t.qty} > 0`),
		check('part_list_lines_loss_rate_check', sql`${t.loss_rate} >= 0`),
		check('part_list_lines_period_check', sql`${t.end_date} >= ${t.start_date}`)
	]
);

export const prices = pgTable(
	'prices',
	{
		...editable(),
		partner_id: ref()
			.notNull()
			.references(() => partners.id),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		unit: text().notNull(),
		direction: text().notNull(),
		start_date: date({ mode: 'string' }).notNull(),
		price: numeric({ precision: 18, scale: 4 }).notNull(),
		/** 이 단가를 만든 전표 줄과, 그때 바뀌기 전 단가. 확정을 취소할 때 되돌린다. */
		source_line_id: ref().references((): AnyPgColumn => doc_lines.id),
		prev_price: numeric({ precision: 18, scale: 4 })
	},
	(t) => [
		index('prices_source_index').on(t.source_line_id),
		unique('prices_key_unique').on(
			t.partner_id,
			t.item_id,
			t.unit,
			t.direction,
			t.start_date
		),
		oneOf('prices_direction_check', t.direction, ['purchase', 'sale']),
		check('prices_price_check', sql`${t.price} >= 0`)
	]
);

// ── 전표 ─────────────────────────────────────────────

const qty = () => numeric({ precision: 18, scale: 6 });
const money = () => numeric({ precision: 18, scale: 2 });
const day = () => date({ mode: 'string' });

/** 홈 화면에 보이는 공지사항 */
export const notices = pgTable('notices', {
	...editable(),
	title: text().notNull(),
	body: text().notNull().default(''),
	posted_on: day().notNull(),
	/** 비어 있으면 계속 보인다. */
	until_on: day(),
	is_pinned: boolean().notNull().default(false)
});

/** 모든 전표의 머리글. 종류(kind)는 doc-kinds.ts에 있다. */
export const docs = pgTable(
	'docs',
	{
		...editable(),
		kind: text().notNull(),
		no: text().notNull().unique(),
		doc_date: day().notNull(),
		status: text().notNull().default('draft'),
		partner_id: ref().references(() => partners.id),
		warehouse_id: ref().references(() => warehouses.id),
		to_warehouse_id: ref().references(() => warehouses.id),
		/** 잔량이 남았지만 관리자가 끝냄 */
		is_closed: boolean().notNull().default(false),
		copied_from: ref().references((): AnyPgColumn => docs.id),
		confirmed_by: ref().references(() => users.id),
		confirmed_at: at(),
		/** 저장하면서 자동확정됐거나 확정 권한 없이 확정했다. 확정 권한이 없는 사람은 이런 전표만 취소한다. */
		auto_confirmed: boolean().notNull().default(false),
		/** 출하검사를 요청한 날. 확정하면서 출고일이 바뀌어도 남는다. */
		request_date: day()
	},
	(t) => [
		index('docs_kind_index').on(t.kind, t.doc_date),
		oneOf('docs_status_check', t.status, ['draft', 'waiting', 'confirmed', 'canceled'])
	]
);

export const doc_lines = pgTable(
	'doc_lines',
	{
		...editable(),
		doc_id: ref()
			.notNull()
			.references(() => docs.id, { onDelete: 'cascade' }),
		seq: integer().notNull(),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		/** 전표 단위 수량. 조정과 실사는 조정 후 수량, 실적은 양품, 검사는 합격 */
		qty: qty().notNull(),
		bad_qty: qty(),
		/** 출하검사를 요청할 때의 수량 */
		request_qty: qty(),
		unit: text().notNull(),
		/** 재고 단위 수량 = qty × factor ÷ divisor */
		factor: qty().notNull().default('1'),
		divisor: qty().notNull().default('1'),
		/** 재고 단위 수량 */
		base_qty: qty().notNull(),
		price: numeric({ precision: 18, scale: 4 }),
		price_kind: text(),
		amount: money(),
		due_date: day(),
		/** 불러온 전표의 줄: 입고 → 발주, 반품 → 입고, 실적 → 제조오더, 검사 → 입고·실적·출고 */
		source_line_id: ref().references((): AnyPgColumn => doc_lines.id),
		part_id: ref().references((): AnyPgColumn => order_parts.id),
		step_id: ref().references((): AnyPgColumn => order_steps.id),
		stock_state: text(),
		lot_id: ref().references(() => lots.id),
		lot_no: text().notNull().default(''),
		/** 공정 실적에서 부품마다 고른 로트: { 품목 id: 로트 id } */
		lot_picks: jsonb().$type<Record<string, number>>(),
		vendor_lot: text().notNull().default(''),
		expiry: day(),
		system_qty: qty(),
		supply: text(),
		disposal: text(),
		defect_type_id: ref().references(() => defect_types.id),
		reason: text().notNull().default(''),
		/** 외주 반품 때 무상 자재를 되돌렸는지 */
		return_free: boolean(),
		closing_id: ref().references((): AnyPgColumn => closings.id)
	},
	(t) => [
		index('doc_lines_doc_index').on(t.doc_id),
		index('doc_lines_item_index').on(t.item_id),
		index('doc_lines_source_index').on(t.source_line_id),
		index('doc_lines_part_index').on(t.part_id),
		index('doc_lines_closing_index').on(t.closing_id),
		oneOf('doc_lines_price_kind_check', t.price_kind, ['final', 'provisional']),
		oneOf('doc_lines_stock_state_check', t.stock_state, ['ok', 'bad']),
		oneOf('doc_lines_supply_check', t.supply, ['free', 'paid']),
		oneOf('doc_lines_disposal_check', t.disposal, ['scrap', 'pass']),
		check('doc_lines_qty_check', sql`${t.qty} >= 0 and ${t.base_qty} >= 0 and ${t.bad_qty} >= 0`),
		check('doc_lines_divisor_check', sql`${t.divisor} > 0`),
		check('doc_lines_price_check', sql`${t.price} >= 0`)
	]
);

/** 제조오더를 확정할 때 저장하는 공정. process_id가 없으면 "생성공정"이다. */
export const order_steps = pgTable(
	'order_steps',
	{
		id: id(),
		line_id: ref()
			.notNull()
			.references((): AnyPgColumn => doc_lines.id),
		seq: integer().notNull(),
		process_id: ref().references(() => processes.id),
		name: text().notNull(),
		inspect: boolean().notNull().default(false)
	},
	(t) => [index('order_steps_line_index').on(t.line_id)]
);

/** 제조오더의 부품 사용량과 외주 발주의 사급대상 */
export const order_parts = pgTable(
	'order_parts',
	{
		id: id(),
		line_id: ref()
			.notNull()
			.references((): AnyPgColumn => doc_lines.id),
		step_id: ref().references(() => order_steps.id),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		/** 생산품 재고 단위 1에 드는 실소요량 */
		unit_qty: numeric({ precision: 24, scale: 10 }).notNull(),
		supply: text(),
		price: numeric({ precision: 18, scale: 4 })
	},
	(t) => [index('order_parts_line_index').on(t.line_id)]
);

// ── 재고 ─────────────────────────────────────────────

export const lots = pgTable(
	'lots',
	{
		id: id(),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		lot_no: text().notNull(),
		made_date: day().notNull(),
		expiry: day(),
		created_at: at().notNull().defaultNow()
	},
	(t) => [unique('lots_item_lot_no_unique').on(t.item_id, t.lot_no)]
);

/** 수불. 고치거나 지울 수 없고, 넣으면 트리거가 stock을 바꾼다. */
export const stock_ledger = pgTable(
	'stock_ledger',
	{
		id: id(),
		date: day().notNull(),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		warehouse_id: ref()
			.notNull()
			.references(() => warehouses.id),
		/** ok 가용, wait 검사대기, bad 불량, hold 출하대기 */
		state: text().notNull(),
		lot_id: ref().references(() => lots.id),
		qty: qty().notNull(),
		doc_id: ref()
			.notNull()
			.references(() => docs.id),
		line_id: ref().references(() => doc_lines.id),
		/** 취소: 되돌린 수불 */
		reverses: ref()
			.unique('stock_ledger_reverses_unique')
			.references((): AnyPgColumn => stock_ledger.id),
		/** 상계: 메운 미지정 차감 수불과 쓴 로트 */
		offset_of: ref().references((): AnyPgColumn => stock_ledger.id),
		offset_lot_id: ref().references(() => lots.id),
		created_by: ref().references(() => users.id),
		created_at: at().notNull().defaultNow()
	},
	(t) => [
		index('stock_ledger_key_index').on(t.item_id, t.warehouse_id, t.state, t.lot_id, t.date),
		index('stock_ledger_doc_index').on(t.doc_id),
		index('stock_ledger_line_index').on(t.line_id),
		index('stock_ledger_offset_index').on(t.offset_of),
		index('stock_ledger_date_index').on(t.date),
		oneOf('stock_ledger_state_check', t.state, ['ok', 'wait', 'bad', 'hold']),
		check('stock_ledger_qty_check', sql`${t.qty} <> 0`)
	]
);

/** 현재고. 트리거만 바꾼다. */
export const stock = pgTable(
	'stock',
	{
		item_id: ref()
			.notNull()
			.references(() => items.id),
		warehouse_id: ref()
			.notNull()
			.references(() => warehouses.id),
		state: text().notNull(),
		lot_id: ref().references(() => lots.id),
		qty: qty().notNull()
	},
	(t) => [
		unique('stock_key_unique').on(t.item_id, t.warehouse_id, t.state, t.lot_id).nullsNotDistinct()
	]
);

/** 월 재고 마감. 취소하면 행을 지운다. */
export const stock_closings = pgTable('stock_closings', {
	...editable(),
	month: day().notNull().unique()
});

/** 마감할 때 저장하는 월말 수량. 마감을 취소하면 함께 지운다. */
export const stock_closing_lines = pgTable(
	'stock_closing_lines',
	{
		id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
		closing_id: ref()
			.notNull()
			.references(() => stock_closings.id, { onDelete: 'cascade' }),
		item_id: ref()
			.notNull()
			.references(() => items.id),
		warehouse_id: ref()
			.notNull()
			.references(() => warehouses.id),
		state: text().notNull(),
		lot_id: ref().references(() => lots.id),
		qty: qty().notNull()
	},
	(t) => [unique('stock_closing_lines_unique').on(t.closing_id, t.item_id, t.warehouse_id, t.state, t.lot_id).nullsNotDistinct()]
);

/** 매입·매출 마감. 취소하면 행을 지운다. */
export const closings = pgTable(
	'closings',
	{
		...editable(),
		kind: text().notNull(),
		partner_id: ref()
			.notNull()
			.references(() => partners.id),
		month: day().notNull(),
		in_amount: money().notNull(),
		return_amount: money().notNull(),
		paid_amount: money().notNull(),
		carry_in: money().notNull(),
		amount: money().notNull(),
		carry_out: money().notNull()
	},
	(t) => [
		unique('closings_key_unique').on(t.kind, t.partner_id, t.month),
		oneOf('closings_kind_check', t.kind, ['purchase', 'subcontract', 'sales'])
	]
);

export const audit_log = pgTable(
	'audit_log',
	{
		id: id(),
		table_name: text().notNull(),
		row_id: text().notNull(),
		action: text().notNull(),
		before: jsonb(),
		after: jsonb(),
		user_id: ref().references(() => users.id),
		source: text().notNull(),
		at: at().notNull().defaultNow()
	},
	(t) => [index('audit_log_row_index').on(t.table_name, t.row_id)]
);

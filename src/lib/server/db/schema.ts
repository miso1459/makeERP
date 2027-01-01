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
		name: text().notNull().unique('roles_name_unique'),
		can_price: boolean().notNull().default(false),
		can_confirm: boolean().notNull().default(false),
		can_approve: boolean().notNull().default(false),
		can_edit_others: boolean().notNull().default(false)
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
		scope: text().notNull()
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
		auto_confirm: jsonb().$type<Record<string, boolean>>().notNull()
	},
	(t) => [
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
		safety_stock: numeric({ precision: 18, scale: 6 })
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
		factor: numeric({ precision: 18, scale: 6 }).notNull()
	},
	(t) => [
		unique('item_units_item_unit_unique').on(t.item_id, t.unit),
		check('item_units_factor_check', sql`${t.factor} > 0`)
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
		item_process_id: ref().references(() => item_processes.id),
		start_date: date({ mode: 'string' }).notNull(),
		end_date: date({ mode: 'string' })
	},
	(t) => [
		index('bom_lines_child_index').on(t.child_id),
		oneOf('bom_lines_supply_check', t.supply, ['free', 'paid']),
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
		price: numeric({ precision: 18, scale: 4 }).notNull()
	},
	(t) => [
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

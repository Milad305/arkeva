import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildXlsx, readSpreadsheet } from '../../src/platform/spreadsheet/index.js';
import { seedOrg, type SeededOrg } from '../fixtures/organizations.js';
import { startTestApp, type TestApp } from './support/app.js';
import { signIn } from './support/auth.js';

// برش ۴ — CBS و اتصال WBS ↔ CBS (F05؛ AC-CBS-01، ۰۴، ۰۵، ۰۶، ۰۸، ۰۹). مثال مرجع cbs.md ۹ به ریال.
// AC-CBS-07 (هزینهٔ posted) با دفتر هزینه (برش ۸)؛ AC-CBS-02، ۰۳، ۱۰ با محاسبات (برش ۶).

type UserKey = 'admin' | 'pm' | 'planner' | 'reviewer';
type ProjectKey = 'ref' | 'live' | 'imp';

let test: TestApp;
let org: SeededOrg<UserKey, ProjectKey>;
const tokens = {} as Record<UserKey, string>;
let ipCounter = 0;
const nextIp = (): string => `10.81.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const data = <T = Record<string, unknown>>(body: unknown): T => (body as { data: T }).data;
const code = (body: unknown): string => (body as { code: string }).code;
const details = (body: unknown): Record<string, unknown> => (body as { details?: Record<string, unknown> }).details ?? {};
const M = (millions: number): string => String(BigInt(Math.round(millions * 1_000_000)));

function as(user: UserKey) {
  const agent = test.http(nextIp());
  const auth = <T extends { set: (key: string, value: string) => T }>(call: T) => call.set('Authorization', `Bearer ${tokens[user]}`);
  return {
    get: (path: string) => auth(agent.get(path)),
    post: (path: string, body: object = {}) => auth(agent.post(path)).send(body),
    delete: (path: string) => auth(agent.delete(path)),
    upload: (path: string, content: string | Buffer, fields: Record<string, string>, name = 'cbs.csv') => {
      const payload = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
      let call = auth(agent.post(path)).attach('file', payload, name);
      for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
      return call;
    },
  };
}

interface CbsItem {
  id: string;
  parentId: string | null;
  code: string;
  isLeaf: boolean;
  budget: string | null;
  unitRate: string | null;
  allocated: string | null;
  unallocated: string | null;
  linkCount: number;
}
interface Issue {
  code: string;
  rule: string;
  message: string;
  cbsItemId?: string | null;
}
interface Validation {
  canApply: boolean;
  errors: Issue[];
  warnings: Issue[];
}
interface CbsDraft {
  draftRevision: number;
  items: (CbsItem & { change: string | null; budgetChanged: boolean; locks: Record<string, string> })[];
  summary: { cbsBudget: string | null; currentCbsBudget: string | null; bac: string | null; unallocated: string | null };
  validation: Validation;
  idMap?: Record<string, string>;
}
interface LinksView {
  draftRevision: number;
  leaves: { id: string; code: string; title: string; isLeaf: boolean; bac: string | null; weightInProject: number; balanced: boolean; linkCount: number }[];
  links: { wbsItemId: string; cbsItemId: string; quantity: number | null; amount: string | null; subBudget: string | null }[];
  summary: { leafCount: number; linkedCount: number; imbalancedCount: number; projectBac: string | null };
  validation: Validation | null;
  opErrors?: { index: number; code: string }[];
}

const pid = (project: ProjectKey) => org.projects[project];
const leaf = (title: string, weight: number, extra: object = {}) => ({
  title,
  weightInParent: weight,
  plannedStart: '2026-12-01',
  plannedFinish: '2027-02-01',
  measurementMethod: 'percent',
  ...extra,
});

async function revisionOf(project: ProjectKey): Promise<number> {
  return data<{ draftRevision: number }>(
    (
      await as('pm')
        .get(`/v1/projects/${pid(project)}/plan-draft/wbs`)
        .expect(200)
    ).body,
  ).draftRevision;
}

const cbsOps = (project: ProjectKey, draftRevision: number, ops: object[], user: UserKey = 'pm') =>
  as(user).post(`/v1/projects/${pid(project)}/plan-draft/cbs/ops`, { draftRevision, ops });
const linkOps = (project: ProjectKey, draftRevision: number, ops: object[], user: UserKey = 'pm') =>
  as(user).post(`/v1/projects/${pid(project)}/plan-draft/links/ops`, { draftRevision, ops });

/** مثال مرجع cbs.md ۹.۱: چهار برگ WBS (وزن در پروژه ۱۰، ۳۰، ۳۰، ۳۰) و چهار قلم CBS. */
async function buildReference(project: ProjectKey): Promise<{ wbs: Record<string, string>; cbs: Record<string, string> }> {
  const wbsSaved = await as('pm')
    .post(`/v1/projects/${pid(project)}/plan-draft/wbs/ops`, {
      draftRevision: await revisionOf(project),
      ops: [
        { type: 'add', tempId: 'g1', parentId: null, afterId: null, fields: { title: 'گود و پی', weightInParent: 40 } },
        {
          type: 'add',
          tempId: 'l111',
          parentId: 'g1',
          afterId: null,
          fields: leaf('خاکبرداری', 25, { measurementMethod: 'quantity', unit: 'm3', totalQuantity: 500 }),
        },
        { type: 'add', tempId: 'l112', parentId: 'g1', afterId: 'l111', fields: leaf('فونداسیون', 75) },
        { type: 'add', tempId: 'g2', parentId: null, afterId: 'g1', fields: { title: 'اسکلت', weightInParent: 60 } },
        { type: 'add', tempId: 'l121', parentId: 'g2', afterId: null, fields: leaf('ستون‌ها', 50) },
        { type: 'add', tempId: 'l122', parentId: 'g2', afterId: 'l121', fields: leaf('سقف', 50) },
      ],
    })
    .expect(200);
  const wbs = data<{ idMap: Record<string, string>; draftRevision: number }>(wbsSaved.body);
  const cbsSaved = await cbsOps(project, wbs.draftRevision, [
    {
      type: 'add',
      tempId: 'C1',
      parentId: null,
      item: { title: 'خاکبرداری (پیمانکار جزء)', code: 'C1', costType: 'subcontract', pricing: 'unit_rate', unit: 'm3', qty: 500, rate: M(0.2) },
    },
    {
      type: 'add',
      tempId: 'C2',
      parentId: null,
      afterId: 'C1',
      item: { title: 'بتن آماده', code: 'C2', costType: 'materials', pricing: 'unit_rate', unit: 'm3', qty: 400, rate: M(1) },
    },
    {
      type: 'add',
      tempId: 'C3',
      parentId: null,
      afterId: 'C2',
      item: { title: 'آرماتور', code: 'C3', costType: 'materials', pricing: 'unit_rate', unit: 't', qty: 6, rate: M(50) },
    },
    {
      type: 'add',
      tempId: 'C4',
      parentId: null,
      afterId: 'C3',
      item: { title: 'نیروی انسانی اسکلت', code: 'C4', costType: 'labor', pricing: 'lump_sum', lump: M(200) },
    },
  ]).expect(200);
  const cbsResult = data<CbsDraft>(cbsSaved.body);
  const cbs = cbsResult.idMap as Record<string, string>;
  const w = wbs.idMap;
  await linkOps(project, cbsResult.draftRevision, [
    { type: 'link', wbsItemId: w['l111'], cbsItemId: cbs['C1'], quantity: 500 },
    { type: 'link', wbsItemId: w['l112'], cbsItemId: cbs['C2'], quantity: 200 },
    { type: 'link', wbsItemId: w['l112'], cbsItemId: cbs['C3'], quantity: 2 },
    { type: 'link', wbsItemId: w['l121'], cbsItemId: cbs['C2'], quantity: 50 },
    { type: 'link', wbsItemId: w['l121'], cbsItemId: cbs['C3'], quantity: 2 },
    { type: 'link', wbsItemId: w['l121'], cbsItemId: cbs['C4'], amount: M(150) },
    { type: 'link', wbsItemId: w['l122'], cbsItemId: cbs['C2'], quantity: 150 },
    { type: 'link', wbsItemId: w['l122'], cbsItemId: cbs['C3'], quantity: 2 },
    { type: 'link', wbsItemId: w['l122'], cbsItemId: cbs['C4'], amount: M(50) },
  ]).expect(200);
  return { wbs: w, cbs };
}

let ref: { wbs: Record<string, string>; cbs: Record<string, string> };
let live: { wbs: Record<string, string>; cbs: Record<string, string> };

beforeAll(async () => {
  test = await startTestApp();
  const team = { pm: 'project_manager', planner: 'planner', reviewer: 'reviewer' } as const;
  org = await seedOrg(test.owner, {
    name: 'سازمان بودجه',
    users: {
      admin: { mobile: '09162000001', orgAdmin: true },
      pm: { mobile: '09162000002' },
      planner: { mobile: '09162000003' },
      reviewer: { mobile: '09162000004' },
    },
    projects: {
      ref: { code: 'PRJ-1405-601', status: 'draft', manager: 'pm', members: team },
      live: { code: 'PRJ-1405-602', name: 'برج بودجه', manager: 'pm', members: team },
      imp: { code: 'PRJ-1405-603', status: 'draft', manager: 'pm', members: team },
    },
  });
  await test.owner.query(`update project set planned_start = '2026-12-01', planned_finish = '2027-06-30' where id = any($1)`, [Object.values(org.projects)]);
  for (const key of Object.keys(org.users) as UserKey[]) tokens[key] = (await signIn(test, nextIp(), org.users[key].mobile)).accessToken;
});

afterAll(async () => {
  await test?.close();
});

describe('F05 — مثال مرجع و تخصیص (پروژهٔ پیش‌نویس)', () => {
  it('AC-CBS-01 — BAC برگ‌ها ۱۰۰، ۳۰۰، ۳۰۰، ۳۰۰ و BAC پروژه ۱۰۰۰ میلیون؛ تخصیص‌نیافته صفر', async () => {
    ref = await buildReference('ref');
    const view = data<LinksView>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('ref')}/plan-draft/links`)
          .expect(200)
      ).body,
    );
    const bac = Object.fromEntries(view.leaves.filter((item) => item.isLeaf).map((item) => [item.title, item.bac]));
    expect(bac).toEqual({ خاکبرداری: M(100), فونداسیون: M(300), ستون‌ها: M(300), سقف: M(300) });
    expect(view.summary).toMatchObject({ leafCount: 4, linkedCount: 4, imbalancedCount: 0, projectBac: M(1000) });
    // وزن در پروژه ۱۰/۳۰/۳۰/۳۰ با سهم بودجه می‌خواند (cbs.md ۵.۳)
    expect(view.leaves.filter((item) => item.isLeaf).every((item) => item.balanced)).toBe(true);

    // پروژهٔ پیش‌نویس: جاری همان لحظه همگام است (AC-PV-03)
    const tree = data<{ items: CbsItem[]; summary: Record<string, unknown> }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('ref')}/cbs`)
          .expect(200)
      ).body,
    );
    expect(tree.summary).toMatchObject({ cbsBudget: M(1000), bac: M(1000), unallocated: '0', totalBudget: M(1000) });
    expect(tree.items.find((item) => item.code === 'C3')).toMatchObject({ budget: M(300), allocated: M(300), unallocated: '0', linkCount: 3 });
    expect(tree.summary['byType']).toEqual([
      { costType: 'materials', budget: M(700), percent: 70 },
      { costType: 'labor', budget: M(200), percent: 20 },
      { costType: 'subcontract', budget: M(100), percent: 10 },
    ]);
  });

  it('AC-CBS-05 — برآورد آرماتور ۷ تن: تخصیص‌نیافته ۵۰، بودجهٔ CBS ۱۰۵۰، BAC همان ۱۰۰۰؛ هشدار W-06', async () => {
    const draft = data<CbsDraft>(
      (await cbsOps('ref', await revisionOf('ref'), [{ type: 'setPricing', id: ref.cbs['C3'], pricing: 'unit_rate', qty: 7 }]).expect(200)).body,
    );
    expect(draft.summary).toMatchObject({ cbsBudget: M(1050), bac: M(1000), unallocated: M(50) });
    expect(draft.items.find((item) => item.code === 'C3')).toMatchObject({ budget: M(350), allocated: M(300), unallocated: M(50) });
    expect(draft.validation.warnings).toContainEqual(expect.objectContaining({ code: 'cbs_unallocated', rule: 'W-06', cbsItemId: ref.cbs['C3'] }));
  });

  it('AC-CBS-04 — اتصال ۷ تن به قلم ۶ تنی: V-08 با دو پیشنهاد اصلاح', async () => {
    let revision = data<CbsDraft>(
      (await cbsOps('ref', await revisionOf('ref'), [{ type: 'setPricing', id: ref.cbs['C3'], pricing: 'unit_rate', qty: 6 }]).expect(200)).body,
    ).draftRevision;
    const linked = data<LinksView>(
      (await linkOps('ref', revision, [{ type: 'setQuantity', wbsItemId: ref.wbs['l122'], cbsItemId: ref.cbs['C3'], quantity: 3 }]).expect(200)).body,
    );
    const error = linked.validation?.errors.find((issue) => issue.code === 'cbs_over_allocated');
    expect(error).toMatchObject({ rule: 'V-08', cbsItemId: ref.cbs['C3'] });
    expect(error?.message).toContain('مقدار برآورد را به ۷ t برسانید');
    expect(error?.message).toContain('«اتصالات» کم کنید');
    revision = linked.draftRevision;
    await linkOps('ref', revision, [{ type: 'setQuantity', wbsItemId: ref.wbs['l122'], cbsItemId: ref.cbs['C3'], quantity: 2 }]).expect(200);
  });

  it('cbs.md ۵.۱ — اتصال به نقطهٔ عطف و قلم گروه رد؛ عمل ردشده کل ذخیره را نگه می‌دارد', async () => {
    const wbs = data<{ items: { id: string; isMilestone: boolean }[]; draftRevision: number }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('ref')}/plan-draft/wbs`)
          .expect(200)
      ).body,
    );
    const milestone = wbs.items.find((item) => item.isMilestone);
    const preview = data<LinksView>(
      (
        await as('pm')
          .post(`/v1/projects/${pid('ref')}/plan-draft/links/ops/preview`, {
            draftRevision: wbs.draftRevision,
            ops: [
              { type: 'unlink', wbsItemId: ref.wbs['l111'], cbsItemId: ref.cbs['C1'] },
              ...(milestone ? [{ type: 'link', wbsItemId: milestone.id, cbsItemId: ref.cbs['C1'], quantity: 1 }] : []),
              { type: 'link', wbsItemId: ref.wbs['l111'], cbsItemId: ref.cbs['C4'], amount: '0' },
            ],
          })
          .expect(200)
      ).body,
    );
    expect(preview.opErrors?.map((error) => error.code)).toEqual([...(milestone ? ['MILESTONE'] : []), 'AMOUNT_REQUIRED']);
    expect(preview.leaves.find((item) => item.title === 'خاکبرداری')?.bac).toBe('0');
    const rejected = await linkOps('ref', wbs.draftRevision, [{ type: 'link', wbsItemId: ref.wbs['g1'], cbsItemId: ref.cbs['C1'], quantity: 1 }]).expect(422);
    expect(code(rejected.body)).toBe('CBS_OP_REJECTED');
    expect(details(rejected.body)).toMatchObject({ opIndex: 0, code: 'NOT_LEAF' });
  });

  it('AC-CBS-06 — بی cbs.view_amounts هیچ مبلغی نمی‌آید؛ شمارنده‌ها و نسبت‌ها می‌آیند', async () => {
    const tree = data<{ items: CbsItem[]; summary: Record<string, unknown> }>(
      (
        await as('reviewer')
          .get(`/v1/projects/${pid('ref')}/cbs`)
          .expect(200)
      ).body,
    );
    const c3 = tree.items.find((item) => item.code === 'C3') as CbsItem;
    expect(c3).toMatchObject({ budget: null, unitRate: null, allocated: null, unallocated: null, linkCount: 3 });
    expect(tree.summary).toMatchObject({ totalBudget: null, cbsBudget: null, bac: null, contingencyReserve: null, ac: null });
    expect((tree.summary['byType'] as { budget: unknown; percent: number }[])[0]).toMatchObject({ budget: null, percent: 70 });

    const detail = data<{ links: { subBudget: unknown; quantity: number }[] }>(
      (
        await as('reviewer')
          .get(`/v1/projects/${pid('ref')}/cbs/${ref.cbs['C3']}`)
          .expect(200)
      ).body,
    );
    expect(detail.links.every((link) => link.subBudget === null && link.quantity === 2)).toBe(true);
    const links = data<LinksView>(
      (
        await as('reviewer')
          .get(`/v1/projects/${pid('ref')}/links`)
          .expect(200)
      ).body,
    );
    expect(links.summary.projectBac).toBeNull();
    expect(links.leaves.every((item) => item.bac === null)).toBe(true);
    // ناظر نسخهٔ کاری را نمی‌بیند (plan.edit_draft)
    await as('reviewer')
      .get(`/v1/projects/${pid('ref')}/plan-draft/cbs`)
      .expect(403);
    // مدیر پروژه می‌بیند
    const pm = data<{ summary: Record<string, unknown> }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('ref')}/cbs`)
          .expect(200)
      ).body,
    );
    expect(pm.summary['bac']).toBe(M(1000));
  });
});

describe('F05 ۷ — پروژهٔ فعال: بازنگری بودجه', () => {
  let requestId: string;

  it('cbs.md ۷.۲ — تغییر بودجه در پروژهٔ فعال cbs.revise_budget می‌خواهد؛ اعمال منبع budget_revision دارد', async () => {
    live = await buildReference('live');
    const revision = await revisionOf('live');
    const denied = await cbsOps('live', revision, [{ type: 'setPricing', id: live.cbs['C2'], pricing: 'unit_rate', rate: M(1.1) }], 'planner').expect(422);
    expect(details(denied.body)).toMatchObject({ code: 'BUDGET_REVISION_REQUIRED' });
    // عنوان بودجه نیست و برای برنامه‌ریز آزاد است
    await cbsOps('live', revision, [{ type: 'update', id: live.cbs['C2'], patch: { title: 'بتن آماده C25' } }], 'planner').expect(200);

    const impact = data<{ cbs?: { isBudgetRevision: boolean; budgetChange: string } }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/plan-draft/impact`)
          .expect(200)
      ).body,
    );
    expect(impact.cbs).toMatchObject({ isBudgetRevision: true, budgetChange: M(1000) });
    const applied = await as('pm')
      .post(`/v1/projects/${pid('live')}/plan-draft/apply`, { draftRevision: await revisionOf('live'), note: 'ساختار و بودجهٔ اولیه' })
      .expect(200);
    const { rows } = await test.owner.query<{ source: string; number: number }>('select source, number from plan_version where id = $1', [
      data<{ versionId: string }>(applied.body).versionId,
    ]);
    expect(rows[0]).toEqual({ source: 'budget_revision', number: 1 });
    const tree = data<{ summary: Record<string, unknown> }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/cbs`)
          .expect(200)
      ).body,
    );
    expect(tree.summary).toMatchObject({ cbsBudget: M(1000), bac: M(1000) });
  });

  it('AC-CBS-04 — اعمال بازنگری با تخصیص بیش از برآورد رد می‌شود', async () => {
    await linkOps('live', 0, [{ type: 'setQuantity', wbsItemId: live.wbs['l122'], cbsItemId: live.cbs['C3'], quantity: 3 }]).expect(200);
    const rejected = await as('pm')
      .post(`/v1/projects/${pid('live')}/plan-draft/apply`, { draftRevision: 1, note: 'آزمون تخصیص' })
      .expect(422);
    expect(code(rejected.body)).toBe('PLAN_DRAFT_INVALID');
    await as('pm')
      .delete(`/v1/projects/${pid('live')}/plan-draft`)
      .expect(200);
  });

  it('cbs.md ۷.۳ — درخواست بازنگری: اثر از سرور، NT-BUD-01 به مدیر پروژه، مبلغ برای ناظر پنهان', async () => {
    const draftProject = await as('planner')
      .post(`/v1/projects/${pid('ref')}/budget-revisions`, {
        reason: 'افزایش نرخ آهن‌آلات',
        changes: [{ cbsItemId: ref.cbs['C3'], field: 'unitRate', to: M(55) }],
      })
      .expect(409);
    expect(code(draftProject.body)).toBe('BUDGET_REVISION_NOT_ALLOWED');
    const short = await as('planner')
      .post(`/v1/projects/${pid('live')}/budget-revisions`, { reason: 'نرخ', changes: [{ cbsItemId: live.cbs['C3'], field: 'unitRate', to: M(55) }] })
      .expect(422);
    expect(code(short.body)).toBe('BUDGET_REVISION_INVALID');
    const wrongField = await as('planner')
      .post(`/v1/projects/${pid('live')}/budget-revisions`, {
        reason: 'افزایش نرخ آهن‌آلات',
        changes: [{ cbsItemId: live.cbs['C4'], field: 'unitRate', to: M(55) }],
      })
      .expect(422);
    expect(code(wrongField.body)).toBe('BUDGET_REVISION_INVALID');

    const created = data<{
      id: string;
      status: string;
      impact: { budgetChange: string; bacChange: string };
      changes: { from: string; to: string; cbsCode: string }[];
    }>(
      (
        await as('planner')
          .post(`/v1/projects/${pid('live')}/budget-revisions`, {
            reason: 'افزایش نرخ آهن‌آلات',
            changes: [{ cbsItemId: live.cbs['C3'], field: 'unitRate', from: '1', to: '۵۵٬۰۰۰٬۰۰۰' }],
          })
          .expect(201)
      ).body,
    );
    requestId = created.id;
    expect(created).toMatchObject({ status: 'pending', impact: { budgetChange: M(30), bacChange: M(30) } });
    expect(created.changes[0]).toMatchObject({ from: M(50), to: M(55), cbsCode: 'C3' });
    const { rows } = await test.owner.query("select 1 from notification where user_id = $1 and code = 'NT-BUD-01'", [org.users.pm.id]);
    expect(rows).toHaveLength(1);

    const hidden = data<{ changes: { from: unknown; to: unknown }[]; impact: { budgetChange: unknown } }[]>(
      (
        await as('reviewer')
          .get(`/v1/projects/${pid('live')}/budget-revisions?status=pending`)
          .expect(200)
      ).body,
    );
    expect(hidden[0]).toMatchObject({ changes: [{ from: null, to: null }], impact: { budgetChange: null } });
    const detail = data<{ pendingRevisionCount: number }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/cbs/${live.cbs['C3']}`)
          .expect(200)
      ).body,
    );
    expect(detail.pendingRevisionCount).toBe(1);
  });

  it('AC-CBS-08 — تأیید در حضور بازنگری کاری باز با پیام مشخص مسدود است', async () => {
    await cbsOps('live', 0, [{ type: 'update', id: live.cbs['C1'], patch: { supplier: 'شرکت خاک' } }]).expect(200);
    const blocked = await as('pm')
      .post(`/v1/projects/${pid('live')}/budget-revisions/${requestId}/approve`, { note: '' })
      .expect(409);
    expect(code(blocked.body)).toBe('PLAN_DRAFT_OPEN');
    expect(details(blocked.body)).toMatchObject({ number: 2 });
    await as('planner')
      .post(`/v1/projects/${pid('live')}/budget-revisions/${requestId}/approve`, {})
      .expect(403);
    await as('pm')
      .delete(`/v1/projects/${pid('live')}/plan-draft`)
      .expect(200);
  });

  it('AC-CBS-09 — تأیید: نسخهٔ «بازنگری بودجه» اعمال، زیربودجهٔ اتصال‌ها با نرخ تازه، تاریخچهٔ نرخ و NT-BUD-02', async () => {
    const approved = data<{ status: string; resultVersionId: string; decidedBy: { id: string } }>(
      (
        await as('pm')
          .post(`/v1/projects/${pid('live')}/budget-revisions/${requestId}/approve`, { note: 'تأیید با قرارداد تازه' })
          .expect(200)
      ).body,
    );
    expect(approved).toMatchObject({ status: 'applied', decidedBy: { id: org.users.pm.id } });
    const { rows } = await test.owner.query<{ source: string; number: number; note: string }>('select source, number, note from plan_version where id = $1', [
      approved.resultVersionId,
    ]);
    expect(rows[0]).toEqual({ source: 'budget_revision', number: 2, note: 'افزایش نرخ آهن‌آلات — تأیید با قرارداد تازه' });

    const links = data<LinksView>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/links`)
          .expect(200)
      ).body,
    );
    expect(links.links.find((link) => link.wbsItemId === live.wbs['l112'] && link.cbsItemId === live.cbs['C3'])).toMatchObject({
      quantity: 2,
      subBudget: M(110),
    });
    expect(links.summary.projectBac).toBe(M(1030));

    const detail = data<{
      rateHistory: {
        versionId: string;
        versionLabel: string;
        unitRate: string;
        previousRate: string | null;
        changePercent: number | null;
        note: string | null;
      }[];
    }>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/cbs/${live.cbs['C3']}`)
          .expect(200)
      ).body,
    );
    expect(detail.rateHistory).toEqual([
      expect.objectContaining({
        versionId: approved.resultVersionId,
        versionLabel: 'بازنگری بودجه R2',
        unitRate: M(55),
        previousRate: M(50),
        changePercent: 10,
        note: rows[0]?.note,
      }),
      expect.objectContaining({ versionLabel: 'افزوده در بازنگری بودجه R1', unitRate: M(50), previousRate: null }),
    ]);
    const { rows: notified } = await test.owner.query("select 1 from notification where user_id = $1 and code = 'NT-BUD-02'", [org.users.planner.id]);
    expect(notified).toHaveLength(1);
    const again = await as('pm')
      .post(`/v1/projects/${pid('live')}/budget-revisions/${requestId}/approve`, {})
      .expect(409);
    expect(code(again.body)).toBe('BUDGET_REVISION_DECIDED');
  });

  it('cbs.md ۷.۳ — رد درخواست یادداشت می‌خواهد', async () => {
    const created = data<{ id: string }>(
      (
        await as('planner')
          .post(`/v1/projects/${pid('live')}/budget-revisions`, {
            reason: 'کاهش مقدار بتن',
            changes: [{ cbsItemId: live.cbs['C2'], field: 'estimatedQuantity', to: '420' }],
          })
          .expect(201)
      ).body,
    );
    const short = await as('pm')
      .post(`/v1/projects/${pid('live')}/budget-revisions/${created.id}/reject`, { note: 'نه' })
      .expect(422);
    expect(code(short.body)).toBe('BUDGET_REVISION_INVALID');
    const rejected = data<{ status: string; decisionNote: string }>(
      (
        await as('pm')
          .post(`/v1/projects/${pid('live')}/budget-revisions/${created.id}/reject`, { note: 'مقدار با متره نمی‌خواند' })
          .expect(200)
      ).body,
    );
    expect(rejected).toMatchObject({ status: 'rejected', decisionNote: 'مقدار با متره نمی‌خواند' });
    const pending = data<unknown[]>(
      (
        await as('pm')
          .get(`/v1/projects/${pid('live')}/budget-revisions?status=pending`)
          .expect(200)
      ).body,
    );
    expect(pending).toHaveLength(0);
  });
});

describe('F05 ۱۰ — ورود از فایل', () => {
  const header = 'کد,عنوان,نوع هزینه,شیوهٔ قیمت,واحد,مقدار برآورد,نرخ واحد,مبلغ مقطوع,تأمین‌کننده';
  const good = [
    header,
    'C.1,مصالح,مصالح,,,,,,',
    'C.1.1,بتن,مصالح,نرخ واحد,m3,۴۰۰,1000000,,',
    'C.1.2,آرماتور,materials,نرخ واحد,t,6,50000000,,',
    'C.2,نیروی اسکلت,نیروی انسانی,مقطوع,,,,200000000,',
  ].join('\n');

  it('cbs.md ۱۰ — CBS: Excel رد، پیش‌نمایش با خطای ردیف، همه یا هیچ، سپس ورود با سلسله‌مراتب', async () => {
    const path = `/v1/projects/${pid('imp')}/plan-draft/cbs/import`;
    const revision = await revisionOf('imp');
    const excel = await as('pm')
      .upload(`${path}/preview`, good, { mode: 'replace', draftRevision: String(revision) }, 'cbs.xlsx')
      .expect(422);
    expect(code(excel.body)).toBe('CBS_IMPORT_INVALID');

    const bad = `${good}\nC.3,نامعلوم,ابزار,مقطوع,,,,1000,`;
    const preview = data<{
      rows: { code: string; errors: string[]; budget: string | null; isGroup: boolean }[];
      errorCount: number;
      itemCount: number;
      budgetTotal: string;
    }>(
      (
        await as('pm')
          .upload(`${path}/preview`, bad, { mode: 'replace', draftRevision: String(revision) })
          .expect(200)
      ).body,
    );
    expect(preview).toMatchObject({ errorCount: 1, itemCount: 5 });
    expect(preview.rows.find((row) => row.code === 'C.1')).toMatchObject({ isGroup: true, budget: null });
    expect(preview.rows.find((row) => row.code === 'C.1.1')?.budget).toBe(M(400));
    expect(preview.rows.find((row) => row.code === 'C.3')?.errors[0]).toContain('نوع هزینهٔ «ابزار»');
    await as('pm')
      .upload(`${path}/confirm`, bad, { mode: 'replace', draftRevision: String(revision) })
      .expect(422);

    const saved = data<CbsDraft>(
      (
        await as('pm')
          .upload(`${path}/confirm`, good, { mode: 'replace', draftRevision: String(revision) })
          .expect(200)
      ).body,
    );
    const byCode = new Map(saved.items.map((item) => [item.code, item]));
    expect(byCode.get('C.1')).toMatchObject({ isLeaf: false, budget: M(700) });
    expect(byCode.get('C.1.2')).toMatchObject({ parentId: byCode.get('C.1')?.id, budget: M(300) });
    expect(saved.summary.cbsBudget).toBe(M(900));
  });

  it('cbs.md ۱۰ — اتصال‌ها: اتصال‌های هر برگ فایل جایگزین می‌شوند', async () => {
    const wbs = data<{ idMap: Record<string, string>; items: { id: string; code: string }[]; draftRevision: number }>(
      (
        await as('pm')
          .post(`/v1/projects/${pid('imp')}/plan-draft/wbs/ops`, {
            draftRevision: await revisionOf('imp'),
            ops: [{ type: 'add', tempId: 'w', parentId: null, afterId: null, fields: leaf('اسکلت بتنی', 100) }],
          })
          .expect(200)
      ).body,
    );
    const leafCode = wbs.items.find((item) => item.id === wbs.idMap['w'])?.code as string;
    const csv = ['کد WBS,کد CBS,مقدار,مبلغ', `${leafCode},C.1.1,100,`, `${leafCode},C.2,,50000000`].join('\n');
    const path = `/v1/projects/${pid('imp')}/plan-draft/links/import`;
    const preview = data<{ errorCount: number; leafCount: number; budgetTotal: string }>(
      (
        await as('pm')
          .upload(`${path}/preview`, csv, { draftRevision: String(wbs.draftRevision) }, 'links.csv')
          .expect(200)
      ).body,
    );
    expect(preview).toMatchObject({ errorCount: 0, leafCount: 1, budgetTotal: M(150) });
    await as('pm')
      .upload(`${path}/confirm`, csv, { draftRevision: String(wbs.draftRevision) }, 'links.csv')
      .expect(200);
    // بار دوم همان فایل جایگزین می‌کند، نه اضافه
    const again = data<LinksView>(
      (
        await as('pm')
          .upload(`${path}/confirm`, csv, { draftRevision: String(wbs.draftRevision + 1) }, 'links.csv')
          .expect(200)
      ).body,
    );
    expect(again.leaves.find((item) => item.id === wbs.idMap['w'])).toMatchObject({ linkCount: 2, bac: M(150) });
  });

  it('AC-CBS-11 — ورود مستقیم .xlsx با سرستون غیراستاندارد، تطبیق ستون، سرگروه خودکار و دانلود قالب .xlsx', async () => {
    const base = `/v1/projects/${pid('imp')}/plan-draft/cbs/import`;
    const tpl = await as('pm')
      .get(`${base}/template`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(tpl.headers['content-type']).toContain('spreadsheetml.sheet');
    const parsedTpl = readSpreadsheet({ originalname: 'cbs-template.xlsx', buffer: tpl.body as Buffer });
    expect(parsedTpl.sheets.length).toBe(2);

    const xlsx = await buildXlsx([
      {
        name: 'فهرست بها',
        columns: [
          { header: 'پروژه نمونه مسکن' },
          { header: '' },
          { header: '' },
          { header: '' },
          { header: '' },
          { header: '' },
          { header: '' },
        ],
        rows: [
          ['شناسه قلم', 'شرح هزینه', 'دسته هزینه', 'یکا', 'حجم', 'فی واحد', 'جمع فایل'],
          ['C.10.1', 'بتن پی', 'مصالح و متریال', 'مترمکعب', 50, 2000000, 999999999],
          ['C.10.2', 'آرماتور پی', 'مصالح', 'تن', 4, 50000000, 200000000],
        ],
      },
    ]);

    const inspected = data<{
      format: string;
      suggestedCbsSheet: string;
      sheets: { name: string; headerRow: number; columns: { index: number; header: string }[] }[];
    }>((await as('pm').upload(`${base}/inspect`, xlsx, {}, 'custom.xlsx').expect(200)).body);
    expect(inspected.format).toBe('xlsx');
    expect(inspected.suggestedCbsSheet).toBe('فهرست بها');
    expect(inspected.sheets[0]?.headerRow).toBe(2);

    const rev = await revisionOf('imp');
    const customMapping = { code: 0, title: 1, costType: 2, unit: 3, qty: 4, rate: 5, fileBudget: 6 };

    const strictPreview = data<{ errorCount: number; rows: { code: string; errors: string[] }[] }>(
      (
        await as('pm')
          .upload(
            `${base}/preview`,
            xlsx,
            {
              mode: 'replace',
              draftRevision: String(rev),
              options: JSON.stringify({ cbsSheet: 'فهرست بها', headerRow: 2, mapping: customMapping, missingParentPolicy: 'error' }),
            },
            'custom.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(strictPreview.errorCount).toBeGreaterThanOrEqual(2);
    expect(strictPreview.rows.find((r) => r.code === 'C.10.1')?.errors[0]).toContain('C.10');

    const autoPreview = data<{
      errorCount: number;
      autoCreatedGroupCount: number;
      budgetTotal: string;
      rows: { code: string; autoCreated: boolean; budget: string | null; warnings: string[] }[];
    }>(
      (
        await as('pm')
          .upload(
            `${base}/preview`,
            xlsx,
            {
              mode: 'replace',
              draftRevision: String(rev),
              options: JSON.stringify({ cbsSheet: 'فهرست بها', headerRow: 2, mapping: customMapping, missingParentPolicy: 'auto_create' }),
            },
            'custom.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(autoPreview.errorCount).toBe(0);
    expect(autoPreview.autoCreatedGroupCount).toBe(1);
    expect(autoPreview.budgetTotal).toBe(M(300));
    expect(autoPreview.rows.find((r) => r.code === 'C.10')?.autoCreated).toBe(true);
    expect(autoPreview.rows.find((r) => r.code === 'C.10.1')?.warnings.some((w) => w.includes('اختلاف'))).toBe(true);

    const confirmed = data<CbsDraft & { importedItems: number }>(
      (
        await as('pm')
          .upload(
            `${base}/confirm`,
            xlsx,
            {
              mode: 'replace',
              draftRevision: String(rev),
              options: JSON.stringify({ cbsSheet: 'فهرست بها', headerRow: 2, mapping: customMapping, missingParentPolicy: 'auto_create' }),
            },
            'custom.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(confirmed.importedItems).toBe(3);
    const byCode = new Map(confirmed.items.map((item) => [item.code, item]));
    expect(byCode.get('C.10')?.isLeaf).toBe(false);
    expect(byCode.get('C.10.1')?.parentId).toBe(byCode.get('C.10')?.id);
    expect(confirmed.summary.cbsBudget).toBe(M(300));
  });

  it('AC-CBS-12 — ورود .xlsx هم‌زمان CBS و اتصالات (ستون WBS + برگهٔ دوم) و مسدودسازی بیش‌تخصیصی V-08', async () => {
    const linksView = data<LinksView>((await as('pm').get(`/v1/projects/${pid('imp')}/plan-draft/links`).expect(200)).body);
    const leafCode = linksView.leaves.find((item) => item.isLeaf)?.code as string;
    const base = `/v1/projects/${pid('imp')}/plan-draft/cbs/import`;
    const rev = linksView.draftRevision;

    const overAllocatedXlsx = await buildXlsx([
      {
        name: 'اقلام CBS',
        columns: [
          { header: 'کد' },
          { header: 'عنوان' },
          { header: 'نوع هزینه' },
          { header: 'شیوهٔ قیمت' },
          { header: 'واحد' },
          { header: 'مقدار برآورد' },
          { header: 'نرخ واحد' },
          { header: 'مبلغ مقطوع' },
          { header: 'کد WBS متصل' },
        ],
        rows: [
          ['C.20', 'مصالح سفت‌کاری', 'مصالح', '', '', '', '', '', ''],
          ['C.20.1', 'بلوک', 'مصالح', 'نرخ واحد', 'عدد', 100, 1000000, '', leafCode],
          ['C.21', 'تجهیز', 'بالاسری', 'مقطوع', '', '', '', 200000000, ''],
        ],
      },
      {
        name: 'اتصالات WBS-CBS',
        columns: [{ header: 'کد WBS' }, { header: 'کد CBS' }, { header: 'مقدار' }, { header: 'مبلغ' }],
        rows: [[leafCode, 'C.21', '', 250000000]],
      },
    ]);

    const overPreview = data<{ errorCount: number; checks: { rule: string; severity: string }[] }>(
      (
        await as('pm')
          .upload(
            `${base}/preview`,
            overAllocatedXlsx,
            { mode: 'replace', draftRevision: String(rev), options: JSON.stringify({ linkSheet: 'اتصالات WBS-CBS' }) },
            'over.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(overPreview.errorCount).toBeGreaterThan(0);
    expect(overPreview.checks.some((c) => c.rule === 'V-08' && c.severity === 'error')).toBe(true);
    await as('pm')
      .upload(
        `${base}/confirm`,
        overAllocatedXlsx,
        { mode: 'replace', draftRevision: String(rev), options: JSON.stringify({ linkSheet: 'اتصالات WBS-CBS' }) },
        'over.xlsx',
      )
      .expect(422);

    const healthyXlsx = await buildXlsx([
      {
        name: 'اقلام CBS',
        columns: [
          { header: 'کد' },
          { header: 'عنوان' },
          { header: 'نوع هزینه' },
          { header: 'شیوهٔ قیمت' },
          { header: 'واحد' },
          { header: 'مقدار برآورد' },
          { header: 'نرخ واحد' },
          { header: 'مبلغ مقطوع' },
          { header: 'کد WBS متصل' },
        ],
        rows: [
          ['C.20', 'مصالح سفت‌کاری', 'مصالح', '', '', '', '', '', ''],
          ['C.20.1', 'بلوک', 'مصالح', 'نرخ واحد', 'عدد', 100, 1000000, '', leafCode],
          ['C.21', 'تجهیز', 'بالاسری', 'مقطوع', '', '', '', 200000000, ''],
        ],
      },
      {
        name: 'اتصالات WBS-CBS',
        columns: [{ header: 'کد WBS' }, { header: 'کد CBS' }, { header: 'مقدار' }, { header: 'مبلغ' }],
        rows: [[leafCode, 'C.21', '', 200000000]],
      },
    ]);

    const saved = data<CbsDraft & { importedItems: number; importedLinks: number }>(
      (
        await as('pm')
          .upload(
            `${base}/confirm`,
            healthyXlsx,
            { mode: 'replace', draftRevision: String(rev), options: JSON.stringify({ linkSheet: 'اتصالات WBS-CBS' }) },
            'healthy.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(saved.importedItems).toBe(3);
    expect(saved.importedLinks).toBe(2);
    expect(saved.summary.cbsBudget).toBe(M(300));
    expect(saved.summary.bac).toBe(M(300));

    // W15 — inspect و دانلود قالب .xlsx اتصالات
    const linkBase = `/v1/projects/${pid('imp')}/plan-draft/links/import`;
    const linkTpl = await as('pm').get(`${linkBase}/template`).buffer(true).expect(200);
    expect(linkTpl.headers['content-type']).toContain('spreadsheetml.sheet');
    const linkInspect = data<{ suggestedSheet: string }>(
      (await as('pm').upload(`${linkBase}/inspect`, healthyXlsx, {}, 'healthy.xlsx').expect(200)).body,
    );
    expect(linkInspect.suggestedSheet).toBe('اتصالات WBS-CBS');
  });

  it('AC-CBS-11/12 — اکسل واقعی چندبرگه‌ای: داشبورد انتخاب نمی‌شود، سرگروه‌ها خطا نمی‌گیرند، ریال اعشاری گرد و costTypeMapping اعمال می‌شود', async () => {
    const linksView = data<LinksView>((await as('pm').get(`/v1/projects/${pid('imp')}/plan-draft/links`).expect(200)).body);
    const leafCode = linksView.leaves.find((item) => item.isLeaf)?.code as string;
    const base = `/v1/projects/${pid('imp')}/plan-draft/cbs/import`;
    const rev = linksView.draftRevision;

    const realWorldXlsx = await buildXlsx([
      {
        name: 'Dashboard_Summary',
        columns: [{ header: 'داشبورد مدیریتی CBS' }, { header: '' }, { header: '' }],
        rows: [
          ['توضیح داشبورد', '', ''],
          ['', '', ''],
          ['کد CBS', 'کد WBS', 'عنوان فاز'],
          ['CBS-1', '1', 'بلوک‌های ۱ تا ۵۰'],
        ],
      },
      {
        name: 'CBS_Master',
        columns: [
          { header: 'CBS Code' },
          { header: 'Parent CBS Code' },
          { header: 'CBS Name' },
          { header: 'Linked WBS Code' },
          { header: 'Cost Category' },
          { header: 'Planned Budget (IRR)' },
        ],
        rows: [
          ['CBS-0', '', 'پروژه نمونه', '0', 'خلاصه ساختار', 100000000],
          ['CBS-1', 'CBS-0', 'بلوک ۱', '1', 'خلاصه ساختار', 100000000],
          ['CBS-1.1', 'CBS-1', 'فونداسیون', leafCode, 'عملیات سازه‌ای', 83333333.33333333],
          ['CBS-1.2', 'CBS-1', 'آزمایش و کنترل کیفیت', leafCode, 'کنترل کیفیت و آزمایش‌ها', 16666666.666666666],
        ],
      },
    ]);

    const inspected = data<{
      suggestedCbsSheet: string | null;
      suggestedLinkSheet: string | null;
      sheets: { name: string; columns: { header: string; distinctValues?: string[] }[] }[];
    }>((await as('pm').upload(`${base}/inspect`, realWorldXlsx, {}, 'real.xlsx').expect(200)).body);
    expect(inspected.suggestedCbsSheet).toBe('CBS_Master');
    expect(inspected.suggestedLinkSheet).toBeNull();
    const catCol = inspected.sheets.find((s) => s.name === 'CBS_Master')?.columns.find((c) => c.header === 'Cost Category');
    expect(catCol?.distinctValues).toEqual(expect.arrayContaining(['خلاصه ساختار', 'عملیات سازه‌ای', 'کنترل کیفیت و آزمایش‌ها']));

    const options = JSON.stringify({
      cbsSheet: 'CBS_Master',
      costTypeMapping: { 'عملیات سازه‌ای': 'subcontract', 'کنترل کیفیت و آزمایش‌ها': 'other' },
    });
    const previewed = data<{
      errorCount: number;
      budgetTotal: string;
      linkedBudgetTotal: string;
      linkCount: number;
      skippedGroupLinkCount: number;
      rows: { code: string; budget: string | null; warnings: string[] }[];
    }>(
      (
        await as('pm')
          .upload(`${base}/preview`, realWorldXlsx, { mode: 'replace', draftRevision: String(rev), options }, 'real.xlsx')
          .expect(200)
      ).body,
    );
    expect(previewed.errorCount).toBe(0);
    expect(previewed.skippedGroupLinkCount).toBe(2);
    expect(previewed.linkCount).toBe(2);
    expect(previewed.rows.find((r) => r.code === 'CBS-1.1')?.budget).toBe('83333333');
    expect(previewed.rows.find((r) => r.code === 'CBS-1.2')?.budget).toBe('16666667');
    expect(previewed.rows.find((r) => r.code === 'CBS-1.2')?.warnings.some((w) => w.includes('گرد شد'))).toBe(true);
    expect(previewed.budgetTotal).toBe('100000000');
    expect(previewed.linkedBudgetTotal).toBe('100000000');

    const confirmed = data<CbsDraft & { importedItems: number; importedLinks: number }>(
      (
        await as('pm')
          .upload(`${base}/confirm`, realWorldXlsx, { mode: 'replace', draftRevision: String(rev), options }, 'real.xlsx')
          .expect(200)
      ).body,
    );
    expect(confirmed.importedItems).toBe(4);
    expect(confirmed.importedLinks).toBe(2);
    expect(confirmed.summary.cbsBudget).toBe('100000000');
    expect(confirmed.summary.bac).toBe('100000000');
  });

  it('AC-CBS-13 — اتصال خودکار و تطبیق WBS ↔ CBS (پیش‌نمایش با پیشوند CBS، ثبت اتمیک، کنترل V-08 و حذف مبلغ بدون cbs.view_amounts)', async () => {
    const draftLinks = data<LinksView>((await as('pm').get(`/v1/projects/${pid('imp')}/plan-draft/links`).expect(200)).body);
    const leaf = draftLinks.leaves.find((item) => item.isLeaf)!;

    // ساخت یک قلم CBS جدید با کد `CBS-<leaf.code>` بدون اتصال (پاک‌سازی اتصالات قبلی با replace_all)
    const base = `/v1/projects/${pid('imp')}/plan-draft/links/auto-match`;
    const cbsImportBase = `/v1/projects/${pid('imp')}/plan-draft/cbs/import`;
    const xlsx = await buildXlsx([
      {
        name: 'CBS_Master',
        columns: [
          { header: 'CBS Code' },
          { header: 'CBS Name' },
          { header: 'Cost Category' },
          { header: 'Planned Budget (IRR)' },
        ],
        rows: [
          [`CBS-${leaf.code}`, leaf.title, 'پیمانکار جزء', 50000000],
          ['CBS-EXTRA', 'قلم اضافه بدون فعالیت', 'سایر', 25000000],
        ],
      },
    ]);

    const imported = data<CbsDraft>(
      (
        await as('pm')
          .upload(
            `${cbsImportBase}/confirm`,
            xlsx,
            {
              mode: 'replace',
              draftRevision: String(draftLinks.draftRevision),
              options: JSON.stringify({ cbsSheet: 'CBS_Master', includeLinks: false }),
            },
            'nomatch.xlsx',
          )
          .expect(200)
      ).body,
    );
    expect(imported.summary.bac).toBe('0');

    const rev = imported.draftRevision;
    const previewed = data<{
      draftRevision: number;
      summary: { matchedCount: number; projectedBac: string; cbsBudgetTotal: string; unallocatedTotal: string };
      matches: { wbsItemId: string; cbsItemId: string; reason: string; amount: string | null; subBudget: string | null }[];
      unmatchedCbs: { id: string; code: string }[];
    }>(
      (
        await as('pm')
          .post(`${base}/preview`, { draftRevision: rev, options: { scope: 'unlinked_only' } })
          .expect(200)
      ).body,
    );
    expect(previewed.summary.matchedCount).toBe(1);
    expect(previewed.matches[0]).toMatchObject({
      wbsItemId: leaf.id,
      reason: 'prefixed_code',
      amount: '50000000',
      subBudget: '50000000',
    });
    expect(previewed.summary.projectedBac).toBe('50000000');
    expect(previewed.summary.cbsBudgetTotal).toBe('75000000');
    expect(previewed.summary.unallocatedTotal).toBe('25000000');
    expect(previewed.unmatchedCbs.map((c) => c.code)).toEqual(['CBS-EXTRA']);

    // بیش‌تخصیصی (V-08) هنگام apply با ۴۲۲ رد می‌شود
    const overAllocated = await as('pm')
      .post(`${base}/apply`, {
        draftRevision: rev,
        scope: 'unlinked_only',
        links: [{ wbsItemId: leaf.id, cbsItemId: previewed.matches[0]!.cbsItemId, amount: '60000000' }],
      })
      .expect(422);
    expect(code(overAllocated.body)).toBe('CBS_OP_REJECTED');

    // ثبت اتمیک اتصال خودکار + تطبیق دستی قلم اضافه با useRemaining
    const applied = data<LinksView>(
      (
        await as('pm')
          .post(`${base}/apply`, {
            draftRevision: rev,
            scope: 'unlinked_only',
            links: [
              { wbsItemId: leaf.id, cbsItemId: previewed.matches[0]!.cbsItemId, amount: '50000000' },
              { wbsItemId: leaf.id, cbsItemId: previewed.unmatchedCbs[0]!.id, useRemaining: true },
            ],
          })
          .expect(200)
      ).body,
    );
    expect(applied.links).toHaveLength(2);
    expect(applied.summary.projectBac).toBe('75000000');
  });
});

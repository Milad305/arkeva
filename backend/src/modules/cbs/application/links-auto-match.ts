import { Injectable } from '@nestjs/common';
import { quantityScaled } from '../../computation/index.js';
import { DomainError } from '../../../platform/http/errors.js';
import { PlanningService, type CbsNode, type LinkNode } from '../../planning/index.js';
import { WbsDraftService } from '../../wbs/index.js';
import type { NormalizedAutoMatchLink } from '../api/dto/links-auto-match.dto.js';
import { linkKeyOf, validateCbs } from '../domain/cbs-checks.js';
import { faNum, MAX_LINKS_PER_LEAF, toCbsForest } from '../domain/cbs-tree.js';
import { linkValue } from '../domain/link-ops.js';
import {
  computeAutoMatch,
  formatScaledQuantity,
  remainingCapacityOf,
  type AutoMatchOptions,
  type AutoMatchScope,
} from '../domain/links-auto-match.js';
import { isLive } from './cbs-draft.service.js';
import { LinksService } from './links.service.js';

// سرویس اتصال خودکار و تطبیق WBS ↔ CBS در W15 (cbs.md ۵ و ۱۴).
// تحلیل، محاسبهٔ بودجه/مانده و اعتبارسنجی V-08 تماماً سمت سرور انجام می‌شود (D07) و ثبت به‌صورت اتمیک است.

@Injectable()
export class LinksAutoMatch {
  constructor(
    private readonly planning: PlanningService,
    private readonly wbs: WbsDraftService,
    private readonly links: LinksService,
  ) {}

  /** `POST /projects/:pid/plan-draft/links/auto-match/preview` */
  async preview(projectId: string, input: { readonly draftRevision: number; readonly options: Partial<AutoMatchOptions> }) {
    const state = await this.wbs.editable(projectId);
    this.wbs.checkRevision(state, input.draftRevision);
    const result = computeAutoMatch(state.nodes, state.cbs, state.links, input.options, isLive(state));
    return { draftRevision: state.draft?.draftRevision ?? 0, ...result };
  }

  /** `POST /projects/:pid/plan-draft/links/auto-match/apply` — ثبت اتمیک اتصال‌های تأیید و تطبیق‌شده. */
  async apply(
    projectId: string,
    input: { readonly draftRevision: number; readonly scope: AutoMatchScope; readonly links: readonly NormalizedAutoMatchLink[] },
  ) {
    const state = await this.wbs.editable(projectId);
    this.wbs.checkRevision(state, input.draftRevision);

    const wbsLeaves = new Map(state.nodes.filter((n) => n.isLeaf).map((n) => [n.id, n]));
    const cbsLeaves = new Map(state.cbs.filter((n) => n.isLeaf).map((n) => [n.id, n]));
    const nextLinks: LinkNode[] = input.scope === 'replace_all' ? [] : [...state.links];

    const seenKeys = new Set(nextLinks.map((l) => linkKeyOf(l)));
    const countByWbs = new Map<string, number>();
    for (const l of nextLinks) countByWbs.set(l.wbsItemId, (countByWbs.get(l.wbsItemId) ?? 0) + 1);

    // ماندهٔ جاری هر قلم CBS برای حالت `useRemaining` (تخصیص کل مانده یا نبود cbs.view_amounts)
    const initialCap = remainingCapacityOf(state.cbs, nextLinks);
    const remAmount = new Map<string, bigint>();
    const remQty = new Map<string, bigint>();
    for (const [id, cap] of initialCap) {
      remAmount.set(id, cap.remainingAmount);
      if (cap.remainingQtyScaled !== null) remQty.set(id, cap.remainingQtyScaled);
    }

    for (const [index, entry] of input.links.entries()) {
      const leaf = wbsLeaves.get(entry.wbsItemId);
      if (!leaf) throw reject(index, 'NOT_LEAF', 'اتصال فقط روی فعالیت برگ WBS مجاز است.');
      if (leaf.isMilestone) throw reject(index, 'MILESTONE', `نقطهٔ عطف «${leaf.title}» نمی‌تواند اتصال CBS داشته باشد.`);

      const item = cbsLeaves.get(entry.cbsItemId);
      if (!item) throw reject(index, 'NOT_CBS_LEAF', 'اتصال فقط به قلم برگ CBS مجاز است.');

      const key = linkKeyOf(entry);
      if (seenKeys.has(key)) throw reject(index, 'DUPLICATE', `فعالیت «${leaf.title}» از پیش به قلم ${item.code} متصل است.`);
      if ((countByWbs.get(leaf.id) ?? 0) >= MAX_LINKS_PER_LEAF) {
        throw reject(index, 'TOO_MANY', `فعالیت «${leaf.title}» بیش از ${faNum(MAX_LINKS_PER_LEAF)} اتصال می‌گیرد.`);
      }

      const resolved = resolveAutoMatchInput(index, entry, item, remQty, remAmount);
      let value: Pick<LinkNode, 'quantity' | 'allocatedAmount'>;
      try {
        value = linkValue(item, resolved.qty, resolved.amt);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'مقدار یا مبلغ اتصال نامعتبر است.';
        throw reject(index, 'INVALID_VALUE', `ردیف ${faNum(index + 1)} (${item.code}): ${message}`);
      }

      deductRemaining(item, value, remQty, remAmount);
      seenKeys.add(key);
      countByWbs.set(leaf.id, (countByWbs.get(leaf.id) ?? 0) + 1);
      nextLinks.push({ wbsItemId: leaf.id, cbsItemId: item.id, ...value });
    }

    // کنترل سخت V-08 پیش از ثبت در نسخهٔ کاری
    const validation = validateCbs(toCbsForest(state.cbs), nextLinks, isLive(state));
    const overErr = validation.errors.find((e) => e.code === 'cbs_over_allocated');
    if (overErr) {
      throw new DomainError('CBS_OP_REJECTED', 422, { opIndex: 0, code: 'V-08', message: overErr.message });
    }

    const assessed = this.wbs.assess({ ...state, links: nextLinks }, Math.max(1, input.links.length));
    await this.planning.saveDraft(state.project.id, {
      expectedRevision: input.draftRevision,
      links: assessed.content.links,
      changeCount: assessed.changeCount,
    });
    return this.links.draft(projectId);
  }
}

function resolveAutoMatchInput(
  index: number,
  entry: NormalizedAutoMatchLink,
  item: CbsNode,
  remQty: ReadonlyMap<string, bigint>,
  remAmount: ReadonlyMap<string, bigint>,
): { qty: number | string | null; amt: string | null } {
  const fillRemaining = entry.useRemaining || (entry.quantity === null && entry.amount === null);
  if (!fillRemaining) return { qty: entry.quantity, amt: entry.amount };
  if (item.pricingMode === 'unit_rate') {
    const left = remQty.get(item.id) ?? 0n;
    if (left <= 0n) throw reject(index, 'V-08', `قلم ${item.code} (${item.title}) مقدار تخصیص‌نیافته‌ای ندارد.`);
    return { qty: formatScaledQuantity(left), amt: null };
  }
  if (item.pricingMode === 'lump_sum') {
    const left = remAmount.get(item.id) ?? 0n;
    if (left <= 0n) throw reject(index, 'V-08', `قلم ${item.code} (${item.title}) بودجهٔ تخصیص‌نیافته‌ای ندارد.`);
    return { qty: null, amt: left.toString() };
  }
  return { qty: entry.quantity, amt: entry.amount };
}

function deductRemaining(
  item: CbsNode,
  value: Pick<LinkNode, 'quantity' | 'allocatedAmount'>,
  remQty: Map<string, bigint>,
  remAmount: Map<string, bigint>,
): void {
  if (item.pricingMode === 'unit_rate') {
    const used = quantityScaled(value.quantity) ?? 0n;
    const left = remQty.get(item.id) ?? 0n;
    remQty.set(item.id, left > used ? left - used : 0n);
  } else if (item.pricingMode === 'lump_sum' && value.allocatedAmount) {
    const used = BigInt(value.allocatedAmount);
    const left = remAmount.get(item.id) ?? 0n;
    remAmount.set(item.id, left > used ? left - used : 0n);
  }
}

function reject(opIndex: number, code: string, message: string): DomainError {
  return new DomainError('CBS_OP_REJECTED', 422, { opIndex, code, message });
}

import { useMemo, useState } from 'react';

import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card } from '@/shared/components/ui/Card';
import { Icon } from '@/shared/components/ui/Icon';
import { Checkbox } from '@/shared/components/ui/SelectionControls';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import { TextInput } from '@/shared/components/ui/TextInput';
import { toFaDigits } from '@/shared/utils/num';
import type { EntityId } from '@/shared/types/api';
import type { AreaDto, WbsRouteNodeDto } from '@/modules/settings/types';

type TreeFilter = 'all' | 'unrouted' | 'active_area';

interface TreeNode extends WbsRouteNodeDto {
  children: TreeNode[];
}

interface EffectiveOwnership {
  /** اندیس حوزه در فهرست areas */
  areaIndex: number;
  /** true = مستقیم همین گره انتخاب شده؛ false = ارثی از یکی از والدین */
  direct: boolean;
}

const normalize = (value: string) => value.trim().toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');

function buildTree(items: readonly WbsRouteNodeDto[]): { roots: TreeNode[]; byId: Map<EntityId, TreeNode> } {
  const byId = new Map<EntityId, TreeNode>();
  for (const item of items) byId.set(item.id, { ...item, children: [] });
  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return { roots, byId };
}

function computeEffectiveMap(
  roots: readonly TreeNode[],
  directOwner: ReadonlyMap<EntityId, number>,
): Map<EntityId, EffectiveOwnership> {
  const result = new Map<EntityId, EffectiveOwnership>();
  const walk = (node: TreeNode, inherited: number | undefined) => {
    const direct = directOwner.get(node.id);
    if (direct !== undefined) {
      result.set(node.id, { areaIndex: direct, direct: true });
      for (const child of node.children) walk(child, direct);
      return;
    }
    if (inherited !== undefined) {
      result.set(node.id, { areaIndex: inherited, direct: false });
    }
    for (const child of node.children) walk(child, inherited);
  };
  for (const root of roots) walk(root, undefined);
  return result;
}

export interface ApprovalRoutesTreeProps {
  items: readonly WbsRouteNodeDto[];
  areas: readonly AreaDto[];
  reviewerNames: ReadonlyMap<EntityId, string>;
  activeAreaIndex: number | null;
  canManage: boolean;
  onToggleNode: (nodeId: EntityId) => void;
  onBulkAssignNodes: (nodeIds: readonly EntityId[], assign: boolean) => void;
}

export function ApprovalRoutesTree({
  items,
  areas,
  reviewerNames,
  activeAreaIndex,
  canManage,
  onToggleNode,
  onBulkAssignNodes,
}: ApprovalRoutesTreeProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TreeFilter>('all');
  const [expanded, setExpanded] = useState<Set<EntityId>>(
    () => new Set(items.filter((item) => !item.isLeaf && item.depth <= 1).map((item) => item.id)),
  );

  const { roots } = useMemo(() => buildTree(items), [items]);
  const directOwner = useMemo(
    () => new Map(areas.flatMap((area, index) => area.rootIds.map((id) => [id, index] as const))),
    [areas],
  );
  const effectiveMap = useMemo(() => computeEffectiveMap(roots, directOwner), [roots, directOwner]);

  const term = normalize(search);

  const { visibleIds, matchedIds } = useMemo(() => {
    const matched = new Set<EntityId>();
    const visible = new Set<EntityId>();
    const matchesSelf = (node: TreeNode): boolean => {
      if (term && !normalize(node.title).includes(term) && !normalize(node.code).includes(term)) {
        return false;
      }
      const eff = effectiveMap.get(node.id);
      if (filter === 'unrouted') return !eff && !node.isMilestone;
      if (filter === 'active_area') return activeAreaIndex !== null && eff?.areaIndex === activeAreaIndex;
      return true;
    };

    const visit = (node: TreeNode): boolean => {
      let childVisible = false;
      for (const child of node.children) {
        if (visit(child)) childVisible = true;
      }
      const selfOk = matchesSelf(node);
      if (selfOk && (term || filter !== 'all')) matched.add(node.id);
      if (selfOk || childVisible) {
        visible.add(node.id);
        return true;
      }
      return false;
    };

    for (const root of roots) visit(root);
    return { visibleIds: visible, matchedIds: matched };
  }, [roots, term, filter, effectiveMap, activeAreaIndex]);

  const forceExpand = Boolean(term) || filter !== 'all';
  const activeArea = activeAreaIndex !== null ? areas[activeAreaIndex] : null;
  const matchedList = useMemo(() => [...matchedIds], [matchedIds]);

  const toggleExpand = (id: EntityId) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const expandAll = () => setExpanded(new Set(items.filter((item) => !item.isLeaf).map((item) => item.id)));
  const collapseAll = () => setExpanded(new Set());

  const renderNode = (node: TreeNode): React.ReactNode => {
    if (!visibleIds.has(node.id)) return null;
    const hasChildren = node.children.some((child) => visibleIds.has(child.id));
    const isOpen = forceExpand || expanded.has(node.id);
    const eff = effectiveMap.get(node.id);
    const isDirectHere = activeAreaIndex !== null && eff?.direct && eff.areaIndex === activeAreaIndex;
    const isInheritedHere = activeAreaIndex !== null && eff && !eff.direct && eff.areaIndex === activeAreaIndex;
    const ownerArea = eff ? areas[eff.areaIndex] : undefined;
    const ownerLabel = ownerArea?.areaName.trim() || (eff ? `حوزهٔ ${toFaDigits(eff.areaIndex + 1)}` : '');
    const reviewerName = ownerArea?.reviewerUserId ? reviewerNames.get(ownerArea.reviewerUserId) : undefined;
    const indent = (node.depth - 1) * 20;

    return (
      <div key={node.id}>
        <div
          className="row g8"
          style={{
            padding: '7px 12px',
            paddingInlineStart: 12 + indent,
            borderTop: '1px solid #F4F4F5',
            background: isDirectHere ? '#F0F5FA' : isInheritedHere ? '#FAFCFF' : undefined,
            alignItems: 'center',
          }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="icon-btn xs"
              aria-label={isOpen ? 'بستن زیرشاخه' : 'باز کردن زیرشاخه'}
              onClick={() => toggleExpand(node.id)}
              style={{ width: 22, height: 22, flexShrink: 0 }}
            >
              <Icon name={isOpen ? 'chevron-down' : 'chevron-left'} size={14} />
            </button>
          ) : (
            <span style={{ width: 22, flexShrink: 0 }} />
          )}

          {canManage && activeAreaIndex !== null && !node.isMilestone && (
            <Checkbox
              checked={Boolean(isDirectHere)}
              aria-label={`انتخاب ${node.code} ${node.title}`}
              onChange={() => onToggleNode(node.id)}
            />
          )}

          <span className="mono t-12 tx5 nowrap" dir="ltr">
            {node.code}
          </span>
          <span className={`t-13 grow ${node.isLeaf ? 'tx8' : 'fw6 tx9'}`} style={{ minWidth: 140 }}>
            {node.title}
          </span>

          {node.isMilestone ? (
            <Badge size="sm" tone="neu">
              نقطهٔ عطف
            </Badge>
          ) : eff ? (
            eff.direct ? (
              <Badge size="sm" tone={eff.areaIndex === activeAreaIndex ? 'pri' : 'wrn'}>
                {eff.areaIndex === activeAreaIndex ? `مستقیم · ${ownerLabel}` : ownerLabel}
              </Badge>
            ) : (
              <span className="t-xs tx5 nowrap">
                {`ارثی از «${ownerLabel}»${reviewerName ? ` · ${reviewerName}` : ''}`}
              </span>
            )
          ) : (
            <span className="t-xs tx-wrn nowrap">بدون ناظر</span>
          )}
        </div>
        {hasChildren && isOpen && node.children.map((child) => renderNode(child))}
      </div>
    );
  };

  return (
    <Card className="col" style={{ overflow: 'hidden' }}>
      <div className="col g10" style={{ padding: '12px 14px', borderBottom: '1px solid #F4F4F5' }}>
        <div className="row between wrap g8" style={{ alignItems: 'center' }}>
          <div className="col" style={{ gap: 2 }}>
            <span className="t-14 fw6 tx9">
              {activeArea
                ? `انتخاب بخش‌های WBS برای «${activeArea.areaName.trim() || `حوزهٔ ${toFaDigits((activeAreaIndex ?? 0) + 1)}`}»`
                : 'ساختار درختی WBS و پوشش نظارت'}
            </span>
            <span className="t-12 tx5">
              با انتخاب هر شاخه، تمام زیرمجموعه‌هایش به‌صورت ارثی زیر نظر همان ناظر می‌روند؛ انتخاب زیرشاخه برای حوزهٔ دیگر به‌صورت استثنا عمل می‌کند.
            </span>
          </div>
          <div className="row g6">
            <AppButton size="xs" variant="ghost" onClick={expandAll}>
              باز کردن همه
            </AppButton>
            <AppButton size="xs" variant="ghost" onClick={collapseAll}>
              بستن همه
            </AppButton>
          </div>
        </div>

        <div className="row wrap g8" style={{ alignItems: 'center' }}>
          <TextInput
            size="sm"
            icon="search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="جستجوی کد یا عنوان (مثلاً «تأسیسات» یا «بلوک 1»)…"
            aria-label="جستجو در درخت WBS"
            style={{ flex: '1 1 240px' }}
          />
          <SegmentedControl
            activeKey={filter}
            onChange={(key) => setFilter(key as TreeFilter)}
            items={[
              { key: 'all', label: 'همه' },
              { key: 'unrouted', label: 'بدون ناظر' },
              ...(activeAreaIndex !== null ? [{ key: 'active_area', label: 'همین حوزه' }] : []),
            ]}
          />
        </div>

        {canManage && activeAreaIndex !== null && term && matchedList.length > 0 && (
          <div
            className="row between wrap g8"
            style={{ padding: '8px 10px', background: '#F0F5FA', borderRadius: 8, alignItems: 'center' }}
          >
            <span className="t-12 tx8">
              {`${toFaDigits(matchedList.length)} مورد با جستجوی «${search.trim()}» پیدا شد (مناسب برای نظارت تخصصی).`}
            </span>
            <div className="row g6">
              <AppButton size="xs" variant="primary" onClick={() => onBulkAssignNodes(matchedList, true)}>
                افزودن همه به این حوزه
              </AppButton>
              <AppButton size="xs" variant="outline" onClick={() => onBulkAssignNodes(matchedList, false)}>
                برداشتن همه از این حوزه
              </AppButton>
            </div>
          </div>
        )}
      </div>

      <div style={{ maxHeight: 560, overflowY: 'auto' }}>
        {visibleIds.size === 0 ? (
          <div className="t-13 tx5" style={{ padding: 24, textAlign: 'center' }}>
            موردی در درخت WBS با این جستجو یا فیلتر پیدا نشد.
          </div>
        ) : (
          roots.map((root) => renderNode(root))
        )}
      </div>
    </Card>
  );
}

import 'package:flutter/material.dart';
import 'package:arcban/core/l10n/fa_num.dart';
import 'package:arcban/core/theme/app_tokens.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/services/activity_grouping.dart';

/// نوار ابزار چسبان بالای M04: انتخاب پروژه (در صورت تعدد)، جستجو، حالت گروه‌بندی و فیلترهای وضعیت با شمارنده.
class ActivitiesControls extends StatelessWidget {
  const ActivitiesControls({
    required this.projects,
    required this.selectedProjectId,
    required this.query,
    required this.searchController,
    required this.groupMode,
    required this.filter,
    required this.filterCounts,
    required this.onProjectChanged,
    required this.onQueryChanged,
    required this.onGroupModeChanged,
    required this.onFilterChanged,
    super.key,
  });

  final List<Project> projects;
  final String? selectedProjectId;
  final String query;
  final TextEditingController searchController;
  final ActivityGroupMode groupMode;
  final ActivityFilter filter;
  final Map<ActivityFilter, int> filterCounts;
  final ValueChanged<String?> onProjectChanged;
  final ValueChanged<String> onQueryChanged;
  final ValueChanged<ActivityGroupMode> onGroupModeChanged;
  final ValueChanged<ActivityFilter> onFilterChanged;

  static const Map<ActivityFilter, String> _filterLabels = {
    ActivityFilter.all: 'همه',
    ActivityFilter.today: 'امروز',
    ActivityFilter.behind: 'عقب از برنامه',
    ActivityFilter.pending: 'در انتظار تأیید',
    ActivityFilter.done: 'تمام‌شده',
  };

  @override
  Widget build(BuildContext context) => Container(
    decoration: const BoxDecoration(
      color: AppColors.gray0,
      border: Border(bottom: BorderSide(color: AppColors.gray200)),
    ),
    padding: const EdgeInsetsDirectional.fromSTEB(
      AppSpace.s16,
      AppSpace.s8,
      AppSpace.s16,
      AppSpace.s10,
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (projects.length > 1) ...[
          SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                _ProjectPill(
                  label: 'همه پروژه‌ها',
                  selected: selectedProjectId == null,
                  onTap: () => onProjectChanged(null),
                ),
                for (final p in projects)
                  _ProjectPill(
                    label: p.name,
                    selected: selectedProjectId == p.id,
                    onTap: () => onProjectChanged(p.id),
                  ),
              ],
            ),
          ),
          const SizedBox(height: AppSpace.s8),
        ],
        TextField(
          controller: searchController,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: 'جستجو در نام فعالیت، بلوک، بخش یا کد…',
            isDense: true,
            contentPadding: const EdgeInsetsDirectional.symmetric(
              horizontal: AppSpace.s12,
              vertical: AppSpace.s10,
            ),
            fillColor: AppColors.gray50,
            prefixIcon: const Icon(
              Icons.search,
              size: AppSize.icon,
              color: AppColors.gray500,
            ),
            suffixIcon: query.isEmpty
                ? null
                : IconButton(
                    tooltip: 'پاک کردن جستجو',
                    icon: const Icon(
                      Icons.close,
                      size: 18,
                      color: AppColors.gray500,
                    ),
                    onPressed: () {
                      searchController.clear();
                      onQueryChanged('');
                    },
                  ),
          ),
          onChanged: onQueryChanged,
        ),
        const SizedBox(height: AppSpace.s8),
        _GroupModeBar(mode: groupMode, onChanged: onGroupModeChanged),
        const SizedBox(height: AppSpace.s8),
        SizedBox(
          height: 36,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              for (final entry in _filterLabels.entries)
                Padding(
                  padding: const EdgeInsetsDirectional.only(end: AppSpace.s6),
                  child: _FilterPill(
                    label: entry.value,
                    count: filterCounts[entry.key] ?? 0,
                    selected: filter == entry.key,
                    danger:
                        entry.key == ActivityFilter.behind &&
                        (filterCounts[entry.key] ?? 0) > 0,
                    onTap: () => onFilterChanged(entry.key),
                  ),
                ),
            ],
          ),
        ),
      ],
    ),
  );
}

class _GroupModeBar extends StatelessWidget {
  const _GroupModeBar({required this.mode, required this.onChanged});

  final ActivityGroupMode mode;
  final ValueChanged<ActivityGroupMode> onChanged;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsetsDirectional.all(AppSpace.s2),
    decoration: BoxDecoration(
      color: AppColors.gray100,
      borderRadius: BorderRadius.circular(AppRadius.md),
    ),
    child: Row(
      children: [
        Expanded(
          child: _ModeTab(
            label: 'بر اساس بخش (WBS)',
            icon: Icons.account_tree_outlined,
            selected: mode == ActivityGroupMode.byLocation,
            onTap: () => onChanged(ActivityGroupMode.byLocation),
          ),
        ),
        const SizedBox(width: AppSpace.s2),
        Expanded(
          child: _ModeTab(
            label: 'بر اساس نوع کار',
            icon: Icons.layers_outlined,
            selected: mode == ActivityGroupMode.byTitle,
            onTap: () => onChanged(ActivityGroupMode.byTitle),
          ),
        ),
      ],
    ),
  );
}

class _ModeTab extends StatelessWidget {
  const _ModeTab({
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: selected ? AppColors.gray0 : Colors.transparent,
    borderRadius: BorderRadius.circular(AppRadius.smPlus),
    child: InkWell(
      borderRadius: BorderRadius.circular(AppRadius.smPlus),
      onTap: onTap,
      child: Container(
        height: 36,
        decoration: selected
            ? BoxDecoration(
                borderRadius: BorderRadius.circular(AppRadius.smPlus),
                border: Border.all(color: AppColors.gray200),
              )
            : null,
        padding: const EdgeInsetsDirectional.symmetric(horizontal: AppSpace.s8),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icon,
              size: 16,
              color: selected ? AppColors.primary700 : AppColors.gray600,
            ),
            const SizedBox(width: AppSpace.s6),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppText.caption.copyWith(
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                  color: selected ? AppColors.primary700 : AppColors.gray600,
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _FilterPill extends StatelessWidget {
  const _FilterPill({
    required this.label,
    required this.count,
    required this.selected,
    required this.danger,
    required this.onTap,
  });

  final String label;
  final int count;
  final bool selected;
  final bool danger;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final bg = selected
        ? AppColors.primary700
        : (danger ? AppColors.error50 : AppColors.gray50);
    final fg = selected
        ? AppColors.gray0
        : (danger ? AppColors.error700 : AppColors.gray700);
    final border = selected
        ? AppColors.primary700
        : (danger
              ? AppColors.error500.withValues(alpha: 0.35)
              : AppColors.gray200);
    return Material(
      color: bg,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.full),
        side: BorderSide(color: border),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.full),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsetsDirectional.symmetric(
            horizontal: AppSpace.s12,
            vertical: AppSpace.s6,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: AppText.caption.copyWith(
                  color: fg,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
              const SizedBox(width: AppSpace.s6),
              Container(
                padding: const EdgeInsetsDirectional.symmetric(
                  horizontal: AppSpace.s6,
                  vertical: 1,
                ),
                decoration: BoxDecoration(
                  color: selected
                      ? AppColors.gray0.withValues(alpha: 0.2)
                      : (danger
                            ? AppColors.error700.withValues(alpha: 0.12)
                            : AppColors.gray200),
                  borderRadius: BorderRadius.circular(AppRadius.full),
                ),
                child: Text(
                  toFaDigits(count),
                  style: AppText.label.copyWith(color: fg, fontSize: 11),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ProjectPill extends StatelessWidget {
  const _ProjectPill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.only(end: AppSpace.s6),
    child: Material(
      color: selected ? AppColors.primary100 : AppColors.gray50,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        side: BorderSide(
          color: selected ? AppColors.primary500 : AppColors.gray200,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.md),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsetsDirectional.symmetric(
            horizontal: AppSpace.s10,
            vertical: AppSpace.s6,
          ),
          child: Text(
            label,
            style: AppText.caption.copyWith(
              color: selected ? AppColors.primary900 : AppColors.gray700,
              fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
            ),
          ),
        ),
      ),
    ),
  );
}

import 'package:flutter/material.dart';
import 'package:arcban/core/l10n/fa_num.dart';
import 'package:arcban/core/theme/app_tokens.dart';
import 'package:arcban/core/widgets/app_widgets.dart';
import 'package:arcban/core/widgets/field_widgets.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/services/activity_grouping.dart';
import 'package:arcban/features/activities/domain/services/activity_schedule.dart';

/// کارت گروه باز/بسته‌شونده در M04 (یا یک بخش WBS مثل «بلوک ۱»، یا یک نوع کار مثل «نازک‌کاری»).
class ActivityGroupCard extends StatelessWidget {
  const ActivityGroupCard({
    required this.group,
    required this.today,
    required this.collapsed,
    required this.showProjectTag,
    required this.projectNames,
    required this.onToggle,
    required this.onOpen,
    required this.onReport,
    super.key,
  });

  final ActivityGroup group;
  final String today;
  final bool collapsed;
  final bool showProjectTag;
  final Map<String, String> projectNames;
  final VoidCallback onToggle;
  final ValueChanged<Activity> onOpen;
  final ValueChanged<Activity> onReport;

  @override
  Widget build(BuildContext context) {
    final byTitle = group.mode == ActivityGroupMode.byTitle;
    final countLabel = byTitle
        ? '${toFaDigits(group.activities.length)} بخش'
        : '${toFaDigits(group.activities.length)} فعالیت';
    return Card(
      margin: const EdgeInsetsDirectional.only(bottom: AppSpace.s12),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Material(
            color: collapsed ? AppColors.gray0 : AppColors.gray50,
            child: InkWell(
              onTap: onToggle,
              child: Padding(
                padding: const EdgeInsetsDirectional.symmetric(
                  horizontal: AppSpace.s12,
                  vertical: AppSpace.s10,
                ),
                child: Row(
                  children: [
                    Container(
                      width: 34,
                      height: 34,
                      decoration: BoxDecoration(
                        color: group.behindCount > 0
                            ? AppColors.error50
                            : AppColors.primary100,
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                      child: Icon(
                        byTitle
                            ? Icons.layers_outlined
                            : Icons.account_tree_outlined,
                        size: 18,
                        color: group.behindCount > 0
                            ? AppColors.error700
                            : AppColors.primary700,
                      ),
                    ),
                    const SizedBox(width: AppSpace.s10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  group.title,
                                  style: AppText.subheading.copyWith(
                                    color: AppColors.gray900,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (group.parentCode != null) ...[
                                const SizedBox(width: AppSpace.s8),
                                LtrCode(
                                  group.parentCode!,
                                  style: AppText.code.copyWith(
                                    fontSize: 11.5,
                                    color: AppColors.gray500,
                                  ),
                                ),
                              ],
                            ],
                          ),
                          if (_headerSubtitle() case final sub?) ...[
                            const SizedBox(height: AppSpace.s2),
                            Text(
                              sub,
                              style: AppText.caption.copyWith(
                                color: AppColors.gray600,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: AppSpace.s8),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (group.behindCount > 0) ...[
                              StatusChip(
                                label: '${toFaDigits(group.behindCount)} عقب',
                                foreground: AppColors.error700,
                                background: AppColors.error50,
                              ),
                              const SizedBox(width: AppSpace.s4),
                            ],
                            StatusChip(
                              label: countLabel,
                              foreground: AppColors.primary700,
                              background: AppColors.primary100,
                            ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(width: AppSpace.s4),
                    Icon(
                      collapsed ? Icons.expand_more : Icons.expand_less,
                      size: AppSize.icon,
                      color: AppColors.gray500,
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (!collapsed) ...[
            const Divider(height: 1),
            for (var i = 0; i < group.activities.length; i++) ...[
              if (i > 0)
                const Divider(
                  height: 1,
                  indent: AppSpace.s16,
                  endIndent: AppSpace.s16,
                ),
              _GroupedActivityRow(
                activity: group.activities[i],
                today: today,
                locationFirst: byTitle,
                projectName: projectNames[group.activities[i].projectId],
                showProjectPrefix: showProjectTag && byTitle,
                onOpen: () => onOpen(group.activities[i]),
                onReport: () => onReport(group.activities[i]),
              ),
            ],
          ],
        ],
      ),
    );
  }

  String? _headerSubtitle() {
    final parts = <String>[
      if (showProjectTag &&
          group.mode == ActivityGroupMode.byLocation &&
          (group.project?.name.isNotEmpty ?? false))
        group.project!.name,
      if (group.subtitle != null && group.subtitle!.isNotEmpty) group.subtitle!,
    ];
    return parts.isEmpty ? null : parts.join(' › ');
  }
}

class _GroupedActivityRow extends StatelessWidget {
  const _GroupedActivityRow({
    required this.activity,
    required this.today,
    required this.locationFirst,
    required this.projectName,
    required this.showProjectPrefix,
    required this.onOpen,
    required this.onReport,
  });

  final Activity activity;
  final String today;
  final bool locationFirst;
  final String? projectName;
  final bool showProjectPrefix;
  final VoidCallback onOpen;
  final VoidCallback onReport;

  @override
  Widget build(BuildContext context) {
    final planned = ActivitySchedule.plannedOn(activity, today);
    final pending = activity.lastPendingPercent;
    final primaryText = locationFirst ? _locationHeading() : activity.title;
    final secondaryPath = locationFirst ? _upperLocationSubtitle() : null;
    final qtyText =
        activity.method == MeasureMethod.quantity &&
            activity.totalQuantity != null
        ? '${faNum(activity.approvedQuantity ?? activity.approvedPercent * activity.totalQuantity! / 100)} از ${faNum(activity.totalQuantity!)} ${activity.unit ?? ''}'
              .trim()
        : null;

    return InkWell(
      onTap: onOpen,
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(
          AppSpace.s12,
          AppSpace.s10,
          AppSpace.s8,
          AppSpace.s10,
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          primaryText,
                          style: AppText.heading.copyWith(fontSize: 15),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const SizedBox(width: AppSpace.s8),
                      LtrCode(
                        activity.code,
                        style: AppText.code.copyWith(
                          fontSize: 11.5,
                          color: AppColors.gray500,
                        ),
                      ),
                    ],
                  ),
                  if (secondaryPath != null) ...[
                    const SizedBox(height: AppSpace.s2),
                    Text(
                      secondaryPath,
                      style: AppText.caption.copyWith(color: AppColors.gray500),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                  const SizedBox(height: AppSpace.s6),
                  ProgressMeter(
                    approved: activity.approvedPercent,
                    planned: planned,
                    pending: pending,
                  ),
                  const SizedBox(height: AppSpace.s6),
                  Wrap(
                    spacing: AppSpace.s8,
                    runSpacing: AppSpace.s2,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        'تأییدشده ${faPercent(activity.approvedPercent)}',
                        style: AppText.caption.copyWith(
                          color: AppColors.gray700,
                        ),
                      ),
                      if (pending != null)
                        Text(
                          'در انتظار ${faPercent(pending)}',
                          style: AppText.caption.copyWith(
                            color: AppColors.info700,
                          ),
                        ),
                      if (planned != null)
                        Text(
                          'برنامه ${faPercent(planned)}',
                          style: AppText.caption.copyWith(
                            color: AppColors.gray500,
                          ),
                        ),
                      DeviationText(
                        ActivitySchedule.deviation(activity, today),
                      ),
                      if (qtyText != null)
                        Text(
                          qtyText,
                          style: AppText.caption.copyWith(
                            color: AppColors.gray500,
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: AppSpace.s8),
            IconButton(
              tooltip: 'ثبت پیشرفت',
              style: IconButton.styleFrom(
                backgroundColor: AppColors.primary100,
                foregroundColor: AppColors.primary700,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
                minimumSize: const Size.square(AppSize.control),
              ),
              onPressed: onReport,
              icon: const Icon(Icons.edit_note, size: AppSize.iconLg),
            ),
          ],
        ),
      ),
    );
  }

  String _locationHeading() {
    final loc = activity.shortLocation(projectName: projectName);
    if (loc != null && loc.isNotEmpty) return loc;
    if (showProjectPrefix && (projectName?.isNotEmpty ?? false))
      return projectName!;
    return activity.code;
  }

  String? _upperLocationSubtitle() {
    final upper = activity.locationPath(
      projectName: projectName,
      includeImmediateParent: false,
    );
    final parts = <String>[
      if (showProjectPrefix && (projectName?.isNotEmpty ?? false)) projectName!,
      if (upper != null && upper.isNotEmpty) upper,
    ];
    return parts.isEmpty ? null : parts.join(' › ');
  }
}

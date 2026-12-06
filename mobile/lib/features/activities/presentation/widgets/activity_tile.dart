import 'package:flutter/material.dart';
import 'package:arcban/core/l10n/fa_num.dart';
import 'package:arcban/core/theme/app_tokens.dart';
import 'package:arcban/core/widgets/app_widgets.dart';
import 'package:arcban/core/widgets/field_widgets.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/services/activity_schedule.dart';

/// کارت فعالیت در M03 (امروز): مسیر WBS، کد، عنوان، تأییدشده، برنامهٔ امروز، انحراف و دکمهٔ ثبت.
class ActivityTile extends StatelessWidget {
  const ActivityTile({
    required this.activity,
    required this.today,
    required this.onOpen,
    required this.onReport,
    this.projectName,
    super.key,
  });

  final Activity activity;
  final String today;
  final VoidCallback onOpen;
  final VoidCallback onReport;
  final String? projectName;

  @override
  Widget build(BuildContext context) {
    final planned = ActivitySchedule.plannedOn(activity, today);
    final pending = activity.lastPendingPercent;
    final location = activity.locationPath(projectName: projectName);
    return Card(
      margin: const EdgeInsetsDirectional.only(bottom: AppSpace.s8),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            AppSpace.s12,
            AppSpace.s12,
            AppSpace.s8,
            AppSpace.s12,
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        if (location != null) ...[
                          const Icon(
                            Icons.account_tree_outlined,
                            size: 14,
                            color: AppColors.primary700,
                          ),
                          const SizedBox(width: AppSpace.s4),
                          Expanded(
                            child: Text(
                              location,
                              style: AppText.caption.copyWith(
                                color: AppColors.primary700,
                                fontWeight: FontWeight.w600,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          const SizedBox(width: AppSpace.s6),
                        ] else
                          const Spacer(),
                        LtrCode(
                          activity.code,
                          style: AppText.code.copyWith(
                            fontSize: 11.5,
                            color: AppColors.gray500,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpace.s4),
                    Text(
                      activity.title,
                      style: AppText.heading,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: AppSpace.s8),
                    ProgressMeter(
                      approved: activity.approvedPercent,
                      planned: planned,
                      pending: pending,
                    ),
                    const SizedBox(height: AppSpace.s6),
                    Wrap(
                      spacing: AppSpace.s8,
                      runSpacing: AppSpace.s2,
                      children: [
                        Text(
                          'تأییدشده ${faPercent(activity.approvedPercent)}',
                          style: AppText.caption,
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
                            'برنامهٔ امروز ${faPercent(planned)}',
                            style: AppText.caption.copyWith(
                              color: AppColors.gray600,
                            ),
                          ),
                        DeviationText(
                          ActivitySchedule.deviation(activity, today),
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
      ),
    );
  }
}

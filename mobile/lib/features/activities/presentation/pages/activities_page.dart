import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:arcban/app/router/routes.dart';
import 'package:arcban/core/l10n/fa_num.dart';
import 'package:arcban/core/theme/app_tokens.dart';
import 'package:arcban/core/widgets/app_widgets.dart';
import 'package:arcban/features/activities/presentation/bloc/activities_bloc.dart';
import 'package:arcban/features/activities/presentation/widgets/activities_controls.dart';
import 'package:arcban/features/activities/presentation/widgets/activity_group_card.dart';

/// M04 فعالیت‌های من: نمایش ساختاریافتهٔ WBS و نوع کار، جستجوی آفلاین، فیلتر وضعیت و همگام‌سازی.
class ActivitiesPage extends StatefulWidget {
  const ActivitiesPage({super.key});

  @override
  State<ActivitiesPage> createState() => _ActivitiesPageState();
}

class _ActivitiesPageState extends State<ActivitiesPage> {
  final TextEditingController _searchController = TextEditingController();

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(
    BuildContext context,
  ) => BlocConsumer<ActivitiesBloc, ActivitiesState>(
    listenWhen: (a, b) => a.failure != b.failure && b.failure != null,
    listener: (context, state) =>
        showAppSnack(context, state.failure!.message, error: true),
    builder: (context, state) {
      final bloc = context.read<ActivitiesBloc>();
      final groups = state.groups;
      final projectNames = {for (final p in state.projects) p.id: p.name};
      final showProjectTag =
          state.projects.length > 1 && state.effectiveProjectId == null;
      return Scaffold(
        appBar: AppBar(
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('فعالیت‌های من'),
              if (state.loaded && state.all.isNotEmpty)
                Text(
                  _subtitle(state),
                  style: AppText.caption.copyWith(color: AppColors.gray600),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
            ],
          ),
          actions: [
            if (groups.length > 1)
              IconButton(
                tooltip: state.anyExpanded
                    ? 'بستن همهٔ بخش‌ها'
                    : 'باز کردن همهٔ بخش‌ها',
                icon: Icon(
                  state.anyExpanded ? Icons.unfold_less : Icons.unfold_more,
                ),
                onPressed: () => bloc.add(const ActivitiesToggleAllGroups()),
              ),
          ],
        ),
        body: !state.loaded
            ? const Center(child: CircularProgressIndicator())
            : Column(
                children: [
                  if (state.all.isNotEmpty)
                    ActivitiesControls(
                      projects: state.projects,
                      selectedProjectId: state.effectiveProjectId,
                      query: state.query,
                      searchController: _searchController,
                      groupMode: state.groupMode,
                      filter: state.filter,
                      filterCounts: state.filterCounts,
                      onProjectChanged: (id) =>
                          bloc.add(ActivitiesProjectChanged(id)),
                      onQueryChanged: (q) =>
                          bloc.add(ActivitiesSearchChanged(q)),
                      onGroupModeChanged: (m) =>
                          bloc.add(ActivitiesGroupModeChanged(m)),
                      onFilterChanged: (f) =>
                          bloc.add(ActivitiesFilterChanged(f)),
                    ),
                  Expanded(
                    child: RefreshIndicator(
                      onRefresh: () async {
                        bloc.add(const ActivitiesRefreshed());
                        await bloc.stream.firstWhere((s) => !s.refreshing);
                      },
                      child: groups.isEmpty
                          ? LayoutBuilder(
                              builder: (context, constraints) =>
                                  SingleChildScrollView(
                                    physics:
                                        const AlwaysScrollableScrollPhysics(),
                                    child: ConstrainedBox(
                                      constraints: BoxConstraints(
                                        minHeight: constraints.maxHeight,
                                      ),
                                      child: _emptyState(state, bloc),
                                    ),
                                  ),
                            )
                          : ListView.builder(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsetsDirectional.fromSTEB(
                                AppSpace.s16,
                                AppSpace.s12,
                                AppSpace.s16,
                                AppSpace.s24,
                              ),
                              itemCount: groups.length,
                              itemBuilder: (context, index) {
                                final group = groups[index];
                                return ActivityGroupCard(
                                  group: group,
                                  today: state.today,
                                  collapsed: state.isCollapsed(group.key),
                                  showProjectTag: showProjectTag,
                                  projectNames: projectNames,
                                  onToggle: () => bloc.add(
                                    ActivitiesGroupToggled(group.key),
                                  ),
                                  onOpen: (a) =>
                                      context.push(Routes.activityOf(a.id)),
                                  onReport: (a) => context.push(
                                    Routes.reportFormFor(
                                      projectId: a.projectId,
                                      activityId: a.id,
                                    ),
                                  ),
                                );
                              },
                            ),
                    ),
                  ),
                ],
              ),
      );
    },
  );

  String _subtitle(ActivitiesState state) {
    final total = '${toFaDigits(state.all.length)} فعالیت';
    if (state.projects.length == 1)
      return '${state.projects.first.name} · $total';
    if (state.projects.length > 1)
      return '${toFaDigits(state.projects.length)} پروژه · $total';
    return total;
  }

  Widget _emptyState(ActivitiesState state, ActivitiesBloc bloc) {
    if (state.all.isEmpty) {
      return EmptyState(
        title: 'فعالیتی به شما سپرده نشده',
        message:
            'پس از تخصیص در پنل وب و همگام‌سازی، فعالیت‌ها اینجا نمایش داده می‌شوند.',
        actionLabel: 'همگام‌سازی',
        onAction: () => bloc.add(const ActivitiesRefreshed()),
        icon: Icons.checklist,
      );
    }
    if (state.query.trim().isNotEmpty) {
      return EmptyState(
        title: 'فعالیتی با این جستجو پیدا نشد',
        message: 'نام فعالیت، نام بلوک یا کد WBS دیگری را امتحان کنید.',
        actionLabel: 'پاک کردن جستجو',
        onAction: () {
          _searchController.clear();
          bloc.add(const ActivitiesSearchChanged(''));
        },
        icon: Icons.search_off,
      );
    }
    return EmptyState(
      title: 'فعالیتی با این فیلتر نیست',
      actionLabel: 'نمایش همه',
      onAction: () =>
          bloc.add(const ActivitiesFilterChanged(ActivityFilter.all)),
      icon: Icons.filter_alt_off_outlined,
    );
  }
}

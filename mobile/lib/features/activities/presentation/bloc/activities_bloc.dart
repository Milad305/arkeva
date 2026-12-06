import 'package:bloc_concurrency/bloc_concurrency.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:injectable/injectable.dart';
import 'package:arcban/core/error/failure.dart';
import 'package:arcban/core/time/clock.dart';
import 'package:arcban/core/util/streams.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/repositories/activities_repository.dart';
import 'package:arcban/features/activities/domain/services/activity_grouping.dart';
import 'package:arcban/features/queue/domain/usecases/run_sync_cycle.dart';

export 'package:arcban/features/activities/domain/services/activity_grouping.dart'
    show ActivityFilter, ActivityGroup, ActivityGroupMode;

part 'activities_bloc.freezed.dart';

sealed class ActivitiesEvent {
  const ActivitiesEvent();
}

final class ActivitiesStarted extends ActivitiesEvent {
  const ActivitiesStarted();
}

final class ActivitiesFilterChanged extends ActivitiesEvent {
  const ActivitiesFilterChanged(this.filter);
  final ActivityFilter filter;
}

final class ActivitiesGroupModeChanged extends ActivitiesEvent {
  const ActivitiesGroupModeChanged(this.mode);
  final ActivityGroupMode mode;
}

final class ActivitiesProjectChanged extends ActivitiesEvent {
  const ActivitiesProjectChanged(this.projectId);
  final String? projectId;
}

final class ActivitiesSearchChanged extends ActivitiesEvent {
  const ActivitiesSearchChanged(this.query);
  final String query;
}

final class ActivitiesGroupToggled extends ActivitiesEvent {
  const ActivitiesGroupToggled(this.groupKey);
  final String groupKey;
}

final class ActivitiesToggleAllGroups extends ActivitiesEvent {
  const ActivitiesToggleAllGroups();
}

final class ActivitiesRefreshed extends ActivitiesEvent {
  const ActivitiesRefreshed();
}

@freezed
abstract class ActivitiesState with _$ActivitiesState {
  const factory ActivitiesState({
    required String today,
    @Default(false) bool loaded,
    @Default(false) bool refreshing,
    Failure? failure,
    @Default(ActivityFilter.all) ActivityFilter filter,
    @Default(ActivityGroupMode.byLocation) ActivityGroupMode groupMode,
    String? selectedProjectId,
    @Default('') String query,
    @Default(<String>{}) Set<String> collapsedKeys,
    @Default(<Project>[]) List<Project> projects,
    @Default(<Activity>[]) List<Activity> all,
  }) = _ActivitiesState;

  const ActivitiesState._();

  /// پروژهٔ فعال معتبر (اگر پس از همگام‌سازی پروژه حذف شده باشد ← همه).
  String? get effectiveProjectId =>
      selectedProjectId != null &&
          projects.any((p) => p.id == selectedProjectId)
      ? selectedProjectId
      : null;

  /// فعالیت‌های در محدودهٔ پروژه و جستجو (برای محاسبهٔ شمارندهٔ هر فیلتر وضعیت).
  List<Activity> get scopedActivities {
    final projectById = {for (final p in projects) p.id: p};
    final pid = effectiveProjectId;
    return [
      for (final a in all)
        if ((pid == null || a.projectId == pid) &&
            ActivityGrouping.matchesQuery(a, projectById[a.projectId], query))
          a,
    ];
  }

  Map<ActivityFilter, int> get filterCounts =>
      ActivityGrouping.filterCounts(scopedActivities, today);

  List<ActivityGroup> get groups => ActivityGrouping.buildGroups(
    projects: projects,
    activities: all,
    mode: groupMode,
    filter: filter,
    today: today,
    projectId: effectiveProjectId,
    query: query,
  );

  int get visibleCount =>
      groups.fold<int>(0, (sum, g) => sum + g.activities.length);

  bool get hasRepeatedTitles =>
      ActivityGrouping.hasRepeatedTitles(scopedActivities);

  bool isCollapsed(String key) => collapsedKeys.contains(key);

  bool get anyExpanded => groups.any((g) => !collapsedKeys.contains(g.key));
}

/// M04 فعالیت‌های من: گروه‌بندی WBS / نوع کار، جستجو، فیلتر پروژه و وضعیت، باز/بستن بخش‌ها و تازه‌سازی.
@injectable
class ActivitiesBloc extends Bloc<ActivitiesEvent, ActivitiesState> {
  ActivitiesBloc(this._repository, this._cycle, Clock clock)
    : super(ActivitiesState(today: TehranTime.today(clock.now()))) {
    on<ActivitiesStarted>(
      (event, emit) => emit.forEach<(List<Project>, List<Activity>)>(
        combineLatest2(
          _repository.watchProjects(),
          _repository.watchActivities(),
          (a, b) => (a, b),
        ),
        onData: (v) => state.copyWith(loaded: true, projects: v.$1, all: v.$2),
      ),
      transformer: restartable(),
    );
    on<ActivitiesFilterChanged>(
      (event, emit) => emit(state.copyWith(filter: event.filter)),
    );
    on<ActivitiesGroupModeChanged>(
      (event, emit) =>
          emit(state.copyWith(groupMode: event.mode, collapsedKeys: const {})),
    );
    on<ActivitiesProjectChanged>(
      (event, emit) => emit(
        state.copyWith(
          selectedProjectId: event.projectId,
          collapsedKeys: const {},
        ),
      ),
    );
    on<ActivitiesSearchChanged>(
      (event, emit) => emit(state.copyWith(query: event.query)),
    );
    on<ActivitiesGroupToggled>((event, emit) {
      final next = {...state.collapsedKeys};
      if (!next.add(event.groupKey)) next.remove(event.groupKey);
      emit(state.copyWith(collapsedKeys: next));
    });
    on<ActivitiesToggleAllGroups>((event, emit) {
      final keys = {for (final g in state.groups) g.key};
      emit(state.copyWith(collapsedKeys: state.anyExpanded ? keys : const {}));
    });
    on<ActivitiesRefreshed>(_onRefreshed, transformer: droppable());
  }

  final ActivitiesRepository _repository;
  final RunSyncCycle _cycle;

  Future<void> _onRefreshed(
    ActivitiesRefreshed event,
    Emitter<ActivitiesState> emit,
  ) async {
    emit(state.copyWith(refreshing: true, failure: null));
    final result = await _cycle();
    emit(state.copyWith(refreshing: false, failure: result.failure));
  }

  static bool matches(Activity a, ActivityFilter filter, String today) =>
      ActivityGrouping.matchesFilter(a, filter, today);

  static String? parentCode(List<Activity> children) =>
      ActivityGrouping.inferredParentCode(children);
}

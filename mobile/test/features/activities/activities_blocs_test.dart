import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:arcban/core/error/failure.dart';
import 'package:arcban/core/network/network_info.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/usecases/watch_today_activities.dart';
import 'package:arcban/features/activities/presentation/bloc/activities_bloc.dart';
import 'package:arcban/features/activities/presentation/bloc/activity_detail_bloc.dart';
import 'package:arcban/features/activities/presentation/bloc/today_bloc.dart';
import 'package:arcban/features/queue/domain/entities/queue_entities.dart';
import 'package:arcban/features/queue/domain/usecases/run_sync_cycle.dart';
import 'package:arcban/features/reports/domain/entities/report_entities.dart';
import 'package:arcban/features/sync/domain/entities/sync_entities.dart';

import '../../support/fakes.dart';
import '../../support/mocks.dart';

void main() {
  late MockActivities activities;
  late MockQueue queue;
  late MockSync sync;
  late MockReports reports;
  late MockPhotos photos;
  late MockCycle cycle;
  late FakeNetwork network;
  final clock = FakeClock(DateTime.utc(2026, 11, 20, 6));

  const future = Activity(
    id: 'f',
    projectId: 'p1',
    code: '9.9',
    title: 'آینده',
    method: MeasureMethod.percent,
    approvedPercent: 0,
    plannedStart: '2027-01-01',
    plannedFinish: '2027-02-01',
  );

  setUp(() {
    activities = MockActivities();
    queue = MockQueue();
    sync = MockSync();
    reports = MockReports();
    photos = MockPhotos();
    cycle = MockCycle();
    network = FakeNetwork(NetworkKind.none);
    when(
      () => activities.watchActivities(),
    ).thenAnswer((_) => Stream.value([pipeActivity, future]));
    when(
      () => activities.watchProjects(),
    ).thenAnswer((_) => Stream.value([pipeProject]));
    when(() => queue.watchSummary()).thenAnswer(
      (_) => Stream.value(const QueueSummary(reports: 1, photos: 2)),
    );
    when(() => queue.watchWifiOnly()).thenAnswer((_) => Stream.value(false));
    when(
      () => sync.watchInfo(),
    ).thenAnswer((_) => Stream.value(const SyncInfo()));
    when(
      () => reports.watchHasReportOn(any()),
    ).thenAnswer((_) => Stream.value(false));
    when(
      () => photos.watchQuick(any()),
    ).thenAnswer((_) => Stream.value(const []));
  });

  TodayBloc today() => TodayBloc(
    WatchTodayActivities(activities),
    activities,
    queue,
    sync,
    reports,
    photos,
    network,
    cycle,
    clock,
  );

  group('TodayBloc (M03)', () {
    blocTest<TodayBloc, TodayState>(
      'بی‌شبکه از دادهٔ محلی: فعالیت‌های امروز، صف و ناظر',
      build: today,
      act: (b) => b.add(const TodayStarted()),
      wait: const Duration(milliseconds: 50),
      verify: (b) {
        final s = b.state;
        expect(s.status, TodayStatus.ready);
        expect(s.today, '2026-11-20');
        expect(s.activities.map((a) => a.id), ['a1']);
        expect(s.queue.total, 3);
        expect(s.network, NetworkKind.none);
        expect(s.approverName, 'مهندس کاظمی');
        expect(s.neverSynced, isTrue);
      },
    );

    blocTest<TodayBloc, TodayState>(
      'تازه‌سازی با شکست شبکه: Failure در حالت',
      setUp: () => when(() => cycle()).thenAnswer(
        (_) async => const SyncCycleResult(
          queue: QueueRunReport(),
          syncFailure: NetworkFailure(),
        ),
      ),
      build: today,
      act: (b) => b.add(const TodayRefreshed()),
      expect: () => [
        isA<TodayState>().having((s) => s.refreshing, 'refreshing', true),
        isA<TodayState>().having(
          (s) => s.failure,
          'failure',
          isA<NetworkFailure>(),
        ),
      ],
    );

    blocTest<TodayBloc, TodayState>(
      'تازه‌سازی پشت هم فقط یک بار اجرا می‌شود (droppable)',
      setUp: () => when(() => cycle()).thenAnswer(
        (_) => Future.delayed(
          const Duration(milliseconds: 20),
          () => const SyncCycleResult(queue: QueueRunReport()),
        ),
      ),
      build: today,
      wait: const Duration(milliseconds: 50),
      act: (b) => b
        ..add(const TodayRefreshed())
        ..add(const TodayRefreshed()),
      verify: (_) => verify(() => cycle()).called(1),
    );
  });

  group('ActivitiesBloc (M04)', () {
    blocTest<ActivitiesBloc, ActivitiesState>(
      'گروه پروژه و والد، و فیلتر «امروز»',
      build: () => ActivitiesBloc(activities, cycle, clock),
      act: (b) => b
        ..add(const ActivitiesStarted())
        ..add(const ActivitiesFilterChanged(ActivityFilter.today)),
      wait: const Duration(milliseconds: 20),
      verify: (b) {
        final groups = b.state.groups;
        expect(groups.single.project?.id, 'p1');
        expect(groups.single.activities.map((a) => a.id), ['a1']);
        expect(groups.single.parentCode, '1.2');
      },
    );

    blocTest<ActivitiesBloc, ActivitiesState>(
      'فیلتر «عقب از برنامه»',
      build: () => ActivitiesBloc(activities, cycle, clock),
      act: (b) => b
        ..add(const ActivitiesStarted())
        ..add(const ActivitiesFilterChanged(ActivityFilter.behind)),
      wait: const Duration(milliseconds: 20),
      verify: (b) => expect(
        b.state.groups.expand((g) => g.activities).map((a) => a.id),
        ['a1'],
      ),
    );

    blocTest<ActivitiesBloc, ActivitiesState>(
      'مرتب‌سازی طبیعی بلوک‌ها (1.1.2 پیش از 1.1.10)، عنوان والد، گروه‌بندی نوع کار و جستجو',
      setUp: () {
        const tower = Project(
          id: 'p2',
          name: 'برج میلاد',
          rules: ReportRules(),
        );
        Activity finishing(
          String id,
          String blockCode,
          String blockTitle,
          int sortIndex,
        ) => Activity(
          id: id,
          projectId: 'p2',
          parentId: 'blk-$blockCode',
          ancestors: [
            const ActivityAncestor(id: 'root', code: '1', title: 'برج میلاد'),
            const ActivityAncestor(id: 'ph1', code: '1.1', title: 'فاز ۱'),
            ActivityAncestor(
              id: 'blk-$blockCode',
              code: blockCode,
              title: blockTitle,
            ),
          ],
          sortIndex: sortIndex,
          code: '$blockCode.6',
          title: 'نازک‌کاری',
          method: MeasureMethod.percent,
          approvedPercent: 10,
        );
        const facade = Activity(
          id: 'f1',
          projectId: 'p2',
          parentId: 'blk-1.1.1',
          ancestors: [
            ActivityAncestor(id: 'root', code: '1', title: 'برج میلاد'),
            ActivityAncestor(id: 'ph1', code: '1.1', title: 'فاز ۱'),
            ActivityAncestor(id: 'blk-1.1.1', code: '1.1.1', title: 'بلوک ۱'),
          ],
          sortIndex: 2,
          code: '1.1.1.8',
          title: 'نما',
          method: MeasureMethod.percent,
          approvedPercent: 0,
        );
        when(
          () => activities.watchProjects(),
        ).thenAnswer((_) => Stream.value([tower]));
        // ترتیب عمداً به‌هم‌ریخته تا مرتب‌سازی طبیعی آزمایش شود
        when(() => activities.watchActivities()).thenAnswer(
          (_) => Stream.value([
            finishing('n10', '1.1.10', 'بلوک ۱۰', 10),
            finishing('n2', '1.1.2', 'بلوک ۲', 5),
            facade,
            finishing('n1', '1.1.1', 'بلوک ۱', 1),
          ]),
        );
      },
      build: () => ActivitiesBloc(activities, cycle, clock),
      act: (b) => b.add(const ActivitiesStarted()),
      wait: const Duration(milliseconds: 20),
      verify: (b) {
        // ۱. در حالت WBS: ترتیب طبیعی بلوک ۱ ← بلوک ۲ ← بلوک ۱۰ با مسیر «فاز ۱»
        expect(b.state.groups.map((g) => g.title), [
          'بلوک ۱',
          'بلوک ۲',
          'بلوک ۱۰',
        ]);
        expect(b.state.groups.first.subtitle, 'فاز ۱');
        expect(b.state.groups.first.activities.map((a) => a.title), [
          'نازک‌کاری',
          'نما',
        ]);
        expect(b.state.hasRepeatedTitles, isTrue);

        // ۲. در حالت «بر اساس نوع کار»: همهٔ نازک‌کاری‌ها زیر یک گروه به ترتیب بلوک ۱، ۲، ۱۰
        final byTitleState = b.state.copyWith(
          groupMode: ActivityGroupMode.byTitle,
        );
        expect(byTitleState.groups.map((g) => g.title), ['نازک‌کاری', 'نما']);
        expect(
          byTitleState.groups.first.activities.map(
            (a) => a.shortLocation(projectName: 'برج میلاد'),
          ),
          ['بلوک ۱', 'بلوک ۲', 'بلوک ۱۰'],
        );

        // ۳. جستجو با ارقام فارسی روی نام بلوک
        final searched = b.state.copyWith(query: 'بلوک ۱۰');
        expect(searched.groups.single.title, 'بلوک ۱۰');
        expect(searched.groups.single.activities.single.code, '1.1.10.6');
      },
    );
  });

  group('ActivityDetailBloc (M05)', () {
    blocTest<ActivityDetailBloc, ActivityDetailState>(
      'تاریخچه و درخواست اصلاح باز همین فعالیت',
      setUp: () {
        when(
          () => activities.activity('a1'),
        ).thenAnswer((_) async => pipeActivity);
        when(
          () => activities.project('p1'),
        ).thenAnswer((_) async => pipeProject);
        when(
          () => activities.watchActivity('a1'),
        ).thenAnswer((_) => Stream.value(pipeActivity));
        when(() => reports.watchServerItems()).thenAnswer(
          (_) => Stream.value(const [
            ServerItem(
              id: 'i1',
              reportId: 'r',
              projectId: 'p1',
              activityId: 'a1',
              status: ItemStatus.needsRevision,
            ),
            ServerItem(
              id: 'i2',
              reportId: 'r',
              projectId: 'p1',
              activityId: 'other',
              status: ItemStatus.approved,
            ),
          ]),
        );
      },
      build: () => ActivityDetailBloc(activities, reports, clock),
      act: (b) => b.add(const ActivityDetailStarted('a1')),
      wait: const Duration(milliseconds: 20),
      verify: (b) {
        expect(b.state.history.map((i) => i.id), ['i1']);
        expect(b.state.revision?.id, 'i1');
        expect(b.state.project, pipeProject);
      },
    );

    blocTest<ActivityDetailBloc, ActivityDetailState>(
      'فعالیتی که دیگر سپرده نیست',
      setUp: () {
        when(() => activities.activity('x')).thenAnswer((_) async => null);
        when(
          () => activities.watchActivity('x'),
        ).thenAnswer((_) => Stream.value(null));
        when(
          () => reports.watchServerItems(),
        ).thenAnswer((_) => Stream.value(const []));
      },
      build: () => ActivityDetailBloc(activities, reports, clock),
      act: (b) => b.add(const ActivityDetailStarted('x')),
      wait: const Duration(milliseconds: 20),
      verify: (b) => expect((b.state.loaded, b.state.activity), (true, null)),
    );
  });
}

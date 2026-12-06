import 'package:equatable/equatable.dart';
import 'package:arcban/features/activities/domain/entities/activity_entities.dart';
import 'package:arcban/features/activities/domain/services/activity_schedule.dart';

/// فیلتر وضعیت M04.
enum ActivityFilter { all, today, behind, pending, done }

/// شیوهٔ گروه‌بندی فعالیت‌ها در M04.
enum ActivityGroupMode {
  /// بر اساس ساختار درختی WBS (بخش / بلوک).
  byLocation,

  /// بر اساس عنوان فعالیت (برای سرپرستی که یک نوع کار را در چند بلوک دارد، مثل نازک‌کاری در بلوک ۱ تا ۱۰).
  byTitle,
}

/// گروه نمایشی در M04 (یا یک بخش WBS مثل «بلوک ۱»، یا یک نوع کار مثل «نازک‌کاری»).
final class ActivityGroup extends Equatable {
  const ActivityGroup({
    required this.key,
    required this.mode,
    required this.title,
    required this.activities,
    this.project,
    this.subtitle,
    this.parentCode,
    this.behindCount = 0,
    this.dueTodayCount = 0,
    this.pendingCount = 0,
    this.doneCount = 0,
  });

  final String key;
  final ActivityGroupMode mode;
  final Project? project;
  final String title;
  final String? subtitle;
  final String? parentCode;
  final List<Activity> activities;
  final int behindCount;
  final int dueTodayCount;
  final int pendingCount;
  final int doneCount;

  @override
  List<Object?> get props => [
    key,
    mode,
    project,
    title,
    subtitle,
    parentCode,
    activities,
    behindCount,
    dueTodayCount,
    pendingCount,
    doneCount,
  ];
}

/// سرویس خالص دامنه‌ای برای مرتب‌سازی طبیعی WBS، جستجو، فیلتر و گروه‌بندی M04 (بدون وابستگی به Flutter).
abstract final class ActivityGrouping {
  static final _codeSplit = RegExp(r'[.\-/]');
  static final _digitsOnly = RegExp(r'^\d+$');
  static final _whitespace = RegExp(r'\s+');

  /// مقایسهٔ طبیعی کد WBS تا `1.1.2` پیش از `1.1.10` بیاید.
  static int compareWbsCode(String a, String b) {
    final partsA = a.split(_codeSplit);
    final partsB = b.split(_codeSplit);
    final len = partsA.length < partsB.length ? partsA.length : partsB.length;
    for (var i = 0; i < len; i++) {
      final segA = partsA[i];
      final segB = partsB[i];
      if (_digitsOnly.hasMatch(segA) && _digitsOnly.hasMatch(segB)) {
        final numA = int.tryParse(segA) ?? 0;
        final numB = int.tryParse(segB) ?? 0;
        if (numA != numB) return numA.compareTo(numB);
      }
      final cmp = segA.compareTo(segB);
      if (cmp != 0) return cmp;
    }
    return partsA.length.compareTo(partsB.length);
  }

  /// مرتب‌سازی فعالیت‌ها بر اساس ترتیب عمقی درخت WBS (در همان پروژه) و در ادامه کد طبیعی.
  static int compareActivities(Activity a, Activity b) {
    if (a.projectId == b.projectId && a.sortIndex != b.sortIndex) {
      return a.sortIndex.compareTo(b.sortIndex);
    }
    return compareWbsCode(a.code, b.code);
  }

  /// نرمال‌سازی متن فارسی/عربی و ارقام برای جستجوی بدون خطا.
  static String normalizeText(String raw) {
    final buf = StringBuffer();
    for (final rune in raw.trim().toLowerCase().runes) {
      final ch = switch (rune) {
        0x064A => 'ی', // ي
        0x0643 => 'ک', // ك
        0x0629 => 'ه', // ة
        0x0622 || 0x0623 || 0x0625 => 'ا', // آ أ إ
        0x200C => ' ', // ZWNJ
        >= 0x06F0 && <= 0x06F9 => String.fromCharCode(
          0x30 + (rune - 0x06F0),
        ), // ۰-۹
        >= 0x0660 && <= 0x0669 => String.fromCharCode(
          0x30 + (rune - 0x0660),
        ), // ٠-٩
        _ => String.fromCharCode(rune),
      };
      buf.write(ch);
    }
    return buf.toString().replaceAll(_whitespace, ' ').trim();
  }

  static bool matchesFilter(Activity a, ActivityFilter filter, String today) =>
      switch (filter) {
        ActivityFilter.all => true,
        ActivityFilter.today => ActivitySchedule.isDueToday(a, today),
        ActivityFilter.behind =>
          (ActivitySchedule.deviation(a, today) ?? 0) < -0.05,
        ActivityFilter.pending => a.lastPendingPercent != null,
        ActivityFilter.done => a.approvedPercent >= 100,
      };

  static bool matchesQuery(Activity a, Project? project, String rawQuery) {
    final q = normalizeText(rawQuery);
    if (q.isEmpty) return true;
    final haystack = normalizeText(
      [
        a.title,
        a.code,
        if (project != null) project.name,
        for (final anc in a.ancestors) ...[anc.title, anc.code],
      ].join(' '),
    );
    for (final token in q.split(' ')) {
      if (token.isNotEmpty && !haystack.contains(token)) return false;
    }
    return true;
  }

  /// تعداد فعالیت‌ها به تفکیک هر فیلتر وضعیت (روی محدودهٔ پروژه و جستجوی فعلی).
  static Map<ActivityFilter, int> filterCounts(
    List<Activity> scoped,
    String today,
  ) => {
    for (final f in ActivityFilter.values)
      f: scoped.where((a) => matchesFilter(a, f, today)).length,
  };

  /// آیا عنوان تکراری در بخش‌های مختلف وجود دارد (مثلاً «نازک‌کاری» در چند بلوک)؟
  static bool hasRepeatedTitles(List<Activity> activities) {
    final seen = <String>{};
    for (final a in activities) {
      final key = normalizeText(a.title);
      if (key.isEmpty) continue;
      if (!seen.add(key)) return true;
    }
    return false;
  }

  /// استنتاج کد والد از کد فرزندان وقتی پاسخ قدیمی سرور `ancestors` نداشته باشد.
  static String? inferredParentCode(List<Activity> children) {
    if (children.isEmpty) return null;
    final parts = children.first.code.split(_codeSplit);
    if (parts.length < 2) return null;
    final prefix = children.first.code.substring(
      0,
      children.first.code.length - parts.last.length - 1,
    );
    return children.every((c) => c.code.startsWith(prefix)) ? prefix : null;
  }

  static List<ActivityGroup> buildGroups({
    required List<Project> projects,
    required List<Activity> activities,
    required ActivityGroupMode mode,
    required ActivityFilter filter,
    required String today,
    String? projectId,
    String query = '',
  }) {
    final projectById = {for (final p in projects) p.id: p};
    final visible = [
      for (final a in activities)
        if ((projectId == null || a.projectId == projectId) &&
            matchesFilter(a, filter, today) &&
            matchesQuery(a, projectById[a.projectId], query))
          a,
    ]..sort(compareActivities);

    if (visible.isEmpty) return const [];
    return switch (mode) {
      ActivityGroupMode.byLocation => _groupByLocation(
        projects,
        projectById,
        visible,
        today,
      ),
      ActivityGroupMode.byTitle => _groupByTitle(projectById, visible, today),
    };
  }

  static List<ActivityGroup> _groupByLocation(
    List<Project> projects,
    Map<String, Project> projectById,
    List<Activity> visible,
    String today,
  ) {
    final result = <ActivityGroup>[];
    final orderedProjects = [
      ...projects,
      for (final pid in {for (final a in visible) a.projectId})
        if (!projectById.containsKey(pid))
          Project(id: pid, name: '', rules: const ReportRules()),
    ];
    for (final p in orderedProjects) {
      final mine = visible.where((a) => a.projectId == p.id).toList();
      if (mine.isEmpty) continue;
      final byParent = <String, List<Activity>>{};
      for (final a in mine) {
        final key = a.parentId ?? a.parent?.id ?? '__root__';
        byParent.putIfAbsent(key, () => []).add(a);
      }
      for (final entry in byParent.entries) {
        final list = entry.value;
        final sample = list.first;
        final parent = sample.parent;
        final parentCode = parent?.code ?? inferredParentCode(list);
        final meaningful = sample.meaningfulAncestors(projectName: p.name);
        final title = meaningful.isNotEmpty
            ? meaningful.last.title
            : (parent?.title ??
                  (parentCode != null
                      ? 'بخش $parentCode'
                      : (p.name.isNotEmpty ? p.name : 'فعالیت‌ها')));
        final breadcrumb = sample.locationPath(
          projectName: p.name,
          includeImmediateParent: false,
        );
        result.add(
          _makeGroup(
            key: 'loc:${p.id}:${entry.key}',
            mode: ActivityGroupMode.byLocation,
            project: p,
            title: title,
            subtitle: breadcrumb,
            parentCode: parentCode,
            activities: list,
            today: today,
          ),
        );
      }
    }
    return result;
  }

  static List<ActivityGroup> _groupByTitle(
    Map<String, Project> projectById,
    List<Activity> visible,
    String today,
  ) {
    final buckets = <String, List<Activity>>{};
    final displayTitle = <String, String>{};
    for (final a in visible) {
      final key = normalizeText(a.title);
      buckets.putIfAbsent(key, () => []).add(a);
      displayTitle.putIfAbsent(key, a.title.trim);
    }
    final entries = buckets.entries.toList()
      ..sort((a, b) {
        // گروه‌های دارای چند بخش اول نمایش داده می‌شوند؛ در تساوی ترتیب WBS حفظ می‌شود.
        final countCmp = b.value.length.compareTo(a.value.length);
        if (countCmp != 0) return countCmp;
        return compareActivities(a.value.first, b.value.first);
      });
    return [
      for (final e in entries)
        _makeGroup(
          key: 'title:${e.key}',
          mode: ActivityGroupMode.byTitle,
          project: _singleProjectOf(e.value, projectById),
          title: displayTitle[e.key] ?? e.key,
          subtitle: _projectsSubtitleOf(e.value, projectById),
          parentCode: null,
          activities: e.value,
          today: today,
        ),
    ];
  }

  static Project? _singleProjectOf(
    List<Activity> items,
    Map<String, Project> projectById,
  ) {
    final pids = {for (final a in items) a.projectId};
    if (pids.length != 1) return null;
    return projectById[pids.first];
  }

  static String? _projectsSubtitleOf(
    List<Activity> items,
    Map<String, Project> projectById,
  ) {
    final names = {
      for (final a in items)
        if ((projectById[a.projectId]?.name ?? '').isNotEmpty)
          projectById[a.projectId]!.name,
    };
    if (names.length <= 1) return null;
    return names.join(' · ');
  }

  static ActivityGroup _makeGroup({
    required String key,
    required ActivityGroupMode mode,
    required Project? project,
    required String title,
    required String? subtitle,
    required String? parentCode,
    required List<Activity> activities,
    required String today,
  }) => ActivityGroup(
    key: key,
    mode: mode,
    project: project,
    title: title,
    subtitle: subtitle,
    parentCode: parentCode,
    activities: activities,
    behindCount: activities
        .where((a) => matchesFilter(a, ActivityFilter.behind, today))
        .length,
    dueTodayCount: activities
        .where((a) => matchesFilter(a, ActivityFilter.today, today))
        .length,
    pendingCount: activities
        .where((a) => matchesFilter(a, ActivityFilter.pending, today))
        .length,
    doneCount: activities
        .where((a) => matchesFilter(a, ActivityFilter.done, today))
        .length,
  );
}

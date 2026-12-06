import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:arcban/core/database/app_database.dart';

void main() {
  test(
    'پایگاه دادهٔ نسخهٔ ۱ به ۳ می‌رود: اعلان‌ها، یادآوری و مسیر WBS فعالیت‌ها اضافه و دادهٔ موجود حفظ می‌شود',
    () async {
      final db = AppDatabase(
        NativeDatabase.memory(
          setup: (raw) {
            raw
              ..execute('''
              CREATE TABLE projects (
                id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, site_lat REAL, site_lng REAL, radius_m REAL,
                min_photos INTEGER NOT NULL DEFAULT 0, max_jump_pct REAL, allow_decrease INTEGER NOT NULL DEFAULT 0,
                late_after_hours INTEGER, gps_mode TEXT, approval_mode TEXT, calendar_json TEXT NOT NULL DEFAULT '{}')
            ''')
              ..execute('''
              CREATE TABLE activities (
                id TEXT NOT NULL PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, code TEXT NOT NULL, title TEXT NOT NULL,
                method TEXT NOT NULL, unit TEXT, total_quantity REAL, steps_json TEXT, planned_start TEXT, planned_finish TEXT,
                approved_percent REAL NOT NULL DEFAULT 0, approved_quantity REAL, last_pending_percent REAL,
                plan_json TEXT NOT NULL DEFAULT '[]', approver_user_id TEXT, approver_name TEXT)
            ''')
              ..execute(
                "INSERT INTO projects (id, name) VALUES ('p1', 'پروژه')",
              )
              ..execute(
                "INSERT INTO activities (id, project_id, code, title, method) VALUES ('a1', 'p1', '1.1.2', 'نازک‌کاری', 'percent')",
              )
              ..execute('PRAGMA user_version = 1');
          },
        ),
      );
      addTearDown(db.close);
      final project = await db.select(db.projects).getSingle();
      expect(
        (project.name, project.reminderEnabled, project.reminderTime),
        ('پروژه', true, '17:00'),
      );
      final act = await db.select(db.activities).getSingle();
      expect(
        (act.title, act.ancestorsJson, act.sortIndex),
        ('نازک‌کاری', '[]', 0),
      );
      await db
          .into(db.notifications)
          .insert(
            NotificationsCompanion.insert(
              id: 'n1',
              code: 'X',
              title: 't',
              createdAt: '2026-11-20T00:00:00Z',
            ),
          );
      expect(await db.select(db.notifications).get(), hasLength(1));
      expect(db.schemaVersion, 3);
    },
  );
}

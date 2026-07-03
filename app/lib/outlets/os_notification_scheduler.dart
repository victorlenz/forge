import 'dart:convert';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

import 'notification_scheduler.dart';

/// OS-backed [NotificationScheduler] using flutter_local_notifications. Schedules real device
/// notifications that fire even when the app is closed — display-only, as the contract requires
/// (no code runs at fire time). The scheduled time is stored in the payload so [list] can report
/// it (the plugin itself does not retain the fire time).
///
/// Scheduling uses the absolute instant of the requested time (converted through UTC), so the
/// notification fires at the correct moment without resolving the device's named timezone.
class OsNotificationScheduler implements NotificationScheduler {
  OsNotificationScheduler._(this._plugin);

  final FlutterLocalNotificationsPlugin _plugin;

  static const String _channelId = 'forge_reminders';
  static const String _channelName = 'Reminders';
  static const String _channelDescription = 'Mini-app reminders';

  /// Initialize timezones, the plugin, the channel, and request notification permission. Returns
  /// a ready scheduler. Callers should fall back to an in-memory scheduler if this throws.
  static Future<OsNotificationScheduler> initialize() async {
    tz_data.initializeTimeZones();

    final plugin = FlutterLocalNotificationsPlugin();
    await plugin.initialize(const InitializationSettings(
      android: AndroidInitializationSettings('ic_stat_notify'),
    ));

    final android = plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(
      const AndroidNotificationChannel(_channelId, _channelName, description: _channelDescription),
    );
    await android?.requestNotificationsPermission();

    return OsNotificationScheduler._(plugin);
  }

  @override
  Future<String> schedule({required String title, String? body, required DateTime at}) async {
    final id = _idFor(at, title);
    await _plugin.zonedSchedule(
      id,
      title,
      body,
      tz.TZDateTime.from(at, tz.UTC),
      const NotificationDetails(
        android: AndroidNotificationDetails(
          _channelId,
          _channelName,
          channelDescription: _channelDescription,
          icon: 'ic_stat_notify',
        ),
      ),
      androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
      uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
      payload: jsonEncode({'title': title, 'at': at.toIso8601String()}),
    );
    return id.toString();
  }

  @override
  Future<void> cancel(String id) async {
    final numericId = int.tryParse(id);
    if (numericId != null) await _plugin.cancel(numericId);
  }

  @override
  Future<List<ScheduledNotification>> list() async {
    final pending = await _plugin.pendingNotificationRequests();
    return pending
        .map((request) => ScheduledNotification(
              id: request.id.toString(),
              title: request.title ?? '',
              at: _scheduledAt(request.payload) ?? '',
            ))
        .toList();
  }

  /// A stable, positive 31-bit id derived from the fire time and title (the plugin keys on int).
  int _idFor(DateTime at, String title) {
    final seconds = at.millisecondsSinceEpoch ~/ 1000;
    return (seconds ^ title.hashCode) & 0x7fffffff;
  }

  String? _scheduledAt(String? payload) {
    if (payload == null) return null;
    try {
      return (jsonDecode(payload) as Map<String, dynamic>)['at'] as String?;
    } catch (_) {
      return null;
    }
  }
}

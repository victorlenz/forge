/// A scheduled notification record returned to mini-apps. Mirrors ScheduledNotification
/// in contract/bridge.d.ts.
class ScheduledNotification {
  const ScheduledNotification({required this.id, required this.title, required this.at});

  final String id;
  final String title;
  final String at; // ISO 8601

  Map<String, dynamic> toJson() => {'id': id, 'title': title, 'at': at};
}

/// Seam between the notifications outlet and the actual OS scheduler. Keeping this an
/// interface lets the outlet be unit-tested with a fake, and lets the real OS-backed
/// implementation (local notifications plugin) be swapped in without touching outlet logic.
abstract class NotificationScheduler {
  /// Schedule a display-only notification. Returns its new id.
  Future<String> schedule({required String title, String? body, required DateTime at});

  Future<void> cancel(String id);

  Future<List<ScheduledNotification>> list();
}

/// In-memory scheduler. Used by tests, and stands in on-device until the OS-backed
/// implementation is wired (that step needs a real device to verify). It does not fire
/// real notifications.
class InMemoryNotificationScheduler implements NotificationScheduler {
  final Map<String, ScheduledNotification> _byId = {};
  int _seq = 0;

  @override
  Future<String> schedule({required String title, String? body, required DateTime at}) async {
    final id = 'n${++_seq}';
    _byId[id] = ScheduledNotification(id: id, title: title, at: at.toIso8601String());
    return id;
  }

  @override
  Future<void> cancel(String id) async {
    _byId.remove(id);
  }

  @override
  Future<List<ScheduledNotification>> list() async => _byId.values.toList();
}

import '../bridge/forge_error.dart';
import '../bridge/outlet.dart';
import '../bridge/verdict.dart';
import 'notification_scheduler.dart';

/// The `notifications` outlet: schedule/cancel/list display-only local notifications. An
/// "alarm" is a scheduled notification — no code runs at fire time. Validates the request,
/// then delegates to a [NotificationScheduler].
class NotificationsOutlet implements Outlet {
  NotificationsOutlet(this.scheduler);

  final NotificationScheduler scheduler;

  @override
  String get name => 'notifications';

  @override
  Future<Object?> call(String method, List<dynamic> args, {required bool dryRun}) async {
    switch (method) {
      case 'schedule':
        return _schedule(args.isNotEmpty ? args[0] : null, dryRun);
      case 'cancel':
        return _cancel(args.isNotEmpty ? args[0] : null, dryRun);
      case 'list':
        return (await scheduler.list()).map((n) => n.toJson()).toList();
      default:
        throw ForgeError.internal('unknown notifications method: $method');
    }
  }

  Future<Map<String, dynamic>> _schedule(Object? rawSpec, bool dryRun) async {
    if (rawSpec is! Map) {
      return _fail(const ForgeIssue('invalid_spec', 'schedule expects a notification object'));
    }
    final spec = rawSpec.cast<String, dynamic>();

    final title = spec['title'];
    if (title is! String || title.isEmpty) {
      return _fail(const ForgeIssue('invalid_title', 'title is required', 'title'));
    }
    final at = _parseFutureTime(spec['at']);
    if (at == null) {
      return _fail(const ForgeIssue('invalid_time', 'at must be an ISO 8601 datetime in the future', 'at'));
    }

    if (dryRun) return {'ok': true, 'errors': <Object>[]};

    final body = spec['body'] is String ? spec['body'] as String : null;
    final id = await scheduler.schedule(title: title, body: body, at: at);
    return {'ok': true, 'errors': <Object>[], 'id': id};
  }

  Future<Verdict> _cancel(Object? rawId, bool dryRun) async {
    if (rawId is! String || rawId.isEmpty) {
      return Verdict.failOne('invalid_id', 'cancel expects a notification id', 'id');
    }
    if (!dryRun) await scheduler.cancel(rawId);
    return Verdict.success;
  }

  /// Parse an ISO 8601 time and require it to be in the future.
  DateTime? _parseFutureTime(Object? value) {
    if (value is! String) return null;
    final parsed = DateTime.tryParse(value);
    if (parsed == null || !parsed.isAfter(DateTime.now())) return null;
    return parsed;
  }

  Map<String, dynamic> _fail(ForgeIssue issue) => {
        'ok': false,
        'errors': [issue.toJson()],
      };
}

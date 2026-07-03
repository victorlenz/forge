// Unit tests for the forge bridge and storage outlet. These run on the host VM
// (no device needed) via `flutter test`.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:forge_app/bridge/forge_bridge.dart';
import 'package:forge_app/bridge/forge_error.dart';
import 'package:forge_app/bridge/verdict.dart';
import 'package:forge_app/outlets/notification_scheduler.dart';
import 'package:forge_app/outlets/notifications_outlet.dart';
import 'package:forge_app/outlets/storage_outlet.dart';

void main() {
  late Directory tempDir;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('forge_test_');
  });

  tearDown(() async {
    if (tempDir.existsSync()) await tempDir.delete(recursive: true);
  });

  StorageOutlet outletFor(String appId) => StorageOutlet(appId: appId, baseDir: tempDir);

  group('StorageOutlet', () {
    test('set then get returns the value', () async {
      final outlet = outletFor('a');
      final verdict = await outlet.call('set', ['count', 3], dryRun: false) as Verdict;
      expect(verdict.ok, isTrue);
      expect(await outlet.call('get', ['count'], dryRun: false), 3);
    });

    test('persists across outlet instances (reload from disk)', () async {
      await outletFor('a').call('set', ['count', 7], dryRun: false);
      expect(await outletFor('a').call('get', ['count'], dryRun: false), 7);
    });

    test('namespaces are isolated by appId', () async {
      await outletFor('a').call('set', ['count', 1], dryRun: false);
      expect(await outletFor('b').call('get', ['count'], dryRun: false), isNull);
    });

    test('dryRun does not persist', () async {
      final outlet = outletFor('a');
      final verdict = await outlet.call('set', ['count', 9], dryRun: true) as Verdict;
      expect(verdict.ok, isTrue);
      expect(await outletFor('a').call('get', ['count'], dryRun: false), isNull);
    });

    test('rejects an oversized value with a verdict, not a throw', () async {
      final big = 'x' * (StorageOutlet.maxValueBytes + 1);
      final verdict = await outletFor('a').call('set', ['k', big], dryRun: false) as Verdict;
      expect(verdict.ok, isFalse);
      expect(verdict.errors.single.code, 'value_too_large');
    });

    test('unknown method throws ForgeError', () async {
      expect(
        () => outletFor('a').call('frobnicate', [], dryRun: false),
        throwsA(isA<ForgeError>()),
      );
    });
  });

  group('NotificationsOutlet', () {
    NotificationsOutlet outlet() => NotificationsOutlet(InMemoryNotificationScheduler());
    String future() => DateTime.now().add(const Duration(hours: 1)).toIso8601String();
    String past() => DateTime.now().subtract(const Duration(hours: 1)).toIso8601String();

    test('schedules a valid notification and lists it', () async {
      final n = outlet();
      final result = await n.call('schedule', [
        {'title': 'Drink water', 'at': future()}
      ], dryRun: false) as Map;
      expect(result['ok'], isTrue);
      expect(result['id'], isNotNull);
      final listed = await n.call('list', [], dryRun: false) as List;
      expect(listed, hasLength(1));
    });

    test('rejects an empty title', () async {
      final result = await outlet().call('schedule', [
        {'title': '', 'at': future()}
      ], dryRun: false) as Map;
      expect(result['ok'], isFalse);
      expect((result['errors'] as List).single['code'], 'invalid_title');
    });

    test('rejects a time in the past', () async {
      final result = await outlet().call('schedule', [
        {'title': 'x', 'at': past()}
      ], dryRun: false) as Map;
      expect(result['ok'], isFalse);
      expect((result['errors'] as List).single['code'], 'invalid_time');
    });

    test('dryRun does not record the notification', () async {
      final n = outlet();
      await n.call('schedule', [
        {'title': 'x', 'at': future()}
      ], dryRun: true);
      expect(await n.call('list', [], dryRun: false), isEmpty);
    });
  });

  group('ForgeBridge', () {
    test('resolves a successful call', () async {
      final calls = <String>[];
      final bridge = ForgeBridge(
        outlets: [outletFor('a')],
        runJs: (js) async => calls.add(js),
      );
      await bridge.onMessage(jsonEncode(
          {'id': 1, 'outlet': 'storage', 'method': 'set', 'args': ['k', 1], 'dryRun': false}));
      expect(calls.single, contains('__forgeResolve'));
    });

    test('rejects an unknown outlet as capability_missing', () async {
      final calls = <String>[];
      final bridge = ForgeBridge(outlets: const [], runJs: (js) async => calls.add(js));
      await bridge.onMessage(jsonEncode(
          {'id': 2, 'outlet': 'camera', 'method': 'snap', 'args': [], 'dryRun': false}));
      expect(calls.single, contains('__forgeReject'));
      expect(calls.single, contains('capability_missing'));
    });
  });
}

import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import '../bridge/forge_error.dart';
import '../bridge/outlet.dart';
import '../bridge/verdict.dart';

/// Key-value persistence scoped to one mini-app's namespace. Backed by a single JSON file
/// per app under [baseDir]. Writes are idempotent full overwrites; values are size-capped.
///
/// Pure Dart — no platform channel needed. Later native-backed outlets (call blocker) will
/// follow the same [Outlet] contract.
class StorageOutlet implements Outlet {
  StorageOutlet({required this.appId, required this.baseDir});

  final String appId;
  final Directory baseDir;

  /// Cap on a single serialized value. Keeps a mini-app from filling the disk.
  static const int maxValueBytes = 64 * 1024;

  Map<String, dynamic>? _cache;

  @override
  String get name => 'storage';

  @override
  Future<Object?> call(String method, List<dynamic> args, {required bool dryRun}) async {
    final store = await _store();
    switch (method) {
      case 'get':
        return store[_key(args, 0)];
      case 'keys':
        return store.keys.toList();
      case 'set':
        return _set(store, _key(args, 0), args.length > 1 ? args[1] : null, dryRun);
      case 'remove':
        return _remove(store, _key(args, 0), dryRun);
      default:
        throw ForgeError.internal('unknown storage method: $method');
    }
  }

  Future<Verdict> _set(Map<String, dynamic> store, String key, Object? value, bool dryRun) async {
    if (key.isEmpty) return Verdict.failOne('invalid_key', 'key must not be empty', 'key');
    final encoded = jsonEncode(value);
    if (encoded.length > maxValueBytes) {
      return Verdict.failOne('value_too_large', 'value exceeds $maxValueBytes bytes', 'value');
    }
    if (!dryRun) {
      store[key] = value;
      await _flush(store);
    }
    return Verdict.success;
  }

  Future<Verdict> _remove(Map<String, dynamic> store, String key, bool dryRun) async {
    if (!dryRun) {
      store.remove(key);
      await _flush(store);
    }
    return Verdict.success;
  }

  String _key(List<dynamic> args, int index) {
    if (args.length <= index || args[index] is! String) {
      throw ForgeError.internal('storage call missing string key');
    }
    return args[index] as String;
  }

  Future<Map<String, dynamic>> _store() async {
    final cache = _cache;
    if (cache != null) return cache;
    final file = _file();
    final loaded = await file.exists()
        ? jsonDecode(await file.readAsString()) as Map<String, dynamic>
        : <String, dynamic>{};
    return _cache = loaded;
  }

  Future<void> _flush(Map<String, dynamic> store) async {
    final file = _file();
    await file.parent.create(recursive: true);
    await file.writeAsString(jsonEncode(store));
  }

  File _file() => File(p.join(baseDir.path, 'forge_storage', '$appId.json'));
}

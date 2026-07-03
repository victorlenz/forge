import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../model/project.dart';

/// Persists projects on-device, one JSON file per project under docs/forge_projects/. This is
/// what keeps a conversation from being lost on navigation: the chat autosaves here every turn.
class ProjectStore {
  ProjectStore._(this._dir);

  final Directory _dir;
  final Random _random = Random();

  static Future<ProjectStore> open() async {
    final docs = await getApplicationDocumentsDirectory();
    final dir = Directory(p.join(docs.path, 'forge_projects'));
    await dir.create(recursive: true);
    return ProjectStore._(dir);
  }

  /// A store rooted at a given directory, for tests that avoid path_provider.
  @visibleForTesting
  factory ProjectStore.at(Directory dir) {
    dir.createSync(recursive: true);
    return ProjectStore._(dir);
  }

  /// Projects, most-recently-updated first.
  Future<List<Project>> list() async {
    final files = _dir.listSync().whereType<File>().where((f) => f.path.endsWith('.json'));
    final projects = <Project>[];
    for (final file in files) {
      projects.add(Project.fromJson(jsonDecode(await file.readAsString()) as Map<String, dynamic>));
    }
    projects.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
    return projects;
  }

  Future<void> save(Project project) async =>
      File(_fileFor(project.id)).writeAsString(jsonEncode(project.toJson()));

  Future<void> remove(String id) async {
    final file = File(_fileFor(id));
    if (file.existsSync()) await file.delete();
  }

  /// A locally-unique project id.
  String newId() => 'p_${DateTime.now().microsecondsSinceEpoch}_${_random.nextInt(1 << 32)}';

  String _fileFor(String id) => p.join(_dir.path, '$id.json');
}

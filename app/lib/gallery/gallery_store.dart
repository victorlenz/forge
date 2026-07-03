import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../model/bundle.dart';
import 'seed.dart';

/// Installs a set of bundle files under an id and returns the loaded bundle. The seam the create
/// flow installs through, so it can be faked in tests without touching the filesystem.
abstract class BundleInstaller {
  Future<AppBundle> install(String id, Map<String, String> files);
}

/// Owns the on-disk gallery of installed mini-app bundles. Each bundle is a directory under
/// the app's documents dir holding manifest.json and its entry file.
class GalleryStore implements BundleInstaller {
  GalleryStore._(this._root, this.storageDir);

  final Directory _root;

  /// Where mini-app key-value storage is persisted (kept separate from bundle files).
  final Directory storageDir;

  static Future<GalleryStore> open() async {
    final docs = await getApplicationDocumentsDirectory();
    final root = Directory(p.join(docs.path, 'forge_gallery'));
    final storage = Directory(p.join(docs.path, 'forge_data'));
    await root.create(recursive: true);
    await storage.create(recursive: true);
    return GalleryStore._(root, storage);
  }

  /// Bundles currently installed, newest-first by name.
  Future<List<AppBundle>> list() async {
    final dirs = _root.listSync().whereType<Directory>();
    final bundles = <AppBundle>[];
    for (final dir in dirs) {
      if (File(p.join(dir.path, 'manifest.json')).existsSync()) {
        bundles.add(await AppBundle.load(dir));
      }
    }
    bundles.sort((a, b) => a.manifest.name.compareTo(b.manifest.name));
    return bundles;
  }

  /// The installed bundle with this id, or null if none is installed.
  Future<AppBundle?> find(String id) async {
    final dir = Directory(p.join(_root.path, id));
    if (!File(p.join(dir.path, 'manifest.json')).existsSync()) return null;
    return AppBundle.load(dir);
  }

  /// Write a bundle to the gallery, overwriting any existing one with the same id.
  @override
  Future<AppBundle> install(String id, Map<String, String> files) async {
    final dir = Directory(p.join(_root.path, id));
    if (dir.existsSync()) await dir.delete(recursive: true);
    await dir.create(recursive: true);
    for (final entry in files.entries) {
      await File(p.join(dir.path, entry.key)).writeAsString(entry.value);
    }
    return AppBundle.load(dir);
  }

  /// Install the built-in demo bundle if the gallery is empty.
  Future<void> seedIfEmpty() async {
    if ((await list()).isNotEmpty) return;
    await install(habitCounterSeed.id, {
      'manifest.json': habitCounterSeed.manifestJson,
      habitCounterSeed.entryName: habitCounterSeed.entryContent,
    });
  }
}

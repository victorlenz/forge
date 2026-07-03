import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import 'manifest.dart';

/// A sealed artifact stored in the gallery: a directory holding manifest.json and the
/// entry file (artifact.html for Type A). [id] is the gallery folder name.
class AppBundle {
  const AppBundle({required this.id, required this.dir, required this.manifest});

  final String id;
  final String dir;
  final Manifest manifest;

  File get entryFile => File(p.join(dir, manifest.entry));

  /// Load a bundle from a directory, reading and parsing its manifest.
  static Future<AppBundle> load(Directory dir) async {
    final manifestFile = File(p.join(dir.path, 'manifest.json'));
    final manifest = Manifest.fromJson(
      jsonDecode(await manifestFile.readAsString()) as Map<String, dynamic>,
    );
    return AppBundle(id: p.basename(dir.path), dir: dir.path, manifest: manifest);
  }
}

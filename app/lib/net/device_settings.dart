import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

/// How this device reaches the owner's server: the base URL and the shared secret sent on
/// every request. There is no login — a single per-device secret, matching the server's
/// DEVICE_SECRET (PRD §7.2).
@immutable
class DeviceSettings {
  const DeviceSettings({required this.baseUrl, required this.deviceSecret});

  final String baseUrl;
  final String deviceSecret;

  /// Android emulator defaults: 10.0.2.2 is the host loopback as seen from the emulator, and
  /// the secret matches the server's dev `.env`. Editable at runtime via the settings dialog.
  static const DeviceSettings defaults = DeviceSettings(
    baseUrl: 'http://10.0.2.2:8080',
    deviceSecret: 'forge-dev-secret-2f9c1a7b4e6d8a0c3b5e7f9a1c2d4e6f',
  );

  DeviceSettings copyWith({String? baseUrl, String? deviceSecret}) => DeviceSettings(
        baseUrl: baseUrl ?? this.baseUrl,
        deviceSecret: deviceSecret ?? this.deviceSecret,
      );

  Map<String, dynamic> toJson() => {'baseUrl': baseUrl, 'deviceSecret': deviceSecret};

  factory DeviceSettings.fromJson(Map<String, dynamic> json) => DeviceSettings(
        baseUrl: json['baseUrl'] as String? ?? defaults.baseUrl,
        deviceSecret: json['deviceSecret'] as String? ?? defaults.deviceSecret,
      );
}

/// Holds the current [DeviceSettings], persists changes, and notifies listeners (so an already
/// constructed [ForgeClient] always reads the latest values).
class SettingsController extends ValueNotifier<DeviceSettings> {
  SettingsController(super.value);

  static Future<SettingsController> load() async {
    final file = await _file();
    if (await file.exists()) {
      try {
        final json = jsonDecode(await file.readAsString()) as Map<String, dynamic>;
        return SettingsController(DeviceSettings.fromJson(json));
      } catch (_) {
        // Corrupt settings file — fall back to defaults rather than failing to launch.
      }
    }
    return SettingsController(DeviceSettings.defaults);
  }

  Future<void> update(DeviceSettings settings) async {
    value = settings;
    final file = await _file();
    await file.writeAsString(jsonEncode(settings.toJson()));
  }

  static Future<File> _file() async {
    final docs = await getApplicationDocumentsDirectory();
    return File(p.join(docs.path, 'forge_settings.json'));
  }
}

import 'package:flutter/material.dart';

import 'gallery/gallery_screen.dart';
import 'net/device_settings.dart';
import 'net/forge_client.dart';
import 'outlets/notification_scheduler.dart';
import 'outlets/os_notification_scheduler.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final settings = await SettingsController.load();
  runApp(ForgeApp(
    settings: settings,
    client: ForgeClient(settings),
    scheduler: await _buildScheduler(),
  ));
}

/// Use the OS-backed scheduler when it initializes; fall back to the in-memory one so a
/// notifications-plugin failure never blocks the app from launching.
Future<NotificationScheduler> _buildScheduler() async {
  try {
    return await OsNotificationScheduler.initialize();
  } catch (_) {
    return InMemoryNotificationScheduler();
  }
}

/// Forge host shell: the gallery + WebView runtime, plus the chat-driven create flow. The server
/// client, settings, and notification scheduler are built once here and injected down.
class ForgeApp extends StatelessWidget {
  const ForgeApp({super.key, required this.settings, required this.client, required this.scheduler});

  final SettingsController settings;
  final ForgeClient client;
  final NotificationScheduler scheduler;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Forge',
      theme: ThemeData(colorSchemeSeed: Colors.indigo, useMaterial3: true),
      home: GalleryScreen(client: client, settings: settings, scheduler: scheduler),
    );
  }
}

import 'package:flutter/material.dart';

import '../net/device_settings.dart';

/// Edit the server base URL and device secret. Saved via [SettingsController] so the live
/// [ForgeClient] picks up the change immediately.
Future<void> showSettingsDialog(BuildContext context, SettingsController controller) async {
  final current = controller.value;
  final baseUrl = TextEditingController(text: current.baseUrl);
  final secret = TextEditingController(text: current.deviceSecret);

  final saved = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('Server settings'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: baseUrl,
            decoration: const InputDecoration(labelText: 'Base URL', hintText: 'http://10.0.2.2:8080'),
            autocorrect: false,
          ),
          const SizedBox(height: 12),
          TextField(
            controller: secret,
            decoration: const InputDecoration(labelText: 'Device secret'),
            autocorrect: false,
          ),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Save')),
      ],
    ),
  );

  if (saved == true) {
    await controller.update(current.copyWith(baseUrl: baseUrl.text.trim(), deviceSecret: secret.text.trim()));
  }
  baseUrl.dispose();
  secret.dispose();
}

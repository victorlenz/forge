import 'package:flutter/material.dart';

import '../model/bundle.dart';
import '../net/device_settings.dart';
import '../net/forge_client.dart';
import '../outlets/notification_scheduler.dart';
import '../projects/projects_screen.dart';
import '../runtime/webview_host.dart';
import '../settings/settings_dialog.dart';
import 'gallery_store.dart';

/// The home screen: lists installed mini-apps and launches one into the WebView runtime. Creating
/// and modifying apps happens in the chat-driven [ProjectsScreen], reached from the button below;
/// a project installs its bundle here when it finishes, ready to run.
class GalleryScreen extends StatefulWidget {
  const GalleryScreen({
    super.key,
    required this.client,
    required this.settings,
    required this.scheduler,
  });

  final ForgeClient client;
  final SettingsController settings;
  final NotificationScheduler scheduler;

  @override
  State<GalleryScreen> createState() => _GalleryScreenState();
}

class _GalleryScreenState extends State<GalleryScreen> {
  GalleryStore? _store;
  List<AppBundle> _bundles = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final store = await GalleryStore.open();
    await store.seedIfEmpty();
    final bundles = await store.list();
    if (mounted) {
      setState(() {
        _store = store;
        _bundles = bundles;
      });
    }
  }

  void _launch(AppBundle bundle) {
    final store = _store;
    if (store == null) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => RuntimeScreen(
          bundle: bundle,
          storageDir: store.storageDir,
          client: widget.client,
          scheduler: widget.scheduler,
        ),
      ),
    );
  }

  Future<void> _openProjects() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ProjectsScreen(client: widget.client, scheduler: widget.scheduler),
      ),
    );
    await _load(); // A project may have installed a new app while we were away.
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Forge'),
        actions: [
          IconButton(
            icon: const Icon(Icons.settings),
            tooltip: 'Server settings',
            onPressed: () => showSettingsDialog(context, widget.settings),
          ),
        ],
      ),
      floatingActionButton: _store == null
          ? null
          : FloatingActionButton.extended(
              onPressed: _openProjects,
              icon: const Icon(Icons.folder_outlined),
              label: const Text('Projects'),
            ),
      body: _store == null
          ? const Center(child: CircularProgressIndicator())
          : _bundles.isEmpty
              ? _emptyHint()
              : ListView(children: _bundles.map(_tile).toList()),
    );
  }

  Widget _emptyHint() => const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Text(
            'No apps yet.\nTap "Projects" to describe and build one.',
            textAlign: TextAlign.center,
          ),
        ),
      );

  Widget _tile(AppBundle bundle) {
    final manifest = bundle.manifest;
    return ListTile(
      leading: Text(_leadingIcon(manifest.icon), style: const TextStyle(fontSize: 28)),
      title: Text(manifest.name),
      subtitle: Text('v${manifest.version} · ${manifest.requiredOutlets.join(", ")}'),
      trailing: manifest.isWebApp ? const Icon(Icons.play_arrow) : null,
      enabled: manifest.isWebApp,
      onTap: manifest.isWebApp ? () => _launch(bundle) : null,
    );
  }

  /// Manifest icons are a single emoji or a data: URI; show the emoji, fall back for images.
  String _leadingIcon(String icon) => icon.startsWith('data:') ? '📦' : icon;
}

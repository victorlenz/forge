import 'dart:async';

import 'package:flutter/material.dart';

import '../chat/chat_screen.dart';
import '../create/project_store.dart';
import '../gallery/gallery_store.dart';
import '../model/project.dart';
import '../net/forge_client.dart';
import '../outlets/notification_scheduler.dart';
import '../runtime/webview_host.dart';
import 'cooking_status.dart';

/// The chat manager: every conversation is a persistent [Project]. Open one to continue or modify
/// its app, start a new one, and watch cooking projects install themselves when the server
/// finishes. Ready projects can be run; the installed bundle also appears in the gallery.
class ProjectsScreen extends StatefulWidget {
  const ProjectsScreen({super.key, required this.client, required this.scheduler});

  final ForgeClient client;
  final NotificationScheduler scheduler;

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> {
  static const Duration _pollInterval = Duration(seconds: 2);

  ProjectStore? _store;
  GalleryStore? _gallery;
  List<Project> _projects = const [];
  Timer? _poll;
  bool _polling = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final store = _store ?? await ProjectStore.open();
    final gallery = _gallery ?? await GalleryStore.open();
    final projects = await store.list();
    if (!mounted) return;
    setState(() {
      _store = store;
      _gallery = gallery;
      _projects = projects;
    });
    _syncPolling();
  }

  Future<void> _newProject() async {
    final store = _store;
    if (store == null) return;
    // Not saved until the first message, so an abandoned empty draft leaves nothing behind.
    await _openChat(Project.draft(id: store.newId(), now: DateTime.now()));
  }

  Future<void> _openChat(Project project) async {
    final store = _store;
    if (store == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatScreen(client: widget.client, store: store, project: project),
      ),
    );
    if (mounted) await _load(); // The store is the source of truth; reload and resume polling.
  }

  Future<void> _run(Project project) async {
    final gallery = _gallery;
    if (gallery == null || project.appId == null) return;
    final bundle = await gallery.find(project.appId!);
    if (bundle == null) {
      _snack('This app is not installed yet.');
      return;
    }
    if (!mounted) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => RuntimeScreen(
          bundle: bundle,
          storageDir: gallery.storageDir,
          client: widget.client,
          scheduler: widget.scheduler,
        ),
      ),
    );
  }

  Future<void> _delete(Project project) async {
    await _store?.remove(project.id);
    if (!mounted) return;
    setState(() => _projects = _projects.where((p) => p.id != project.id).toList());
    _syncPolling();
  }

  // --- Progress polling ---

  void _syncPolling() {
    final hasCooking = _projects.any((p) => p.status == ProjectStatus.cooking && p.jobId != null);
    if (hasCooking && _poll == null) {
      _poll = Timer.periodic(_pollInterval, (_) => _pollOnce());
    } else if (!hasCooking && _poll != null) {
      _poll!.cancel();
      _poll = null;
    }
  }

  Future<void> _pollOnce() async {
    final gallery = _gallery;
    if (_polling || gallery == null) return;
    _polling = true;
    try {
      for (final project in _projects.where((p) => p.status == ProjectStatus.cooking && p.jobId != null).toList()) {
        await _advance(project, gallery);
      }
    } finally {
      _polling = false;
    }
    _syncPolling();
  }

  Future<void> _advance(Project project, GalleryStore gallery) async {
    final JobStatus status;
    try {
      status = await widget.client.job(project.jobId!);
    } on ForgeClientException {
      return; // Server unreachable for now; keep cooking and retry next tick.
    }

    if (status.succeeded && status.bundle != null) {
      await gallery.install(project.appId!, status.bundle!.files);
      await _update(project.copyWith(status: ProjectStatus.ready, stage: 'finishing', updatedAt: DateTime.now()));
      _snack('${project.title} is ready');
    } else if (status.failed) {
      await _update(project.copyWith(
        status: ProjectStatus.failed,
        error: status.errors.isNotEmpty ? status.errors.first.message : 'Build failed',
        updatedAt: DateTime.now(),
      ));
    } else if (status.stage != project.stage) {
      // Stage-only change: don't bump updatedAt, so the list doesn't reshuffle every tick.
      await _update(project.copyWith(stage: status.stage));
    }
  }

  Future<void> _update(Project updated) async {
    await _store?.save(updated);
    if (!mounted) return;
    setState(() {
      _projects = [for (final p in _projects) if (p.id == updated.id) updated else p];
    });
  }

  // --- UI ---

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Projects')),
      floatingActionButton: _store == null
          ? null
          : FloatingActionButton.extended(
              onPressed: _newProject,
              icon: const Icon(Icons.add),
              label: const Text('New project'),
            ),
      body: _store == null
          ? const Center(child: CircularProgressIndicator())
          : _projects.isEmpty
              ? _emptyHint()
              : ListView(children: _projects.map(_tile).toList()),
    );
  }

  Widget _emptyHint() => const Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Text(
            'No projects yet.\nTap "New project" to describe a mini-app.',
            textAlign: TextAlign.center,
          ),
        ),
      );

  Widget _tile(Project project) {
    return ListTile(
      leading: _leading(project),
      title: Text(project.title, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: _subtitle(project),
      isThreeLine: project.status == ProjectStatus.cooking,
      trailing: _trailing(project),
      onTap: () => _openChat(project),
    );
  }

  Widget _leading(Project project) {
    final scheme = Theme.of(context).colorScheme;
    return switch (project.status) {
      ProjectStatus.draft => const Icon(Icons.chat_bubble_outline, size: 28),
      ProjectStatus.cooking => const Text('🍳', style: TextStyle(fontSize: 28)),
      ProjectStatus.ready => Icon(Icons.check_circle, color: scheme.primary, size: 28),
      ProjectStatus.failed => Icon(Icons.error_outline, color: scheme.error, size: 28),
    };
  }

  Widget _subtitle(Project project) => switch (project.status) {
        ProjectStatus.draft => const Text('Draft — tap to continue'),
        ProjectStatus.cooking => CookingStatus(stage: project.stage),
        ProjectStatus.ready => const Text('Ready — tap to modify'),
        ProjectStatus.failed => Text(project.error ?? 'Build failed — tap to retry'),
      };

  Widget _trailing(Project project) {
    final menu = PopupMenuButton<String>(
      onSelected: (value) {
        if (value == 'delete') _delete(project);
      },
      itemBuilder: (_) => const [PopupMenuItem(value: 'delete', child: Text('Delete'))],
    );
    if (project.status != ProjectStatus.ready) return menu;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconButton(icon: const Icon(Icons.play_arrow), tooltip: 'Run', onPressed: () => _run(project)),
        menu,
      ],
    );
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }
}

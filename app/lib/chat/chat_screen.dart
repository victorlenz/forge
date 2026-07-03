import 'package:flutter/material.dart';

import '../create/generation_service.dart';
import '../create/project_store.dart';
import '../model/project.dart';
import '../net/forge_client.dart';

/// The conversation for one [Project]. The user describes or refines a mini-app, the assistant
/// clarifies, and "Create app" / "Update app" compiles the transcript into a spec, checks
/// capabilities, and enqueues a background build. The transcript autosaves to the [ProjectStore]
/// on every turn, so navigating away never loses it; the store is the source of truth on return.
class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.client, required this.store, required this.project});

  final ForgeClient client;
  final ProjectStore store;
  final Project project;

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  late final GenerationService _generation = GenerationService(client: widget.client);
  final _input = TextEditingController();
  final _scroll = ScrollController();

  late Project _project = widget.project;
  late final List<ChatMessage> _messages = List.of(widget.project.messages);
  bool _busy = false;

  bool get _canBuild => !_busy && _messages.any((m) => m.role == 'assistant');
  bool get _isModifying => _project.appId != null;

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _busy) return;
    _input.clear();
    setState(() {
      _messages.add(ChatMessage.user(text));
      _busy = true;
    });
    await _persist();
    _scrollToEnd();
    try {
      final reply = await widget.client.chat(_messages);
      setState(() => _messages.add(ChatMessage.assistant(reply)));
      await _persist();
      _scrollToEnd();
    } on ForgeClientException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _build() async {
    // Text still sitting in the composer is part of what the user means to build — send it too,
    // otherwise the spec is compiled from a transcript missing their latest (often only) description.
    final draft = _input.text.trim();
    setState(() {
      if (draft.isNotEmpty) {
        _input.clear();
        _messages.add(ChatMessage.user(draft));
      }
      _busy = true;
    });
    if (draft.isNotEmpty) await _persist();
    final outcome = await _generation.createFromConversation(_messages, pinAppId: _project.appId);
    if (!mounted) return;
    setState(() => _busy = false);

    switch (outcome) {
      case Enqueued(:final jobId, :final appId, :final appName):
        await _saveCooking(jobId: jobId, appId: appId, appName: appName);
        if (mounted) Navigator.pop<Project>(context, _project);
      case CapabilityMissing(:final check):
        await _info('Cannot build this app', check.message);
      case SpecInvalid(:final errors):
        await _info('Could not turn this into a spec', _bullets(errors));
      case NetworkFailure(:final message):
        _snack(message);
    }
  }

  /// Persist the transcript (and a title derived from the first message) after each turn.
  Future<void> _persist() async {
    _project = _project.copyWith(
      messages: List.of(_messages),
      title: _titleFor(_project),
      updatedAt: DateTime.now(),
    );
    await widget.store.save(_project);
  }

  Future<void> _saveCooking({required String jobId, required String appId, required String appName}) async {
    _project = _project.copyWith(
      title: appName,
      status: ProjectStatus.cooking,
      jobId: jobId,
      appId: appId,
      stage: 'queued',
      updatedAt: DateTime.now(),
    );
    await widget.store.save(_project);
  }

  /// Keep the given title unless it's still the placeholder — then use the first user message.
  String _titleFor(Project project) {
    if (project.title != 'New project') return project.title;
    final firstUser = _messages.firstWhere((m) => m.role == 'user', orElse: () => const ChatMessage('user', ''));
    if (firstUser.content.isEmpty) return project.title;
    return firstUser.content.length <= 40 ? firstUser.content : '${firstUser.content.substring(0, 40)}…';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_project.title),
        bottom: _busy
            ? const PreferredSize(preferredSize: Size.fromHeight(2), child: LinearProgressIndicator())
            : null,
      ),
      body: Column(
        children: [
          Expanded(child: _messages.isEmpty ? _emptyHint() : _messageList()),
          const Divider(height: 1),
          _composer(),
        ],
      ),
    );
  }

  Widget _emptyHint() => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Text(
            _isModifying
                ? 'Describe the change you want. The assistant will confirm, then you can update the app.'
                : 'Describe the mini-app you want.\nThe assistant will ask a few questions, then you can create it.',
            textAlign: TextAlign.center,
          ),
        ),
      );

  Widget _messageList() => ListView.builder(
        controller: _scroll,
        padding: const EdgeInsets.all(12),
        itemCount: _messages.length,
        itemBuilder: (context, index) => _bubble(_messages[index]),
      );

  Widget _bubble(ChatMessage message) {
    final isUser = message.role == 'user';
    final scheme = Theme.of(context).colorScheme;
    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        constraints: const BoxConstraints(maxWidth: 320),
        decoration: BoxDecoration(
          color: isUser ? scheme.primaryContainer : scheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Text(message.content),
      ),
    );
  }

  Widget _composer() {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(8),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _input,
                    enabled: !_busy,
                    minLines: 1,
                    maxLines: 4,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _send(),
                    decoration: const InputDecoration(
                      hintText: 'Describe or refine your app…',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
                IconButton(onPressed: _busy ? null : _send, icon: const Icon(Icons.send)),
              ],
            ),
            if (_canBuild)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _build,
                    icon: Icon(_isModifying ? Icons.autorenew : Icons.auto_awesome),
                    label: Text(_isModifying ? 'Update app' : 'Create app'),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  String _bullets(List<ServerIssue> errors) => errors.map((e) => '• ${e.message}').join('\n');

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(_scroll.position.maxScrollExtent,
            duration: const Duration(milliseconds: 200), curve: Curves.easeOut);
      }
    });
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _info(String title, String body) async {
    await showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(child: Text(body)),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('OK'))],
      ),
    );
  }
}

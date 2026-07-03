import 'package:flutter/foundation.dart';

import '../net/forge_client.dart';

/// Where a project sits in its lifecycle.
enum ProjectStatus {
  /// A conversation with no generated app yet.
  draft,

  /// A generation job is running on the server.
  cooking,

  /// The app has been generated and installed; runnable.
  ready,

  /// The last generation failed.
  failed,
}

/// A persistent unit of work: one conversation plus the app it builds. Saved on-device so the
/// transcript is never lost on navigation, and so a project can be reopened to modify its app.
/// While [cooking] it carries the server [jobId] and latest [stage]; once [ready] it has an
/// [appId] naming the installed bundle.
@immutable
class Project {
  const Project({
    required this.id,
    required this.title,
    required this.messages,
    required this.status,
    required this.createdAt,
    required this.updatedAt,
    this.appId,
    this.jobId,
    this.stage = 'queued',
    this.error,
  });

  final String id;
  final String title;
  final List<ChatMessage> messages;
  final ProjectStatus status;
  final DateTime createdAt;
  final DateTime updatedAt;

  /// Installed bundle folder (spec id), once generated. Reused on modify so it overwrites in place.
  final String? appId;

  /// Current/last generation job.
  final String? jobId;

  /// Latest server stage while [cooking]: queued|generating|checking|repairing|finishing.
  final String stage;

  /// Why the last generation failed, when [status] is [ProjectStatus.failed].
  final String? error;

  bool get isRunnable => appId != null && status == ProjectStatus.ready;

  /// A fresh, empty draft.
  factory Project.draft({required String id, required DateTime now}) => Project(
        id: id,
        title: 'New project',
        messages: const [],
        status: ProjectStatus.draft,
        createdAt: now,
        updatedAt: now,
      );

  Project copyWith({
    String? title,
    List<ChatMessage>? messages,
    ProjectStatus? status,
    DateTime? updatedAt,
    String? appId,
    String? jobId,
    String? stage,
    String? error,
  }) =>
      Project(
        id: id,
        title: title ?? this.title,
        messages: messages ?? this.messages,
        status: status ?? this.status,
        createdAt: createdAt,
        updatedAt: updatedAt ?? this.updatedAt,
        appId: appId ?? this.appId,
        jobId: jobId ?? this.jobId,
        stage: stage ?? this.stage,
        error: error ?? this.error,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'messages': messages.map((m) => m.toJson()).toList(),
        'status': status.name,
        'appId': appId,
        'jobId': jobId,
        'stage': stage,
        'error': error,
        'createdAt': createdAt.toIso8601String(),
        'updatedAt': updatedAt.toIso8601String(),
      };

  factory Project.fromJson(Map<String, dynamic> json) => Project(
        id: json['id'] as String,
        title: json['title'] as String? ?? 'Project',
        messages: (json['messages'] as List? ?? const [])
            .whereType<Map>()
            .map((m) => ChatMessage(m['role'] as String, m['content'] as String))
            .toList(),
        status: ProjectStatus.values.byName(json['status'] as String? ?? 'draft'),
        appId: json['appId'] as String?,
        jobId: json['jobId'] as String?,
        stage: json['stage'] as String? ?? 'queued',
        error: json['error'] as String?,
        createdAt: DateTime.parse(json['createdAt'] as String),
        updatedAt: DateTime.parse(json['updatedAt'] as String),
      );
}

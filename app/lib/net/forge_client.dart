import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'device_settings.dart';

const String _secretHeader = 'x-forge-device-secret';

/// Talks to the owner's server. Every request carries the device secret; the client always reads
/// the current [DeviceSettings] from the controller, so edits take effect without rebuilding it.
///
/// Endpoint failures come back as typed results (SpecResult/GenerateResult) where the server
/// models them as data (invalid spec, failed validation); transport and auth failures throw
/// [ForgeClientException].
class ForgeClient {
  ForgeClient(this._settings, {http.Client? httpClient}) : _http = httpClient ?? http.Client();

  final ValueListenable<DeviceSettings> _settings;
  final http.Client _http;

  static const Duration _defaultTimeout = Duration(seconds: 120);

  /// One spec-phase turn: send the transcript, get the assistant's reply.
  Future<String> chat(List<ChatMessage> messages) async {
    final res = await _post('/chat', {'messages': _encode(messages)});
    final body = _decode(res);
    if (res.statusCode == 200 && body['reply'] is String) return body['reply'] as String;
    throw _transportError(res, body);
  }

  /// Compile the approved conversation into a schema-valid spec (or the reasons it could not be).
  Future<SpecResult> synthesizeSpec(List<ChatMessage> messages) async {
    final res = await _post('/spec', {'messages': _encode(messages)});
    final body = _decode(res);
    if (res.statusCode == 200 && body['ok'] == true) {
      return SpecResult.ok(Map<String, dynamic>.from(body['spec'] as Map));
    }
    if (res.statusCode == 400 || res.statusCode == 422) return SpecResult.invalid(_issues(body));
    throw _transportError(res, body);
  }

  /// Enqueue generation for a spec and return the server job id to poll. The server runs the
  /// build in the background, so this returns immediately rather than blocking on codegen.
  Future<String> startGenerate(Map<String, dynamic> spec) async {
    final res = await _post('/generate', {'spec': spec});
    final body = _decode(res);
    if (res.statusCode == 202 && body['jobId'] is String) return body['jobId'] as String;
    if (res.statusCode == 400 || res.statusCode == 422) {
      throw ForgeClientException(_issues(body).map((e) => e.message).join('; '));
    }
    throw _transportError(res, body);
  }

  /// Current state of a generation job. A 404 (unknown or expired job) is reported as an
  /// interrupted build so the gallery can offer to dismiss it.
  Future<JobStatus> job(String id) async {
    final res = await _get('/jobs/$id');
    final body = _decode(res);
    if (res.statusCode == 200) return JobStatus.fromJson(body);
    if (res.statusCode == 404) return JobStatus.interrupted(id);
    throw _transportError(res, body);
  }

  /// Forward a forge.http named-binding call. Mirrors the bridge HttpResponse: {ok,status,body,errors}.
  Future<Map<String, dynamic>> proxy(String binding, Map<String, dynamic> request) async {
    final res = await _post('/proxy', {'binding': binding, 'request': request});
    final body = _decode(res);
    if (res.statusCode == 200) return body;
    return {'ok': false, 'status': 0, 'body': null, 'errors': _issues(body).map((e) => e.toJson()).toList()};
  }

  void dispose() => _http.close();

  Future<http.Response> _post(String path, Map<String, dynamic> body, {Duration? timeout}) async {
    final settings = _settings.value;
    try {
      return await _http
          .post(
            Uri.parse('${settings.baseUrl}$path'),
            headers: {'content-type': 'application/json', _secretHeader: settings.deviceSecret},
            body: jsonEncode(body),
          )
          .timeout(timeout ?? _defaultTimeout);
    } on Exception catch (e) {
      throw ForgeClientException('Cannot reach the server at ${settings.baseUrl}. $e');
    }
  }

  Future<http.Response> _get(String path) async {
    final settings = _settings.value;
    try {
      return await _http
          .get(Uri.parse('${settings.baseUrl}$path'), headers: {_secretHeader: settings.deviceSecret})
          .timeout(_defaultTimeout);
    } on Exception catch (e) {
      throw ForgeClientException('Cannot reach the server at ${settings.baseUrl}. $e');
    }
  }

  List<Map<String, dynamic>> _encode(List<ChatMessage> messages) => messages.map((m) => m.toJson()).toList();

  Map<String, dynamic> _decode(http.Response res) {
    try {
      final value = jsonDecode(res.body);
      return value is Map<String, dynamic> ? value : <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  List<ServerIssue> _issues(Map<String, dynamic> body) {
    final errors = body['errors'];
    if (errors is List) {
      return errors.whereType<Map>().map((e) => ServerIssue.fromJson(Map<String, dynamic>.from(e))).toList();
    }
    final error = body['error'];
    if (error is String) return [ServerIssue('error', error)];
    return const [ServerIssue('unknown', 'request failed')];
  }

  ForgeClientException _transportError(http.Response res, Map<String, dynamic> body) {
    final detail = body['error'] ?? body['detail'] ?? res.reasonPhrase ?? 'HTTP ${res.statusCode}';
    return ForgeClientException('Server error (${res.statusCode}): $detail');
  }
}

/// One conversation turn, matching the server's ChatMessage.
@immutable
class ChatMessage {
  const ChatMessage(this.role, this.content);
  const ChatMessage.user(this.content) : role = 'user';
  const ChatMessage.assistant(this.content) : role = 'assistant';

  final String role; // "user" | "assistant"
  final String content;

  Map<String, dynamic> toJson() => {'role': role, 'content': content};
}

/// A server-reported problem (schema violation, validator failure). Mirrors the server's Issue.
@immutable
class ServerIssue {
  const ServerIssue(this.code, this.message, [this.path]);

  final String code;
  final String message;
  final String? path;

  factory ServerIssue.fromJson(Map<String, dynamic> json) =>
      ServerIssue(json['code'] as String? ?? 'error', json['message'] as String? ?? '', json['path'] as String?);

  Map<String, dynamic> toJson() => {'code': code, 'message': message, if (path != null) 'path': path};

  @override
  String toString() => path != null ? '$message ($path)' : message;
}

/// The sealed bundle from /generate: the parsed manifest plus the files to install.
@immutable
class GeneratedBundle {
  const GeneratedBundle({required this.manifest, required this.files});

  final Map<String, dynamic> manifest;
  final Map<String, String> files;

  factory GeneratedBundle.fromJson(Map<String, dynamic> json) => GeneratedBundle(
        manifest: Map<String, dynamic>.from(json['manifest'] as Map),
        files: (json['files'] as Map).map((key, value) => MapEntry(key as String, value as String)),
      );
}

/// Outcome of /spec: a synthesized spec, or the reasons it was invalid.
@immutable
class SpecResult {
  const SpecResult._(this.ok, this.spec, this.errors);
  factory SpecResult.ok(Map<String, dynamic> spec) => SpecResult._(true, spec, const []);
  factory SpecResult.invalid(List<ServerIssue> errors) => SpecResult._(false, null, errors);

  final bool ok;
  final Map<String, dynamic>? spec;
  final List<ServerIssue> errors;
}

/// A snapshot of a background generation job from GET /jobs/:id. Mirrors the server's serializeJob.
@immutable
class JobStatus {
  const JobStatus({
    required this.status,
    required this.stage,
    required this.attempt,
    this.bundle,
    this.errors = const [],
  });

  /// "running" | "succeeded" | "failed".
  final String status;

  /// "queued" | "generating" | "checking" | "repairing" | "finishing".
  final String stage;

  /// 1-based codegen attempt in progress (0 while queued).
  final int attempt;

  /// The installable artifact, present once [succeeded].
  final GeneratedBundle? bundle;

  /// Why the build failed, present once [failed].
  final List<ServerIssue> errors;

  bool get succeeded => status == 'succeeded';
  bool get failed => status == 'failed';
  bool get running => status == 'running';

  /// The view of a job the server no longer knows about (unknown id or expired after a restart).
  factory JobStatus.interrupted(String id) => const JobStatus(
        status: 'failed',
        stage: 'finishing',
        attempt: 0,
        errors: [ServerIssue('interrupted', 'The build was interrupted. Please try again.')],
      );

  factory JobStatus.fromJson(Map<String, dynamic> json) => JobStatus(
        status: json['status'] as String? ?? 'running',
        stage: json['stage'] as String? ?? 'queued',
        attempt: (json['attempt'] as num?)?.toInt() ?? 0,
        bundle: json['bundle'] is Map
            ? GeneratedBundle.fromJson(Map<String, dynamic>.from(json['bundle'] as Map))
            : null,
        errors: (json['errors'] as List?)
                ?.whereType<Map>()
                .map((e) => ServerIssue.fromJson(Map<String, dynamic>.from(e)))
                .toList() ??
            const [],
      );
}

/// A transport or auth failure reaching the server (as opposed to a modeled endpoint result).
class ForgeClientException implements Exception {
  ForgeClientException(this.message);
  final String message;
  @override
  String toString() => message;
}

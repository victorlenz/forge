import '../capabilities/device_capabilities.dart';
import '../net/forge_client.dart';

/// Drives the create/modify flow up to submission: compile the conversation into a spec, check
/// the required outlets against this build, then enqueue a background generation job. Each stage
/// short-circuits into a distinct [GenerationOutcome] so the UI can respond precisely. The
/// artifact is installed later, once the job reports success.
class GenerationService {
  GenerationService({
    required this.client,
    this.capabilities = DeviceCapabilities.current,
  });

  final ForgeClient client;
  final DeviceCapabilities capabilities;

  /// [pinAppId] forces the generated app's id, so modifying an existing project overwrites its
  /// installed bundle in place instead of creating a new one.
  Future<GenerationOutcome> createFromConversation(
    List<ChatMessage> messages, {
    String? pinAppId,
  }) async {
    try {
      final specResult = await client.synthesizeSpec(messages);
      if (!specResult.ok) return SpecInvalid(specResult.errors);
      final spec = specResult.spec!;
      if (pinAppId != null) spec['id'] = pinAppId;

      final check = capabilities.check(_requiredOutlets(spec));
      if (!check.ok) return CapabilityMissing(check);

      final jobId = await client.startGenerate(spec);
      return Enqueued(jobId: jobId, appId: spec['id'] as String, appName: spec['name'] as String);
    } on ForgeClientException catch (e) {
      return NetworkFailure(e.message);
    }
  }

  List<String> _requiredOutlets(Map<String, dynamic> spec) =>
      (spec['requiredOutlets'] as List?)?.whereType<String>().toList() ?? const [];
}

/// The result of a create attempt. Sealed so the UI must handle every stage's outcome.
sealed class GenerationOutcome {
  const GenerationOutcome();
}

/// The build was accepted and is running on the server; poll [jobId] for progress.
class Enqueued extends GenerationOutcome {
  const Enqueued({required this.jobId, required this.appId, required this.appName});
  final String jobId;
  final String appId;
  final String appName;
}

class CapabilityMissing extends GenerationOutcome {
  const CapabilityMissing(this.check);
  final CapabilityCheck check;
}

class SpecInvalid extends GenerationOutcome {
  const SpecInvalid(this.errors);
  final List<ServerIssue> errors;
}

class NetworkFailure extends GenerationOutcome {
  const NetworkFailure(this.message);
  final String message;
}

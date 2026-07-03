import '../bridge/forge_error.dart';
import '../bridge/outlet.dart';
import '../bridge/verdict.dart';
import '../net/forge_client.dart';

/// Backs `forge.http.call(binding, request)` by forwarding to the owner's server `/proxy`, which
/// resolves the named binding to a real host and injects the API key server-side. The device
/// never holds a host or key. A binding the artifact did not declare (not in the manifest's
/// requiredEndpoints) is refused as capability_missing, per the contract.
///
/// Returns the bridge HttpResponse shape ({ok,status,body,errors}) — not a Verdict — so HTTP-level
/// failures come back as data (ok:false, status), not thrown.
class HttpOutlet implements Outlet {
  HttpOutlet({required this.client, required this.allowedBindings});

  final ForgeClient client;
  final Set<String> allowedBindings;

  @override
  String get name => 'http';

  @override
  Future<Object?> call(String method, List<dynamic> args, {required bool dryRun}) async {
    if (method != 'call') throw ForgeError.internal('unknown http method: $method');

    final binding = args.isNotEmpty ? args[0] : null;
    if (binding is! String || binding.isEmpty) {
      return _response(false, 0, null, const [ForgeIssue('bad_binding', 'binding must be a non-empty string', 'binding')]);
    }
    if (!allowedBindings.contains(binding)) {
      // Undeclared endpoint: the artifact asked for a binding it never listed.
      throw ForgeError.capabilityMissing(binding);
    }

    // dryRun must not hit the network; report that the (declared) call would be allowed.
    if (dryRun) return _response(true, 0, null, const []);

    final request = args.length > 1 && args[1] is Map
        ? Map<String, dynamic>.from(args[1] as Map)
        : const <String, dynamic>{};
    try {
      return await client.proxy(binding, request);
    } on ForgeClientException catch (e) {
      return _response(false, 0, null, [ForgeIssue('network_error', e.message)]);
    }
  }

  Map<String, dynamic> _response(bool ok, int status, Object? body, List<ForgeIssue> errors) => {
        'ok': ok,
        'status': status,
        'body': body,
        'errors': errors.map((e) => e.toJson()).toList(),
      };
}

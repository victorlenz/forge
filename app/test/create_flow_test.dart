import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;

import 'package:forge_app/capabilities/device_capabilities.dart';
import 'package:forge_app/create/generation_service.dart';
import 'package:forge_app/net/device_settings.dart';
import 'package:forge_app/net/forge_client.dart';
import 'package:forge_app/outlets/http_outlet.dart';
import 'package:forge_app/bridge/forge_error.dart';

/// A settings source with no persistence, for wiring a ForgeClient in tests.
class _FixedSettings extends ValueNotifier<DeviceSettings> {
  _FixedSettings() : super(DeviceSettings.defaults);
}

/// A client whose response body and status are chosen per request path, so a single mock can
/// serve a fast /spec (200) and the async /generate (202) in the same flow.
ForgeClient clientReturning(
  Map<String, dynamic> Function(String path) responder, {
  int Function(String path)? status,
  void Function(Map<String, dynamic> body)? onGenerate,
}) {
  final mock = MockClient((request) async {
    final path = request.url.path;
    if (onGenerate != null && path.endsWith('/generate')) {
      onGenerate(jsonDecode(request.body) as Map<String, dynamic>);
    }
    return http.Response(
      jsonEncode(responder(path)),
      status?.call(path) ?? 200,
      headers: {'content-type': 'application/json'},
    );
  });
  return ForgeClient(_FixedSettings(), httpClient: mock);
}

void main() {
  group('DeviceCapabilities', () {
    const caps = DeviceCapabilities.current;

    test('accepts a spec whose outlets are all supported', () {
      expect(caps.check(['storage']).ok, isTrue);
      expect(caps.check(['storage', 'notifications']).ok, isTrue);
    });

    test('reports a missing outlet with a request-from-admin message', () {
      final check = caps.check(['callBlocker']);
      expect(check.ok, isFalse);
      expect(check.missingOutlets, ['callBlocker']);
      expect(check.message, contains('Request it from the admin'));
    });

    test('rejects a bridge version newer than this build', () {
      final check = caps.check(['storage'], targetBridgeVersion: 999);
      expect(check.ok, isFalse);
      expect(check.bridgeTooNew, isTrue);
    });
  });

  group('GenerationService', () {
    const validSpec = {
      'specVersion': 1,
      'id': 'water-tracker',
      'name': 'Water Tracker',
      'type': 'A',
      'summary': 'Count glasses of water.',
      'requiredOutlets': ['storage'],
    };

    test('enqueues a job on the happy path', () async {
      final client = clientReturning(
        (path) {
          if (path.endsWith('/spec')) return {'ok': true, 'spec': validSpec, 'attempts': 1};
          if (path.endsWith('/generate')) return {'jobId': 'job-123'};
          return {};
        },
        status: (path) => path.endsWith('/generate') ? 202 : 200,
      );
      final outcome = await GenerationService(client: client)
          .createFromConversation([const ChatMessage.user('a water tracker')]);
      expect(outcome, isA<Enqueued>());
      final enqueued = outcome as Enqueued;
      expect(enqueued.jobId, 'job-123');
      expect(enqueued.appId, 'water-tracker');
      expect(enqueued.appName, 'Water Tracker');
    });

    test('pins the app id when modifying, so the build overwrites in place', () async {
      String? sentSpecId;
      final client = clientReturning(
        (path) {
          if (path.endsWith('/spec')) return {'ok': true, 'spec': validSpec, 'attempts': 1};
          if (path.endsWith('/generate')) return {'jobId': 'job-9'};
          return {};
        },
        status: (path) => path.endsWith('/generate') ? 202 : 200,
        onGenerate: (body) => sentSpecId = (body['spec'] as Map)['id'] as String?,
      );
      final outcome = await GenerationService(client: client)
          .createFromConversation([const ChatMessage.user('add a reset button')], pinAppId: 'existing-app');
      expect(outcome, isA<Enqueued>());
      expect((outcome as Enqueued).appId, 'existing-app');
      expect(sentSpecId, 'existing-app', reason: 'the pinned id is sent to /generate');
    });

    test('stops at capability check when the spec needs an unsupported outlet', () async {
      var generateCalled = false;
      final client = clientReturning((path) {
        if (path.endsWith('/spec')) {
          return {
            'ok': true,
            'attempts': 1,
            'spec': {...validSpec, 'type': 'B', 'requiredOutlets': ['callBlocker'], 'typeBConfig': {}},
          };
        }
        if (path.endsWith('/generate')) generateCalled = true;
        return {'jobId': 'should-not-happen'};
      });
      final outcome = await GenerationService(client: client)
          .createFromConversation([const ChatMessage.user('block spam')]);
      expect(outcome, isA<CapabilityMissing>());
      expect(generateCalled, isFalse, reason: 'must not enqueue when a capability is missing');
    });

    test('surfaces a spec-synthesis failure', () async {
      final client = clientReturning(
        (path) => {'ok': false, 'errors': [{'code': 'spec_not_json', 'message': 'bad'}], 'attempts': 3},
        status: (_) => 422,
      );
      final outcome = await GenerationService(client: client)
          .createFromConversation([const ChatMessage.user('x')]);
      expect(outcome, isA<SpecInvalid>());
    });

    test('surfaces a transport failure as NetworkFailure', () async {
      final client = ForgeClient(_FixedSettings(), httpClient: MockClient((_) => throw http.ClientException('down')));
      final outcome = await GenerationService(client: client)
          .createFromConversation([const ChatMessage.user('x')]);
      expect(outcome, isA<NetworkFailure>());
    });
  });

  group('HttpOutlet', () {
    test('forwards a declared binding to /proxy', () async {
      var proxied = false;
      final client = ForgeClient(_FixedSettings(), httpClient: MockClient((request) async {
        proxied = request.url.path.endsWith('/proxy');
        return http.Response(jsonEncode({'ok': true, 'status': 200, 'body': {'t': 1}, 'errors': []}), 200);
      }));
      final outlet = HttpOutlet(client: client, allowedBindings: {'weather'});
      final result = await outlet.call('call', ['weather', {}], dryRun: false) as Map<String, dynamic>;
      expect(proxied, isTrue);
      expect(result['ok'], isTrue);
      expect(result['status'], 200);
    });

    test('refuses an undeclared binding as capability_missing', () async {
      final outlet = HttpOutlet(client: clientReturning((_) => {}), allowedBindings: {'weather'});
      expect(
        () => outlet.call('call', ['secret-api', {}], dryRun: false),
        throwsA(isA<ForgeError>().having((e) => e.code, 'code', 'capability_missing')),
      );
    });

    test('dryRun does not hit the network', () async {
      var called = false;
      final client = ForgeClient(_FixedSettings(), httpClient: MockClient((_) async {
        called = true;
        return http.Response('{}', 200);
      }));
      final outlet = HttpOutlet(client: client, allowedBindings: {'weather'});
      final result = await outlet.call('call', ['weather', {}], dryRun: true) as Map<String, dynamic>;
      expect(called, isFalse);
      expect(result['ok'], isTrue);
    });
  });
}

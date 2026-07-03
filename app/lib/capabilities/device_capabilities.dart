import 'package:flutter/foundation.dart';

import '../contract/bridge_version.dart';

/// What this build can actually do: which outlets are compiled in, and the bridge version it
/// implements. A spec (or an already-installed manifest) is checked against this before it runs,
/// so a missing capability becomes an honest "request from admin" message (PRD §4 step 4) rather
/// than a broken artifact discovered at call time.
@immutable
class DeviceCapabilities {
  const DeviceCapabilities({required this.supportedOutlets, required this.bridgeApiVersion});

  final Set<String> supportedOutlets;
  final int bridgeApiVersion;

  /// The outlets this build registers in the runtime. `app` and `http` are always present and are
  /// not declarable in a spec, so only the user-facing outlets are listed. `callBlocker` joins
  /// this set once its native outlet ships.
  static const DeviceCapabilities current = DeviceCapabilities(
    supportedOutlets: {'storage', 'notifications'},
    bridgeApiVersion: kBridgeApiVersion,
  );

  /// Check required outlets (and, at launch, a target bridge version) against this build.
  CapabilityCheck check(List<String> requiredOutlets, {int? targetBridgeVersion}) {
    final missing = requiredOutlets.where((outlet) => !supportedOutlets.contains(outlet)).toList();
    return CapabilityCheck(
      missingOutlets: missing,
      requiredBridgeVersion: targetBridgeVersion ?? bridgeApiVersion,
      hostBridgeVersion: bridgeApiVersion,
    );
  }
}

/// The result of a capability check: what (if anything) this build cannot satisfy.
@immutable
class CapabilityCheck {
  const CapabilityCheck({
    required this.missingOutlets,
    required this.requiredBridgeVersion,
    required this.hostBridgeVersion,
  });

  final List<String> missingOutlets;
  final int requiredBridgeVersion;
  final int hostBridgeVersion;

  bool get bridgeTooNew => requiredBridgeVersion > hostBridgeVersion;
  bool get ok => missingOutlets.isEmpty && !bridgeTooNew;

  /// A user-facing explanation of why the app cannot run here.
  String get message {
    if (bridgeTooNew) {
      return 'This mini-app needs a newer Forge (bridge v$requiredBridgeVersion; this build is v$hostBridgeVersion).';
    }
    if (missingOutlets.isNotEmpty) {
      final list = missingOutlets.join(', ');
      return 'Requires a capability this build does not have: $list. Request it from the admin.';
    }
    return 'ok';
  }
}

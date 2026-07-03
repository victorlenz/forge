import 'package:flutter/foundation.dart';

import '../bridge/forge_error.dart';
import '../bridge/outlet.dart';
import '../contract/bridge_version.dart';

/// The always-present `app` outlet: mini-app identity and diagnostic logging.
class AppOutlet implements Outlet {
  AppOutlet({required this.appId, required this.appName});

  final String appId;
  final String appName;

  @override
  String get name => 'app';

  @override
  Future<Object?> call(String method, List<dynamic> args, {required bool dryRun}) async {
    switch (method) {
      case 'info':
        return {'id': appId, 'name': appName, 'apiVersion': kBridgeApiVersion};
      case 'log':
        final level = args.isNotEmpty ? args[0] : 'info';
        final message = args.length > 1 ? args[1] : '';
        debugPrint('[$appId] $level: $message');
        return null;
      default:
        throw ForgeError.internal('unknown app method: $method');
    }
  }
}

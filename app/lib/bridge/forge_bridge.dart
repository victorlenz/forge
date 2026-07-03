import 'dart:convert';

import 'forge_error.dart';
import 'outlet.dart';
import 'verdict.dart';

/// Runs a snippet of JavaScript inside the mini-app's WebView.
typedef JsRunner = Future<void> Function(String js);

/// The trusted layer between generated JS and native outlets. It receives a call message
/// from the WebView, routes it to the right [Outlet], and resolves or rejects the JS-side
/// promise with the result. This is the only path from a mini-app to the device; an unknown
/// outlet is a `capability_missing` error, never a crash.
class ForgeBridge {
  ForgeBridge({required List<Outlet> outlets, required this.runJs})
      : _outlets = {for (final o in outlets) o.name: o};

  final Map<String, Outlet> _outlets;
  final JsRunner runJs;

  /// Handle one raw JSON message posted by the injected `ForgeChannel`.
  Future<void> onMessage(String raw) async {
    Object? id;
    try {
      final msg = jsonDecode(raw) as Map<String, dynamic>;
      id = msg['id'];
      final result = await _dispatch(msg);
      await _resolve(id, result);
    } on ForgeError catch (e) {
      await _reject(id, e);
    } catch (e) {
      await _reject(id, ForgeError.internal(e.toString()));
    }
  }

  Future<Object?> _dispatch(Map<String, dynamic> msg) {
    final outletName = msg['outlet'] as String;
    final method = msg['method'] as String;
    final args = (msg['args'] as List?) ?? const [];
    final dryRun = msg['dryRun'] == true;

    final outlet = _outlets[outletName];
    if (outlet == null) throw ForgeError.capabilityMissing(outletName);
    return outlet.call(method, args, dryRun: dryRun);
  }

  Future<void> _resolve(Object? id, Object? result) {
    final payload = result is Verdict ? result.toJson() : result;
    return runJs('window.__forgeResolve(${_encode(id)}, ${_encode(payload)});');
  }

  Future<void> _reject(Object? id, ForgeError error) {
    return runJs('window.__forgeReject(${_encode(id)}, ${_encode(error.toJson())});');
  }

  /// JSON is a safe subset of JS object-literal syntax, so this is safe to interpolate.
  String _encode(Object? value) => jsonEncode(value);
}

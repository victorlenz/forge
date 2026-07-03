import 'dart:io';

import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../bridge/forge_bridge.dart';
import '../bridge/forge_js.dart';
import '../capabilities/device_capabilities.dart';
import '../model/bundle.dart';
import '../net/forge_client.dart';
import '../outlets/app_outlet.dart';
import '../outlets/http_outlet.dart';
import '../outlets/notification_scheduler.dart';
import '../outlets/notifications_outlet.dart';
import '../outlets/storage_outlet.dart';

/// Locks the mini-app down: no network, no remote resources, inline code only. The bridge
/// (ForgeChannel) is a native message channel, not a network connection, so it is unaffected.
const String _cspMeta =
    '<meta http-equiv="Content-Security-Policy" content="'
    "default-src 'none'; "
    "script-src 'unsafe-inline'; "
    "style-src 'unsafe-inline'; "
    "img-src data:; font-src data:; "
    "connect-src 'none'"
    '">';

/// Hosts one running Type A mini-app in a sandboxed WebView. Injects the CSP and the `forge`
/// bridge before the artifact runs, then wires the artifact's bridge calls to native outlets.
class RuntimeScreen extends StatefulWidget {
  const RuntimeScreen({
    super.key,
    required this.bundle,
    required this.storageDir,
    required this.client,
    required this.scheduler,
  });

  final AppBundle bundle;
  final Directory storageDir;
  final ForgeClient client;
  final NotificationScheduler scheduler;

  @override
  State<RuntimeScreen> createState() => _RuntimeScreenState();
}

class _RuntimeScreenState extends State<RuntimeScreen> {
  WebViewController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final manifest = widget.bundle.manifest;
    // Launch-time capability check: refuse before running rather than failing at call time.
    final check = DeviceCapabilities.current
        .check(manifest.requiredOutlets, targetBridgeVersion: manifest.bridgeApiVersion);
    if (!check.ok) {
      setState(() => _error = check.message);
      return;
    }

    try {
      final html = await widget.bundle.entryFile.readAsString();
      final controller = WebViewController()..setJavaScriptMode(JavaScriptMode.unrestricted);

      final bridge = ForgeBridge(
        outlets: [
          AppOutlet(appId: widget.bundle.id, appName: manifest.name),
          StorageOutlet(appId: widget.bundle.id, baseDir: widget.storageDir),
          NotificationsOutlet(widget.scheduler),
          HttpOutlet(client: widget.client, allowedBindings: manifest.requiredEndpoints.toSet()),
        ],
        runJs: controller.runJavaScript,
      );

      await controller.addJavaScriptChannel(
        'ForgeChannel',
        onMessageReceived: (message) => bridge.onMessage(message.message),
      );
      await controller.loadHtmlString(_injectRuntime(html));

      if (mounted) setState(() => _controller = controller);
    } catch (e) {
      if (mounted) setState(() => _error = 'Failed to load mini-app: $e');
    }
  }

  /// Prepend the CSP and forge bootstrap into `<head>` so they take effect before the
  /// artifact's own scripts run.
  String _injectRuntime(String html) {
    final preamble = '$_cspMeta<script>${buildForgeBootstrapJs()}</script>';
    final headOpen = RegExp(r'<head[^>]*>', caseSensitive: false);
    if (headOpen.hasMatch(html)) {
      return html.replaceFirstMapped(headOpen, (m) => '${m[0]}$preamble');
    }
    final htmlOpen = RegExp(r'<html[^>]*>', caseSensitive: false);
    if (htmlOpen.hasMatch(html)) {
      return html.replaceFirstMapped(htmlOpen, (m) => '${m[0]}<head>$preamble</head>');
    }
    return '<head>$preamble</head>$html';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.bundle.manifest.name)),
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    final error = _error;
    if (error != null) {
      return Padding(padding: const EdgeInsets.all(24), child: Center(child: Text(error)));
    }
    final controller = _controller;
    if (controller == null) {
      return const Center(child: CircularProgressIndicator());
    }
    return WebViewWidget(controller: controller);
  }
}

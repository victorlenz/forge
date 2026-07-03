import '../contract/bridge_version.dart';

/// The JavaScript injected into every mini-app before its own scripts run. It defines the
/// global `forge` object from contract/bridge.d.ts, forwarding each call to the native
/// `ForgeChannel` and returning a promise that the Dart bridge resolves or rejects by id.
///
/// Kept in sync with bridge.d.ts by hand for v1; a future step can generate it from the
/// contract. Everything here is plain ES5 so it runs in any WebView.
String buildForgeBootstrapJs() => '''
(function () {
  var pending = {};
  var seq = 0;

  function call(outlet, method, args, dryRun) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      ForgeChannel.postMessage(JSON.stringify({
        id: id, outlet: outlet, method: method, args: args || [], dryRun: !!dryRun
      }));
    });
  }

  window.__forgeResolve = function (id, payload) {
    var p = pending[id];
    if (p) { delete pending[id]; p.resolve(payload); }
  };
  window.__forgeReject = function (id, err) {
    var p = pending[id];
    if (p) {
      delete pending[id];
      var e = new Error((err && err.message) || 'forge error');
      e.code = err && err.code;
      e.capability = err && err.capability;
      p.reject(e);
    }
  };

  function dryRunOf(options) { return !!(options && options.dryRun); }

  window.forge = {
    apiVersion: $kBridgeApiVersion,
    app: {
      info: function () { return call('app', 'info', []); },
      log: function (level, message) { call('app', 'log', [level, message]); }
    },
    storage: {
      get: function (key) { return call('storage', 'get', [key]); },
      set: function (key, value, options) { return call('storage', 'set', [key, value], dryRunOf(options)); },
      remove: function (key, options) { return call('storage', 'remove', [key], dryRunOf(options)); },
      keys: function () { return call('storage', 'keys', []); }
    },
    notifications: {
      schedule: function (spec, options) { return call('notifications', 'schedule', [spec], dryRunOf(options)); },
      cancel: function (id, options) { return call('notifications', 'cancel', [id], dryRunOf(options)); },
      list: function () { return call('notifications', 'list', []); }
    },
    http: {
      call: function (binding, request) { return call('http', 'call', [binding, request || {}]); }
    }
  };
})();
''';

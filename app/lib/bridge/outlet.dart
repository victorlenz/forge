/// A native capability exposed to mini-apps through the bridge. The bridge core dispatches
/// `forge.<name>.<method>(...)` calls to the outlet named [name]; it never references a
/// concrete outlet type, so a new capability is a new class plus registration — nothing else
/// changes. Mirrors the Outlet interface in ARCHITECTURE.md.
abstract class Outlet {
  /// The forge namespace this outlet serves, e.g. "storage".
  String get name;

  /// Handle one call. [args] are the JSON arguments from JS; [dryRun] means validate and
  /// simulate without committing. Returns a JSON-serializable result: a [Verdict] for
  /// commands, plain data for queries, or null. Throws [ForgeError] for unrecoverable cases.
  Future<Object?> call(String method, List<dynamic> args, {required bool dryRun});
}

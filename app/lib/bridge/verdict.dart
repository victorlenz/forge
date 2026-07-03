/// One problem with a rejected bridge call. Mirrors ForgeIssue in contract/bridge.d.ts.
class ForgeIssue {
  const ForgeIssue(this.code, this.message, [this.path]);

  final String code;
  final String message;
  final String? path;

  Map<String, dynamic> toJson() => {
        'code': code,
        'message': message,
        if (path != null) 'path': path,
      };
}

/// Result of a mutating bridge call. Verdict-style: a rejected request reports why via
/// [errors] rather than throwing, so generated code can degrade gracefully.
class Verdict {
  const Verdict(this.ok, this.errors);

  final bool ok;
  final List<ForgeIssue> errors;

  static const Verdict success = Verdict(true, []);

  factory Verdict.fail(List<ForgeIssue> errors) => Verdict(false, errors);

  factory Verdict.failOne(String code, String message, [String? path]) =>
      Verdict(false, [ForgeIssue(code, message, path)]);

  Map<String, dynamic> toJson() => {
        'ok': ok,
        'errors': errors.map((e) => e.toJson()).toList(),
      };
}

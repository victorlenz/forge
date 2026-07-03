/// Thrown (not returned as a Verdict) only for conditions a mini-app cannot recover from:
/// a requested capability is absent from this build, or an internal bridge failure.
/// Ordinary validation failures come back as [Verdict] errors instead.
class ForgeError implements Exception {
  ForgeError(this.code, this.message, {this.capability});

  final String code; // "capability_missing" | "internal"
  final String message;
  final String? capability;

  factory ForgeError.capabilityMissing(String capability) => ForgeError(
        'capability_missing',
        'capability not available in this build: $capability',
        capability: capability,
      );

  factory ForgeError.internal(String message) => ForgeError('internal', message);

  Map<String, dynamic> toJson() => {
        'code': code,
        'message': message,
        if (capability != null) 'capability': capability,
      };

  @override
  String toString() => 'ForgeError($code): $message';
}

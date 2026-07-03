/// Parsed artifact manifest. Mirrors contract/schemas/manifest.schema.json.
class Manifest {
  const Manifest({
    required this.name,
    required this.icon,
    required this.type,
    required this.bridgeApiVersion,
    required this.requiredOutlets,
    required this.requiredEndpoints,
    required this.entry,
    required this.version,
  });

  final String name;
  final String icon;
  final String type; // "A" | "B"
  final int bridgeApiVersion;
  final List<String> requiredOutlets;
  final List<String> requiredEndpoints;
  final String entry;
  final String version;

  bool get isWebApp => type == 'A';

  factory Manifest.fromJson(Map<String, dynamic> json) => Manifest(
        name: json['name'] as String,
        icon: json['icon'] as String,
        type: json['type'] as String,
        bridgeApiVersion: json['bridgeApiVersion'] as int,
        requiredOutlets: _stringList(json['requiredOutlets']),
        requiredEndpoints: _stringList(json['requiredEndpoints']),
        entry: json['entry'] as String,
        version: json['version'] as String,
      );

  static List<String> _stringList(Object? value) =>
      (value as List?)?.map((e) => e as String).toList() ?? const [];
}

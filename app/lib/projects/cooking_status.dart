import 'package:flutter/material.dart';

/// The label and coarse progress bar for a project being generated. Codegen is opaque, so
/// progress is per server stage, not smooth; the animated bar conveys liveness between stages.
/// Decoupled from any store type — pass the raw stage string.
class CookingStatus extends StatelessWidget {
  const CookingStatus({super.key, required this.stage});

  final String stage;

  @override
  Widget build(BuildContext context) {
    final resolved = _Stage.of(stage);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(resolved.label),
        const SizedBox(height: 6),
        TweenAnimationBuilder<double>(
          tween: Tween(end: resolved.progress),
          duration: const Duration(milliseconds: 400),
          builder: (context, value, _) => ClipRRect(
            borderRadius: BorderRadius.circular(3),
            child: LinearProgressIndicator(value: value, minHeight: 5),
          ),
        ),
      ],
    );
  }
}

class _Stage {
  const _Stage(this.label, this.progress);

  final String label;
  final double progress;

  static _Stage of(String stage) => switch (stage) {
        'queued' => const _Stage('Queued…', 0.08),
        'generating' => const _Stage('Writing code…', 0.35),
        'checking' => const _Stage('Checking it works…', 0.6),
        'repairing' => const _Stage('Fixing issues…', 0.75),
        'finishing' => const _Stage('Finishing up…', 0.95),
        _ => const _Stage('Working…', 0.2),
      };
}

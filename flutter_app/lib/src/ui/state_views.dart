import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';

/// Loading: never a blank screen.
class LoadingView extends StatelessWidget {
  const LoadingView({super.key, this.label});

  final String? label;

  @override
  Widget build(BuildContext context) => Center(
        child: SingleChildScrollView(
          child: Semantics(
            liveRegion: true,
            label: label ?? S.phoneLoading,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const SizedBox(width: 32, height: 32, child: CircularProgressIndicator(strokeWidth: 3, color: MashhadColors.cyan)),
              const SizedBox(height: 14),
              Text(label ?? S.phoneLoading, style: const TextStyle(color: MashhadColors.dim)),
            ]),
          ),
        ),
      );
}

/// Empty: says so, and what it is.
class EmptyView extends StatelessWidget {
  const EmptyView({super.key, this.message, this.icon = Icons.inbox_outlined});

  final String? message;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 44, color: MashhadColors.faint),
            const SizedBox(height: 12),
            Text(message ?? S.phoneEmpty, textAlign: TextAlign.center, style: const TextStyle(color: MashhadColors.dim, fontSize: 15)),
          ]),
        ),
      );
}

/// Error: the sentence and a retry button (when there is something to retry).
class ErrorView extends StatelessWidget {
  const ErrorView({super.key, required this.message, this.onRetry});

  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.error_outline, size: 44, color: MashhadColors.red),
            const SizedBox(height: 12),
            Semantics(
              liveRegion: true,
              child: Text(message, textAlign: TextAlign.center, style: const TextStyle(color: MashhadColors.ink, fontSize: 15)),
            ),
            if (onRetry != null) ...[
              const SizedBox(height: 18),
              OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh), label: Text(S.phoneRetry)),
            ],
          ]),
        ),
      );
}

/// «مش مفحوص على جوال حقيقي»: on every phase until a real phone has seen it.
class UntestedBadge extends StatelessWidget {
  const UntestedBadge({super.key});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: MashhadColors.gold.withValues(alpha: 0.12),
          border: Border.all(color: MashhadColors.gold.withValues(alpha: 0.5)),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(S.phoneUntested, style: const TextStyle(color: MashhadColors.gold, fontSize: 12, fontWeight: FontWeight.w600)),
      );
}

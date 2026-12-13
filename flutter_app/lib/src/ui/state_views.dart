import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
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

/// The first load of a list: the shape of what is coming (a few cards breathing), so the screen is never blank and the page does not jump when the data lands.
/// It says «لحظة…» to a screen reader like the spinner did, and stands still when the person turned animations off.
class SkeletonView extends StatefulWidget {
  const SkeletonView({super.key, this.cards = 5});

  final int cards;

  @override
  State<SkeletonView> createState() => _SkeletonViewState();
}

class _SkeletonViewState extends State<SkeletonView> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100));
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final still = MediaQuery.disableAnimationsOf(context);
    if (still && _started) {
      _c.stop();
      _started = false;
    } else if (!still && !_started) {
      _c.repeat(reverse: true);
      _started = true;
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: true,
        label: S.phoneLoading,
        child: ExcludeSemantics(
          child: FadeTransition(
            opacity: Tween<double>(begin: 0.45, end: 1).animate(_c),
            child: ListView(
              physics: const NeverScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [for (var i = 0; i < widget.cards; i++) const _SkeletonCard()],
            ),
          ),
        ),
      );
}

class _SkeletonCard extends StatelessWidget {
  const _SkeletonCard();

  Widget _bar(double width, double height) => Container(
        width: width,
        height: height,
        decoration: BoxDecoration(color: MashhadColors.line, borderRadius: BorderRadius.circular(6)),
      );

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_bar(140, 14), const SizedBox(height: 10), _bar(220, 10), const SizedBox(height: 6), _bar(90, 10)]),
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

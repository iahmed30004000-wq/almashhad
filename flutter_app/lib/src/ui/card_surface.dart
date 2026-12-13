import 'package:material_ui/material_ui.dart';

import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';

/// The card every list of the app is made of. The surface is a [Material], so a tap inside it (or on all of it) shows its ripple above the colour, not under it.
class CardSurface extends StatelessWidget {
  const CardSurface({
    super.key,
    required this.child,
    this.borderColor = MashhadColors.line,
    this.onTap,
    this.margin = const EdgeInsets.only(bottom: 10),
    this.padding = const EdgeInsets.all(14),
  });

  final Widget child;
  final Color borderColor;

  /// Null: the card itself is not tappable (it may hold tappable parts).
  final VoidCallback? onTap;
  final EdgeInsetsGeometry margin;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: borderColor));
    final body = Padding(padding: padding, child: child);
    return Padding(
      padding: margin,
      child: Material(
        color: MashhadSurface.card,
        shape: shape,
        clipBehavior: Clip.antiAlias,
        child: onTap == null ? body : InkWell(onTap: onTap, child: body),
      ),
    );
  }
}

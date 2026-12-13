import 'package:material_ui/material_ui.dart';

import 'palette.g.dart';

/// The text colours and the panels, by role, all from the site's tokens (palette.g.dart).
abstract final class MashhadSurface {
  /// A card: the site's glass over the page.
  static Color get card => Color.alphaBlend(MashhadColors.glass2, MashhadColors.bg);
  static Color get raised => Color.alphaBlend(MashhadColors.ink.withValues(alpha: 0.08), MashhadColors.bg);
  static Color get bar => Color.alphaBlend(MashhadColors.glass, MashhadColors.bg);
}

const String _font = 'IBMPlexSansArabic';

/// The site at night, as a Material theme. Dark only, like the site.
ThemeData mashhadTheme() {
  final scheme = ColorScheme.dark(
    primary: MashhadColors.cyan,
    onPrimary: MashhadColors.bg,
    secondary: MashhadColors.gold,
    onSecondary: MashhadColors.bg,
    error: MashhadColors.red,
    onError: MashhadColors.bg,
    surface: MashhadColors.bg,
    onSurface: MashhadColors.ink,
    onSurfaceVariant: MashhadColors.dim,
    outline: MashhadColors.faint,
    outlineVariant: MashhadColors.line,
    surfaceContainer: MashhadSurface.card,
    surfaceContainerHigh: MashhadSurface.raised,
  );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: _font, brightness: Brightness.dark);
  return base.copyWith(
    scaffoldBackgroundColor: MashhadColors.bg,
    textTheme: base.textTheme.apply(bodyColor: MashhadColors.ink, displayColor: MashhadColors.ink, fontFamily: _font),
    appBarTheme: AppBarTheme(
      backgroundColor: MashhadColors.bg,
      foregroundColor: MashhadColors.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: true,
      titleTextStyle: const TextStyle(fontFamily: _font, fontWeight: FontWeight.w700, fontSize: 18, color: MashhadColors.ink),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: MashhadSurface.bar,
      indicatorColor: MashhadColors.cyan.withValues(alpha: 0.16),
      surfaceTintColor: MashhadColors.bg.withValues(alpha: 0),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(fontFamily: _font, fontSize: 12, fontWeight: FontWeight.w600, color: states.contains(WidgetState.selected) ? MashhadColors.cyan : MashhadColors.dim),
      ),
      iconTheme: WidgetStateProperty.resolveWith((states) => IconThemeData(color: states.contains(WidgetState.selected) ? MashhadColors.cyan : MashhadColors.dim)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: MashhadSurface.card,
      labelStyle: const TextStyle(color: MashhadColors.dim),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: MashhadColors.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: MashhadColors.line)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: MashhadColors.cyan, width: 2)),
      errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: MashhadColors.red)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontFamily: _font, fontWeight: FontWeight.w700, fontSize: 16),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(48),
        side: const BorderSide(color: MashhadColors.line),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    dialogTheme: DialogThemeData(backgroundColor: MashhadSurface.raised, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
  );
}

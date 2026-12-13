import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'i18n/strings.g.dart';
import 'shell/router.dart';
import 'theme/mashhad_theme.dart';

final ThemeData _theme = mashhadTheme();

/// The app: Arabic, right to left, the site's night look.
class MashhadApp extends ConsumerWidget {
  const MashhadApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => MaterialApp.router(
        title: S.appName,
        debugShowCheckedModeBanner: false,
        theme: _theme,
        locale: const Locale('ar'),
        supportedLocales: const <Locale>[Locale('ar')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        routerConfig: ref.watch(routerProvider),
        builder: (context, child) => Directionality(textDirection: TextDirection.rtl, child: child ?? const SizedBox.shrink()),
      );
}

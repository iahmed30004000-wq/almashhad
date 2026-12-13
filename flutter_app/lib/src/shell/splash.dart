import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/state_views.dart';

/// While the saved session is read from the phone and the server is asked who it is.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(S.appName, style: const TextStyle(fontSize: 44, fontWeight: FontWeight.w700, color: MashhadColors.cyan)),
            const SizedBox(height: 28),
            SizedBox(height: 90, child: LoadingView(label: S.phoneChecking)),
          ]),
        ),
      );
}

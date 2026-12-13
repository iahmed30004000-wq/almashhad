import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/state_views.dart';

/// A place of the site that its phase has not built yet: it is on the bar so the shape of the app is whole, and it says what it is.
class ComingScreen extends StatelessWidget {
  const ComingScreen({super.key, required this.title, required this.icon});

  final String title;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(title)),
    body: Center(
      child: SingleChildScrollView(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 56, color: MashhadColors.cyan),
              const SizedBox(height: 16),
              Text(
                S.phoneComing,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                S.phoneComingHint,
                textAlign: TextAlign.center,
                style: const TextStyle(color: MashhadColors.dim),
              ),
              const SizedBox(height: 20),
              const UntestedBadge(),
            ],
          ),
        ),
      ),
    ),
  );
}

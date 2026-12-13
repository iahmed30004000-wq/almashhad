import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../auth/session.dart';
import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../providers.dart';
import '../theme/palette.g.dart';
import '../ui/card_surface.dart';
import '../ui/state_views.dart';

/// «حسابي»: who is signed in, which server, which version, and the way out.
class MeScreen extends ConsumerStatefulWidget {
  const MeScreen({super.key});

  @override
  ConsumerState<MeScreen> createState() => _MeScreenState();
}

class _MeScreenState extends ConsumerState<MeScreen> {
  bool _busy = false;
  String? _retryError;

  Future<void> _signOut() async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        content: Text(S.phoneSignOutConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(S.phoneCancel)),
          TextButton(onPressed: () => Navigator.pop(context, true), child: Text(S.accountSignOut)),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    setState(() => _busy = true);
    await ref.read(sessionProvider.notifier).signOut();
  }

  Future<void> _retry() async {
    setState(() {
      _busy = true;
      _retryError = null;
    });
    final r = await ref.read(sessionProvider.notifier).refresh();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (r is Err<void>) _retryError = r.failure.message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    final config = ref.watch(appConfigProvider);
    final version = ref.watch(appVersionProvider).value ?? '';
    return Scaffold(
      appBar: AppBar(title: Text(S.phoneTabsMe)),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (session.offline) ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: MashhadColors.gold.withValues(alpha: 0.1), border: Border.all(color: MashhadColors.gold.withValues(alpha: 0.5)), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(_retryError ?? S.phoneNetOffline, style: const TextStyle(color: MashhadColors.ink)),
                const SizedBox(height: 10),
                OutlinedButton.icon(onPressed: _busy ? null : _retry, icon: const Icon(Icons.refresh), label: Text(S.phoneRetry)),
              ]),
            ),
            const SizedBox(height: 16),
          ],
          _Row(label: S.accountSignedInAs, value: session.email ?? '—', ltr: true),
          _Row(label: S.phoneServer, value: config.host, ltr: true),
          _Row(label: S.phoneVersion, value: version.isEmpty ? '—' : version, ltr: true),
          const SizedBox(height: 16),
          CardSurface(
            onTap: () => context.go('/me/hub'),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            child: Row(children: [
              const Icon(Icons.storefront_outlined, color: MashhadColors.cyan),
              const SizedBox(width: 12),
              Expanded(child: Text(S.hubTitle)),
              const Icon(Icons.chevron_left, color: MashhadColors.faint),
            ]),
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(onPressed: _busy ? null : _signOut, icon: const Icon(Icons.logout), label: Text(S.accountSignOut)),
          const SizedBox(height: 24),
          const Center(child: UntestedBadge()),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.label, required this.value, this.ltr = false});

  final String label;
  final String value;
  final bool ltr;

  @override
  Widget build(BuildContext context) => CardSurface(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(children: [
          Flexible(child: Text(label, style: const TextStyle(color: MashhadColors.dim))),
          const SizedBox(width: 12),
          Expanded(child: Text(value, textAlign: TextAlign.end, textDirection: ltr ? TextDirection.ltr : null, overflow: TextOverflow.ellipsis)),
        ]),
      );
}

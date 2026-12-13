import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../bank/bank_data.dart';
import '../bank/bank_state.dart';
import '../catalog/catalog_data.dart';
import '../catalog/catalog_state.dart';
import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'universe_data.dart';

/// Where a cluster lives in the router.
String clusterPath(String code) => '/universe/cluster/${Uri.encodeComponent(code)}';
String libraryPath(String code, String key) => '${clusterPath(code)}/library/${Uri.encodeComponent(key)}';

/// The universe: one card per product cluster (and «عام»), each saying how much it holds. A tap goes inside.
class ClustersTab extends ConsumerWidget {
  const ClustersTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(catalogProvider);
    final BankData? bank = ref.watch(bankProvider).data;
    return FeedView<CatalogData>(
      feed: feed,
      staleLine: S.boardLoadFailed,
      onRefresh: () async {
        await Future.wait([ref.read(catalogProvider.notifier).load(), ref.read(bankProvider.notifier).load()]);
      },
      // the 15 s round: the bank (two doors) and the links with their downloads; the products are read on a pull
      onTick: () async {
        unawaited(ref.read(bankProvider.notifier).load());
        await ref.read(catalogProvider.notifier).loadLight();
      },
      builder: (context, catalog) {
        final clusters = clustersOf(bank: bank, catalog: catalog, generalWord: S.general);
        return [
          Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneUniverseReadyHint, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
          if (catalog.products.isEmpty && clusters.length == 1) EmptyView(message: S.phoneCatalogNoProducts, icon: Icons.hub_outlined),
          for (final c in clusters)
            Padding(
              key: ValueKey(c.code),
              padding: const EdgeInsets.only(bottom: 10),
              child: Material(
                color: MashhadSurface.card,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: c.isGeneral ? MashhadColors.faint : MashhadColors.line)),
                child: InkWell(
                  borderRadius: BorderRadius.circular(14),
                  onTap: () => context.push(clusterPath(c.code)),
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(c.title, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: c.active ? MashhadColors.ink : MashhadColors.faint))),
                        if (!c.active) Flexible(child: StatusChip(text: S.phoneCatalogInactive, color: MashhadColors.faint)),
                      ]),
                      const SizedBox(height: 8),
                      Wrap(spacing: 14, runSpacing: 4, children: [
                        _Stat(c.pieces?.toString() ?? '—', S.phoneUniversePieces, MashhadColors.cyan),
                        _Stat(c.links == null ? '—' : '${c.links}${catalog.maybeMore ? '+' : ''}', S.phoneCatalogLinksOf, MashhadColors.dim),
                        if (!c.isGeneral) _Stat(c.videos?.toString() ?? '—', S.phoneUniverseVideos, MashhadColors.gold),
                      ]),
                    ]),
                  ),
                ),
              ),
            ),
        ];
      },
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.n, this.label, this.color);

  final String n;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) => Text.rich(TextSpan(children: [
        TextSpan(text: n, style: TextStyle(color: color, fontWeight: FontWeight.w700)),
        TextSpan(text: ' $label', style: const TextStyle(color: MashhadColors.dim)),
      ]));
}

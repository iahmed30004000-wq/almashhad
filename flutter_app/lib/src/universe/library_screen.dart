import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../bank/bank_data.dart';
import '../bank/bank_state.dart';
import '../bank/piece_tile.dart';
import '../catalog/catalog_data.dart';
import '../catalog/catalog_state.dart';
import '../catalog/link_tile.dart';
import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import 'cluster_screen.dart';
import 'universe_data.dart';
import 'universe_state.dart';

/// «الكون ‹ المنتج ‹ المكتبة»: the things in one library. A kind of piece lists its pieces (a tap opens the piece, the neuron); the links library lists
/// the product's reference links with how each downloaded.
class LibraryScreen extends ConsumerWidget {
  const LibraryScreen({super.key, required this.code, required this.library});

  final String code;
  final String library;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bank = ref.watch(bankProvider).data;
    final catalog = ref.watch(catalogProvider).data;
    final cluster = clusterTitle(code, bank, catalog, S.general);
    final kind = library == linksLibrary ? S.phoneCatalogTabsLinks : (bank?.summary.types.where((t) => t.key == library).map((t) => t.label).firstOrNull ?? library);
    return Scaffold(
      appBar: AppBar(title: Text(crumbOf([S.phoneTabsUniverse, cluster, kind]), maxLines: 1, overflow: TextOverflow.ellipsis)),
      body: library == linksLibrary ? _LinksBody(code: code) : _PiecesBody(code: code, type: library),
    );
  }
}

class _PiecesBody extends ConsumerWidget {
  const _PiecesBody({required this.code, required this.type});

  final String code;
  final String type;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final key = (product: code, type: type);
    final bank = ref.watch(bankProvider).data;
    return FeedView<PiecesData>(
      feed: ref.watch(libraryProvider(key)),
      staleLine: S.boardLoadFailed,
      onRefresh: () => ref.read(libraryProvider(key).notifier).load(),
      builder: (context, data) {
        if (data.pieces.isEmpty) return [EmptyView(message: S.phoneUniverseLibraryNone, icon: Icons.inventory_2_outlined)];
        final now = DateTime.now();
        return [
          if (data.pieces.length >= pieceLimit)
            Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneBankNewestOnly, style: const TextStyle(color: MashhadColors.dim, fontSize: 12))),
          for (final p in data.pieces)
            PieceTile(key: ValueKey(p.id.isEmpty ? p.code : p.id), piece: p, sources: data.sources, productName: p.product == null ? null : bank?.nameOf(p.product!), now: now),
        ];
      },
    );
  }
}

class _LinksBody extends ConsumerWidget {
  const _LinksBody({required this.code});

  final String code;

  @override
  Widget build(BuildContext context, WidgetRef ref) => FeedView<CatalogData>(
        feed: ref.watch(catalogProvider),
        staleLine: S.boardLoadFailed,
        onRefresh: () => ref.read(catalogProvider.notifier).load(),
        onTick: () => ref.read(catalogProvider.notifier).loadLight(),
        builder: (context, data) {
          final links = code == generalCode ? data.links.where((l) => l.productCode == null).toList() : data.linksOf(code);
          if (links.isEmpty) return [EmptyView(message: S.phoneCatalogProductLinksNone, icon: Icons.link_outlined)];
          final now = DateTime.now();
          return [
            if (data.maybeMore) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneBankNewestOnly, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
            for (final l in links) LinkTile(key: ValueKey(l.code), link: l, download: data.downloadOf(l.code), downloadsOk: data.downloadsOk, now: now),
          ];
        },
      );
}

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import 'catalog_data.dart';
import 'catalog_labels.dart';
import 'link_tile.dart';
import '../universe/clusters_tab.dart';
import 'catalog_state.dart';

/// The first place: the universe (a cluster per product, each opening on its libraries and their pieces) and the reference links with how each one
/// downloaded, and «ما نزلوا». The same reads the site's board makes; nothing here changes the catalog.
class CatalogScreen extends ConsumerWidget {
  const CatalogScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(
            title: Text(S.phoneTabsUniverse),
            bottom: TabBar(
              indicatorColor: MashhadColors.cyan,
              labelColor: MashhadColors.cyan,
              unselectedLabelColor: MashhadColors.dim,
              tabs: [Tab(text: S.phoneCatalogTabsProducts), Tab(text: S.phoneCatalogTabsLinks)],
            ),
          ),
          body: const TabBarView(children: [ClustersTab(), _LinksTab()]),
        ),
      );
}

/// A filter of the links list: all, the ones that did not download, or one state.
const String _all = '\u0000all';
const String _missing = '\u0000missing';

class _LinksTab extends ConsumerStatefulWidget {
  const _LinksTab();

  @override
  ConsumerState<_LinksTab> createState() => _LinksTabState();
}

class _LinksTabState extends ConsumerState<_LinksTab> {
  String _filter = _all;

  bool _keeps(CatalogData data, LinkView l, String filter) {
    if (filter == _all) return true;
    final d = data.downloadOf(l.code);
    if (filter == _missing) return d != null && d.notDownloaded;
    return d?.state == filter;
  }

  @override
  Widget build(BuildContext context) => FeedView<CatalogData>(
        feed: ref.watch(catalogProvider),
        staleLine: S.boardLoadFailed,
        onRefresh: () => ref.read(catalogProvider.notifier).load(),
        onTick: () => ref.read(catalogProvider.notifier).loadLight(),
        builder: (context, data) {
          if (data.links.isEmpty) return [EmptyView(message: S.phoneCatalogNoLinks, icon: Icons.link_outlined)];
          // the chips count the links that are on the list (the newest ones), so a chip never promises what a tap cannot show
          final byState = <String, int>{};
          var missing = 0;
          for (final l in data.links) {
            final d = data.downloadOf(l.code);
            if (d == null) continue;
            byState[d.state] = (byState[d.state] ?? 0) + 1;
            if (d.notDownloaded) missing++;
          }
          // a filter whose chip is gone (nothing left in it, or no download state at all) falls back to all, for good, never an empty list under a stale name
          final available = data.downloadsOk && (_filter == _all || (_filter == _missing ? missing > 0 : (byState[_filter] ?? 0) > 0));
          if (!available) _filter = _all;
          final filter = _filter;
          final list = data.links.where((l) => _keeps(data, l, filter)).toList();
          final now = DateTime.now();
          return [
            if (!data.downloadsOk)
              Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneCatalogDownloadsMissing, style: const TextStyle(color: MashhadColors.gold, fontSize: 13))),
            if (data.downloadsOk)
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 52),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    _chip(S.phoneCatalogAll, filter == _all, () => setState(() => _filter = _all)),
                    if (missing > 0) _chip('${S.phoneCatalogNotDownloaded} ($missing)', filter == _missing, () => setState(() => _filter = _missing), color: MashhadColors.red),
                    for (final s in downloadStates)
                      if ((byState[s] ?? 0) > 0) _chip('${downloadWord(s)} ${byState[s]}', filter == s, () => setState(() => _filter = s)),
                  ]),
                ),
              ),
            if (list.isEmpty) EmptyView(message: S.phoneCatalogNoneInFilter, icon: Icons.link_outlined),
            for (final l in list) LinkTile(key: ValueKey(l.code), link: l, download: data.downloadOf(l.code), downloadsOk: data.downloadsOk, now: now),
            if (data.maybeMore) Padding(padding: const EdgeInsets.only(top: 4), child: Text(S.phoneBankNewestOnly, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
          ];
        },
      );

  Widget _chip(String text, bool selected, VoidCallback onTap, {Color? color}) => Padding(
        padding: const EdgeInsetsDirectional.only(end: 8),
        child: ChoiceChip(label: Text(text, style: color == null || selected ? null : TextStyle(color: color)), selected: selected, onSelected: (_) => onTap()),
      );
}

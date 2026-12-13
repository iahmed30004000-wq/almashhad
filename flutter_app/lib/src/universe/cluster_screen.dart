import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../assembler/asm_labels.dart';
import '../assembler/asm_state.dart';
import '../bank/bank_data.dart';
import '../bank/bank_state.dart';
import '../catalog/catalog_state.dart';
import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/status_chip.dart';
import 'clusters_tab.dart';
import 'universe_data.dart';

/// «الكون ‹ المنتج»: the libraries of one cluster, the kinds of piece it holds, its links and its videos.
String crumbOf(List<String> parts) => parts.join(' ${S.phoneUniverseCrumb} ');

class ClusterScreen extends ConsumerWidget {
  const ClusterScreen({super.key, required this.code});

  final String code;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bankFeed = ref.watch(bankProvider);
    final catalog = ref.watch(catalogProvider).data;
    final title = clusterTitle(code, bankFeed.data, catalog, S.general);
    return Scaffold(
      appBar: AppBar(title: Text(crumbOf([S.phoneTabsUniverse, title]), maxLines: 2, overflow: TextOverflow.ellipsis)),
      body: FeedView<BankData>(
        feed: bankFeed,
        staleLine: S.boardLoadFailed,
        onRefresh: () async {
          await Future.wait([ref.read(bankProvider.notifier).load(), ref.read(catalogProvider.notifier).load()]);
        },
        // the 15 s round reads the bank only (two doors); the links are read by the tab and on a pull
        onTick: () => ref.read(bankProvider.notifier).load(),
        builder: (context, bank) {
          final libraries = librariesOf(bank, code);
          final sources = bank.summary.sources;
          final links = catalog == null ? null : linksCountOf(catalog, code);
          final more = catalog?.maybeMore ?? false;
          GapProduct? gap;
          for (final g in bank.products) {
            if (g.code == code) gap = g;
          }
          return [
            Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneUniverseReadyHint, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
            for (final l in libraries)
              _Door(
                key: ValueKey(l.key),
                title: l.label,
                count: l.total,
                chips: [for (final e in l.bySource.entries) if (e.value > 0) StatusChip(text: '${sources[e.key] ?? e.key} ${e.value}', color: MashhadColors.dim)],
                dim: l.total == 0,
                onTap: () => context.push(libraryPath(code, l.key)),
              ),
            _Door(
              key: const ValueKey(linksLibrary),
              title: S.phoneCatalogTabsLinks,
              count: links,
              plus: more,
              chips: const [],
              dim: links == 0,
              onTap: () => context.push(libraryPath(code, linksLibrary)),
            ),
            if (code != generalCode && gap != null)
              _Door(
                key: const ValueKey(videosLibrary),
                title: S.boardAssemblerCardsTitle,
                count: videosOf(gap),
                chips: [for (final e in gap.combos.entries) if (e.value > 0 && e.key != 'canceled') StatusChip(text: '${comboStateWord(e.key)} ${e.value}', color: MashhadColors.dim)],
                dim: false,
                // the videos have their own place: the assembler, opened on this product
                onTap: () {
                  ref.read(asmProductProvider.notifier).pick(code);
                  context.go('/assembler');
                },
              ),
          ];
        },
      ),
    );
  }
}

class _Door extends StatelessWidget {
  const _Door({super.key, required this.title, required this.count, required this.chips, required this.dim, required this.onTap, this.plus = false});

  final String title;
  final int? count;

  /// The count is of the newest ones only (the list was cut): «200+».
  final bool plus;
  final List<Widget> chips;
  final bool dim;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Material(
          color: MashhadSurface.card,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: MashhadColors.line)),
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(title, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: dim ? MashhadColors.faint : MashhadColors.ink))),
                  Text(count == null ? '—' : '$count${plus ? '+' : ''}', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 18, color: dim ? MashhadColors.faint : MashhadColors.cyan)),
                ]),
                if (chips.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Wrap(spacing: 6, runSpacing: 6, children: chips)),
              ]),
            ),
          ),
        ),
      );
}

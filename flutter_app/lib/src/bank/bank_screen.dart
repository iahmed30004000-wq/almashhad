import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'bank_data.dart';
import 'bank_state.dart';
import 'piece_sheet.dart';

/// «بنك القطع»: what is ready (by kind and source), what is missing (per product), and the pieces themselves with three filters. The same reads as the
/// site's board; nothing here changes the bank.
class BankScreen extends ConsumerWidget {
  const BankScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => DefaultTabController(
        length: 3,
        child: Scaffold(
          appBar: AppBar(
            title: Text(S.phoneTabsBank),
            bottom: TabBar(
              indicatorColor: MashhadColors.cyan,
              labelColor: MashhadColors.cyan,
              unselectedLabelColor: MashhadColors.dim,
              tabs: [Tab(text: S.phoneBankTabsReady), Tab(text: S.phoneBankTabsGap), Tab(text: S.phoneBankTabsList)],
            ),
          ),
          body: const TabBarView(children: [_ReadyTab(), _GapTab(), _ListTab()]),
        ),
      );
}

class _ReadyTab extends ConsumerWidget {
  const _ReadyTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(bankProvider);
    return FeedView<BankData>(
      feed: feed,
      staleLine: S.boardLoadFailed,
      onRefresh: () => ref.read(bankProvider.notifier).load(),
      builder: (context, data) {
        final s = data.summary;
        if (s.total == 0) return [EmptyView(message: S.boardPiecesNone, icon: Icons.inventory_2_outlined)];
        return [
          Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text('${S.phoneTotal}: ${s.total}', style: const TextStyle(color: MashhadColors.dim))),
          for (final t in s.types)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final src in s.sources.keys)
                    if (t.sources.contains(src)) StatusChip(text: '${s.sources[src]} ${s.count(t.key, src)}', color: src == 'ai' ? MashhadColors.cyan : MashhadColors.ink),
                ]),
              ]),
            ),
        ];
      },
    );
  }
}

class _GapTab extends ConsumerStatefulWidget {
  const _GapTab();

  @override
  ConsumerState<_GapTab> createState() => _GapTabState();
}

class _GapTabState extends ConsumerState<_GapTab> {
  String? _picked;

  @override
  Widget build(BuildContext context) {
    final feed = ref.watch(bankProvider);
    return FeedView<BankData>(
      feed: feed,
      staleLine: S.boardLoadFailed,
      onRefresh: () => ref.read(bankProvider.notifier).load(),
      builder: (context, data) {
        if (data.products.isEmpty) return [EmptyView(message: S.boardGapNone, icon: Icons.inventory_2_outlined)];
        final product = data.products.firstWhere((p) => p.code == _picked, orElse: () => data.products.first);
        final extra = data.truncated ? [Padding(padding: const EdgeInsets.only(top: 8), child: Text(S.phoneBankTruncated, style: const TextStyle(color: MashhadColors.gold, fontSize: 13)))] : const <Widget>[];
        final target = data.settings.targetVideos;
        final ai = data.settings.aiSharePct;
        return [
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 52),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final p in data.products)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(end: 8),
                    child: ChoiceChip(label: Text(p.title), selected: p.code == product.code, onSelected: (_) => setState(() => _picked = p.code)),
                  ),
              ]),
            ),
          ),
          ...extra,
          if (target != null && ai != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text('${S.phoneTargetVideos} $target · ${S.phoneAiShare} $ai%', style: const TextStyle(color: MashhadColors.dim, fontSize: 13)),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 6),
            child: Text(
              switch (product.action) { 'queue_flow' => S.boardGapActionsQueueFlow, 'pause_flow' => S.boardGapActionsPauseFlow, _ => S.boardGapActionsOk },
              style: const TextStyle(color: MashhadColors.gold, fontSize: 13),
            ),
          ),
          if (product.rows.isEmpty) EmptyView(message: S.boardGapNone),
          for (final r in product.rows)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(r.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                  Text('${S.boardGapNeed} ${r.need}', style: const TextStyle(color: MashhadColors.dim, fontSize: 13)),
                ]),
                const SizedBox(height: 8),
                _Mix(label: S.boardGapReal, have: r.haveReal, missing: r.missingReal),
                _Mix(label: S.boardGapAi, have: r.haveAi, missing: r.missingAi, pending: r.pendingAi),
              ]),
            ),
        ];
      },
    );
  }
}

class _Mix extends StatelessWidget {
  const _Mix({required this.label, required this.have, required this.missing, this.pending = 0});

  final String label;
  final int have;
  final int missing;
  final int pending;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 112, child: Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
          Expanded(
            child: Text(
              '$have ${S.phoneHave} · $missing ${S.phoneMissing}${pending > 0 ? ' · $pending ${S.phoneOnTheWay}' : ''}',
              style: TextStyle(fontSize: 13, color: missing > 0 ? MashhadColors.gold : MashhadColors.ink),
            ),
          ),
        ]),
      );
}

class _ListTab extends ConsumerWidget {
  const _ListTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(piecesProvider);
    final filter = ref.watch(pieceFilterProvider);
    final bank = ref.watch(bankProvider).data;
    final types = feed.data?.types ?? bank?.summary.types ?? const <PieceType>[];
    final sources = feed.data?.sources ?? bank?.summary.sources ?? const <String, String>{};
    void setFilter(PieceFilter f) => ref.read(pieceFilterProvider.notifier).set(f);
    final header = <Widget>[
      ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: SingleChildScrollView(scrollDirection: Axis.horizontal, child: Row(children: [
          _FilterMenu(
            label: filter.product == null ? S.phoneAllProducts : (filter.product == '_general' ? S.general : (bank?.nameOf(filter.product!) ?? filter.product!)),
            active: filter.product != null,
            options: {null: S.phoneAllProducts, '_general': S.general, for (final p in bank?.products ?? const <GapProduct>[]) p.code: p.title},
            onPick: (v) => setFilter(v == null ? filter.copyWith(clearProduct: true) : filter.copyWith(product: v)),
          ),
          _FilterMenu(
            label: filter.type == null ? S.phoneAnyType : (types.where((t) => t.key == filter.type).map((t) => t.label).firstOrNull ?? filter.type!),
            active: filter.type != null,
            options: {null: S.phoneAnyType, for (final t in types) t.key: t.label},
            onPick: (v) => setFilter(v == null ? filter.copyWith(clearType: true) : filter.copyWith(type: v)),
          ),
          _FilterMenu(
            label: filter.source == null ? S.phoneAnySource : (sources[filter.source] ?? filter.source!),
            active: filter.source != null,
            options: {null: S.phoneAnySource, ...sources},
            onPick: (v) => setFilter(v == null ? filter.copyWith(clearSource: true) : filter.copyWith(source: v)),
          ),
        ])),
      ),
      if (feed.loading && feed.hasData) LinearProgressIndicator(minHeight: 2, semanticsLabel: S.phoneLoading),
    ];
    return FeedView<PiecesData>(
      feed: feed,
      staleLine: S.boardLoadFailed,
      header: header,
      onRefresh: () => ref.read(piecesProvider.notifier).load(),
      builder: (context, data) {
        if (data.pieces.isEmpty) return [EmptyView(message: S.boardPiecesNone, icon: Icons.inventory_2_outlined)];
        final now = DateTime.now();
        return [
          if (data.pieces.length >= pieceLimit)
            Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneBankNewestOnly, style: const TextStyle(color: MashhadColors.dim, fontSize: 12))),
          for (final p in data.pieces)
            Padding(
              key: ValueKey(p.id.isEmpty ? p.code : p.id),
              padding: const EdgeInsets.only(bottom: 8),
              child: Material(
                color: MashhadSurface.card,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: MashhadColors.line)),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => showPieceSheet(context, p, data.sources, p.product == null ? null : bank?.nameOf(p.product!), now),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(p.label, style: const TextStyle(fontWeight: FontWeight.w600)),
                          Text(p.name ?? p.description ?? p.code, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
                        ]),
                      ),
                      const SizedBox(width: 8),
                      Text(p.code, textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.cyan, fontWeight: FontWeight.w700)),
                      if (p.clean == false) ...[
                        const SizedBox(width: 8),
                        Icon(Icons.block, size: 16, color: MashhadColors.red, semanticLabel: S.phoneBankPieceCleanNo),
                      ],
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

/// A filter as a chip that opens a short menu.
class _FilterMenu extends StatelessWidget {
  const _FilterMenu({required this.label, required this.active, required this.options, required this.onPick});

  final String label;
  final bool active;
  /// `null` key = «all». A popup menu cannot return null (it means «dismissed»), so «all» travels as [_all].
  final Map<String?, String> options;
  final void Function(String? value) onPick;

  static const String _all = '\u0000all';

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsetsDirectional.only(end: 8),
        child: PopupMenuButton<String>(
          onSelected: (v) => onPick(v == _all ? null : v),
          itemBuilder: (context) => [for (final e in options.entries) PopupMenuItem<String>(value: e.key ?? _all, child: Text(e.value))],
          child: Chip(
            label: Text(label),
            avatar: Icon(Icons.arrow_drop_down, color: active ? MashhadColors.cyan : MashhadColors.dim),
            side: BorderSide(color: active ? MashhadColors.cyan : MashhadColors.line),
          ),
        ),
      );
}

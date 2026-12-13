import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../bank/bank_data.dart';
import '../bank/bank_state.dart';
import '../i18n/strings.g.dart';
import '../net/doors.dart' show Reader;
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/format.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'asm_data.dart';
import 'asm_labels.dart';
import 'asm_state.dart';
import 'combo_sheet.dart';

/// «المجمّع»: per product, the three counts of what can be made, the videos by number (V001…) with where each stands, and the two things a person does
/// on a phone: mark a video watched, and judge it (worked → golden, failed → closed). Planning and sending to the montage stay on the site.
class AsmScreen extends ConsumerWidget {
  const AsmScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bank = ref.watch(bankProvider);
    final picked = ref.watch(asmProductProvider);
    final products = bank.data?.products ?? const <GapProduct>[];
    final product = products.isEmpty ? null : products.firstWhere((p) => p.code == picked, orElse: () => products.first);
    return Scaffold(
      appBar: AppBar(title: Text(S.phoneTabsAssembler)),
      body: bank.data == null
          ? FeedView<BankData>(feed: bank, onRefresh: () => ref.read(bankProvider.notifier).load(), builder: (context, data) => const <Widget>[])
          : product == null
              ? (bank.data!.gapOk
                  ? EmptyView(message: S.boardGapNone, icon: Icons.movie_filter_outlined)
                  : ErrorView(message: S.boardLoadFailed, onRetry: () => ref.read(bankProvider.notifier).load()))
              : Column(children: [
                  ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 52),
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                      scrollDirection: Axis.horizontal,
                      child: Row(children: [
                        for (final p in products)
                          Padding(
                            padding: const EdgeInsetsDirectional.only(end: 8),
                            child: ChoiceChip(label: Text(p.title), selected: p.code == product.code, onSelected: (_) => ref.read(asmProductProvider.notifier).pick(p.code)),
                          ),
                      ]),
                    ),
                  ),
                  if (bank.data!.truncated)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
                      child: Text(S.phoneBankTruncated, style: const TextStyle(color: MashhadColors.gold, fontSize: 13)),
                    ),
                  Expanded(child: _ProductBody(key: ValueKey(product.code), product: product)),
                ]),
    );
  }
}

class _ProductBody extends ConsumerWidget {
  const _ProductBody({super.key, required this.product});

  final GapProduct product;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(asmProvider(product.code));
    return FeedView<AsmData>(
      feed: feed,
      staleLine: S.boardLoadFailed,
      // the 15 s round asks the videos and their counts only; the state chips and the product list are read on a pull, and after every action
      onTick: () => ref.read(asmProvider(product.code).notifier).load(),
      onRefresh: () async {
        await Future.wait([ref.read(asmProvider(product.code).notifier).load(), ref.read(bankProvider.notifier).load()]);
      },
      builder: (context, data) {
        final c = data.counts;
        return [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(14)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _Count(S.phoneAsmAllPossible, groupDigits(c.all), MashhadColors.dim),
              _Count(S.phoneAsmMeaningful, groupDigits(c.meaningful), MashhadColors.cyan),
              _Count(S.phoneAsmNoRepeat, groupDigits(c.noRepeat), MashhadColors.ink),
              if (c.limiting.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text('${S.phoneAsmLimiting}: ${c.limiting.map((l) => '${l.label} (${l.have})').join('${S.phoneComma} ')}', style: const TextStyle(color: MashhadColors.gold, fontSize: 13)),
                ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Wrap(spacing: 6, runSpacing: 6, children: [
              for (final s in const ['planned', 'queued', 'review', 'done', 'golden', 'closed'])
                if ((product.combos[s] ?? 0) > 0) StatusChip(text: '${comboStateWord(s)} ${product.combos[s]}', color: comboStateColor(s)),
            ]),
          ),
          Section(
            title: S.boardAssemblerCardsTitle,
            children: [
              if (data.cards.isEmpty) EmptyView(message: S.phoneAsmNoCards, icon: Icons.movie_filter_outlined),
              if (data.cards.length >= cardLimit)
                Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(S.phoneBankNewestOnly, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
              for (final card in data.cards) _CardTile(key: ValueKey(card.id), product: product.code, card: card),
            ],
          ),
          Padding(padding: const EdgeInsets.only(top: 12), child: Text(S.phoneAsmHint, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
        ];
      },
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.label, this.value, this.color);

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Expanded(child: Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
          Flexible(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: AlignmentDirectional.centerEnd,
              child: Text(value, textDirection: TextDirection.ltr, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 16)),
            ),
          ),
        ]),
      );
}

class _CardTile extends ConsumerStatefulWidget {
  const _CardTile({super.key, required this.product, required this.card});

  final String product;
  final ComboCard card;

  @override
  ConsumerState<_CardTile> createState() => _CardTileState();
}

class _CardTileState extends ConsumerState<_CardTile> {
  bool _busy = false;
  bool _asking = false;
  String? _note;

  Future<bool> _confirm(String question) async {
    _asking = true;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(widget.card.code, textDirection: TextDirection.ltr),
        content: Text(question),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(S.back)),
          TextButton(onPressed: () => Navigator.pop(context, true), child: Text(S.phoneYes)),
        ],
      ),
    );
    _asking = false;
    return sure == true;
  }

  Future<void> _run(String question, Future<dynamic> Function(Reader read) act) async {
    if (_busy || _asking) return;
    final read = ProviderScope.containerOf(context).read;
    if (!await _confirm(question)) return;
    // the round may have moved the card away while the question was open: the person said yes, so the action still goes out
    if (!mounted) {
      await act(read);
      return;
    }
    setState(() {
      _busy = true;
      _note = null;
    });
    final failure = await act(read);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _note = failure == null ? null : comboErrorWord(failure);
    });
  }

  @override
  Widget build(BuildContext context) {
    final card = widget.card;
    final id = card.id;
    final product = widget.product;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: MashhadSurface.card,
        border: Border.all(color: card.state == 'golden' ? MashhadColors.gold : MashhadColors.line),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        InkWell(
          onTap: () => showComboSheet(context, card),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(card.code, textDirection: TextDirection.ltr, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: card.state == 'golden' ? MashhadColors.gold : MashhadColors.ink)),
                Text('${S.phoneAsmSeries} ${card.batch}', style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
              ]),
            ),
            const SizedBox(width: 8),
            Flexible(child: StatusChip(text: comboStateWord(card.state), color: comboStateColor(card.state))),
          ]),
        ),
        if (card.state == 'review' || card.state == 'done') const SizedBox(height: 10),
        if (card.state == 'review')
          FilledButton.tonal(
            style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
            onPressed: _busy ? null : () => _run(S.phoneAsmWatchedAsk, (read) => markWatched(read, product, id)),
            child: Text(S.phoneAsmWatched),
          ),
        if (card.state == 'done')
          Row(children: [
            Expanded(
              child: FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 44), backgroundColor: MashhadColors.gold, foregroundColor: MashhadColors.bg),
                onPressed: _busy ? null : () => _run('${S.phoneAsmJudgeAsk}: ${S.boardAssemblerWorked}${S.phoneQmark}', (read) => judge(read, product, id, Verdict.worked)),
                child: FittedBox(fit: BoxFit.scaleDown, child: Text(S.boardAssemblerWorked)),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton(
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44), foregroundColor: MashhadColors.red),
                onPressed: _busy ? null : () => _run('${S.phoneAsmJudgeAsk}: ${S.boardAssemblerFailedVerdict}${S.phoneQmark}', (read) => judge(read, product, id, Verdict.failed)),
                child: FittedBox(fit: BoxFit.scaleDown, child: Text(S.boardAssemblerFailedVerdict)),
              ),
            ),
          ]),
        if (_busy) Padding(padding: const EdgeInsets.only(top: 10), child: LinearProgressIndicator(minHeight: 2, semanticsLabel: S.phoneLoading)),
        if (_note != null) Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.only(top: 8), child: Text(_note!, style: const TextStyle(color: MashhadColors.red, fontSize: 13)))),
      ]),
    );
  }
}

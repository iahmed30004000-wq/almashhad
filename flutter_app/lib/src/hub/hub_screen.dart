import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/card_surface.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'hub_data.dart';
import 'hub_state.dart';

/// «من الميديا باير»: the video bank with each country's verdict, read only. A video's status is PER COUNTRY: one line for each country of the list, and a
/// country with no row says «ما انحكم بهالبلد» (never a guess, never copied from the other country). Every state has its words: loading, failed (with
/// retry), not linked yet, empty. A missing value is «—». The verdict is the media buyer's, shown as it is.
class HubScreen extends ConsumerWidget {
  const HubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(hubBankProvider);
    final notifier = ref.read(hubBankProvider.notifier);
    final pull = ref.watch(hubPullProvider);
    return Scaffold(
      appBar: AppBar(title: Text(S.hubTitle)),
      body: FeedView<HubBank>(
        feed: feed,
        onRefresh: () => notifier.load(),
        onTick: () async {}, // no timer: the server keeps the copy, and the media buyer has its own call limit
        builder: (context, bank) {
          final note = bank.note;
          if (note != null) return [_Note(text: noteWord(note), icon: Icons.link_off)];
          return [
            Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(S.hubHelp, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
            Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              OutlinedButton(onPressed: pull.busy ? null : () => ref.read(hubPullProvider.notifier).pull(bank.countries), child: Text(pull.busy ? S.hubPulling : S.hubPull)),
            ]),
            if (pull.note != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(pull.note!, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
            const SizedBox(height: 12),
            Text(S.hubCountryFilter, style: const TextStyle(color: MashhadColors.faint, fontSize: 12)),
            Wrap(spacing: 8, runSpacing: 4, children: [
              ChoiceChip(label: Text(S.hubFilterAll), selected: notifier.country.isEmpty, onSelected: (_) => notifier.pick(country: '')),
              for (final c in bank.countries) ChoiceChip(label: Text(c.name), selected: notifier.country == c.code, onSelected: (_) => notifier.pick(country: c.code)),
            ]),
            if (bank.products.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: DropdownButton<String>(
                  isExpanded: true,
                  value: bank.products.contains(notifier.product) ? notifier.product : '',
                  items: [
                    DropdownMenuItem(value: '', child: Text(S.hubAllProducts)),
                    for (final p in bank.products) DropdownMenuItem(value: p, child: Text(p, textDirection: TextDirection.ltr)),
                  ],
                  onChanged: (v) => notifier.pick(product: v ?? ''),
                ),
              ),
            Padding(padding: const EdgeInsets.only(top: 10, bottom: 10), child: Text(S.hubDisplayOnly, style: const TextStyle(color: MashhadColors.gold, fontSize: 13))),
            if (!bank.linked) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(S.hubStaleUnlinked, style: const TextStyle(color: MashhadColors.gold, fontSize: 13))),
            if (bank.isEmpty) EmptyView(message: notifier.filtered ? S.hubEmptyFilter : S.hubEmptyPull, icon: Icons.inbox_outlined),
            for (final c in bank.cards) _VideoCard(card: c),
            if (bank.nextCursor != null)
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: OutlinedButton(onPressed: feed.loading ? null : notifier.more, child: Text(feed.loading ? S.hubLoading : S.hubMore)),
              ),
            const SizedBox(height: 12),
            CardSurface(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(S.hubLastPull, style: const TextStyle(fontWeight: FontWeight.w700)),
                Padding(padding: const EdgeInsets.only(top: 4), child: Text(S.hubSource, style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
                for (final t in hubPullLines(bank)) Padding(padding: const EdgeInsets.only(top: 4), child: Text(t, style: const TextStyle(color: MashhadColors.dim, fontSize: 12))),
              ]),
            ),
          ];
        },
      ),
    );
  }
}

/// A door that has nothing to show for a reason that is not a failure: said in words, in the page's place.
class _Note extends StatelessWidget {
  const _Note({required this.text, required this.icon});

  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 48),
        child: Semantics(
          liveRegion: true,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 44, color: MashhadColors.faint),
            const SizedBox(height: 12),
            Text(text, textAlign: TextAlign.center, style: const TextStyle(color: MashhadColors.dim, fontSize: 15)),
          ]),
        ),
      );
}

Widget _line(String label, String value) => Padding(
      padding: const EdgeInsets.only(top: 4),
      child: MergeSemantics(
        child: Row(children: [
          Flexible(child: Text('$label: ', style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
          Expanded(child: Text(value, textDirection: TextDirection.ltr, textAlign: TextAlign.end, style: const TextStyle(color: MashhadColors.dim, fontSize: 12))),
        ]),
      ),
    );

class _VideoCard extends StatelessWidget {
  const _VideoCard({required this.card});

  final HubCard card;

  @override
  Widget build(BuildContext context) => CardSurface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(dash(card.number), textDirection: TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700)),
            Text(dash(card.productCode), textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.dim, fontSize: 13)),
          ]),
          // one status for the video in the bank (the door has no country on the bank): said as such, never as a country's status
          Padding(padding: const EdgeInsets.only(top: 6), child: Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('${S.hubBankStatus}:', style: const TextStyle(color: MashhadColors.faint, fontSize: 12)),
            StatusChip(text: hubStatusWord(card.bankStatus), color: card.bankStatus == 'winner' ? MashhadColors.cyan : MashhadColors.dim),
          ])),
          for (final l in card.lines) _CountryLine(line: l),
        ]),
      );
}

/// One country of one video: its verdict, confirmed orders and the day it was judged; or «ما انحكم بهالبلد» when the media buyer has no row for it.
class _CountryLine extends StatelessWidget {
  const _CountryLine({required this.line});

  final HubLine line;

  @override
  Widget build(BuildContext context) {
    final name = dash(line.name ?? line.country);
    if (!line.judged) {
      return Padding(padding: const EdgeInsets.only(top: 8), child: Text('$name: ${S.hubNotJudged}', style: const TextStyle(color: MashhadColors.faint, fontSize: 13)));
    }
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: MergeSemantics(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text('$name:', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
            StatusChip(text: hubVerdictWord(line.verdict), color: line.verdict == 'succeeded' ? MashhadColors.cyan : MashhadColors.dim),
          ]),
          _line(S.hubColOrders, dash(line.confirmedOrders)),
          _line(S.hubColDecided, dash(line.decidedOn)),
        ]),
      ),
    );
  }
}

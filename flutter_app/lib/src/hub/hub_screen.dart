import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data/feed.dart';
import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/card_surface.dart';
import '../ui/feed_view.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'hub_data.dart';
import 'hub_state.dart';

/// «من الميديا باير»: the video bank and the test results of the media buyer, read only. Every state has its words: loading, failed (with retry),
/// not linked yet, not built yet, empty. A missing value is «—». The verdict is the media buyer's, shown as it is.
class HubScreen extends StatelessWidget {
  const HubScreen({super.key});

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(
            title: Text(S.hubTitle),
            bottom: TabBar(
              indicatorColor: MashhadColors.cyan,
              labelColor: MashhadColors.cyan,
              unselectedLabelColor: MashhadColors.dim,
              tabs: [Tab(text: S.hubVideosTitle), Tab(text: S.hubResultsTitle)],
            ),
          ),
          body: const TabBarView(children: [_DoorTab(door: HubDoor.videos), _DoorTab(door: HubDoor.results)]),
        ),
      );
}

/// A tab keeps what it read (and the pages «كمان» added) while the person looks at the other tab: switching tabs does not ask the media buyer again.
class _DoorTab extends ConsumerStatefulWidget {
  const _DoorTab({required this.door});

  final HubDoor door;

  @override
  ConsumerState<_DoorTab> createState() => _DoorTabState();
}

class _DoorTabState extends ConsumerState<_DoorTab> with AutomaticKeepAliveClientMixin {
  HubDoor get door => widget.door;

  NotifierProvider<HubNotifier, Feed<HubPage>> get _provider => door == HubDoor.videos ? hubVideosProvider : hubResultsProvider;

  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final feed = ref.watch(_provider);
    final notifier = ref.read(_provider.notifier);
    return FeedView<HubPage>(
      feed: feed,
      onRefresh: () => notifier.load(),
      onTick: () async {}, // no timer: the server keeps the answer, and the media buyer has its own call limit
      builder: (context, page) {
        final note = page.note;
        if (note != null) return [_Note(text: noteWord(note), icon: note == HubNote.unlinked || note == HubNote.keyUnreadable ? Icons.link_off : Icons.hourglass_empty)];
        if (page.isEmpty) return [EmptyView(message: S.hubEmpty, icon: Icons.inbox_outlined)];
        return [
          Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(S.hubHelp, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
          if (page.displayOnly) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(S.hubDisplayOnly, style: const TextStyle(color: MashhadColors.gold, fontSize: 13))),
          for (final r in page.rows) door == HubDoor.videos ? _VideoCard(row: r) : _ResultCard(row: r),
          if (page.skipped > 0) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text('${S.hubSkippedNote} ${page.skipped}', style: const TextStyle(color: MashhadColors.faint, fontSize: 12))),
          if (page.nextCursor != null)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: OutlinedButton(onPressed: feed.loading ? null : notifier.more, child: Text(feed.loading ? S.hubLoading : S.hubMore)),
            ),
        ];
      },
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
  const _VideoCard({required this.row});

  final HubRow row;

  @override
  Widget build(BuildContext context) => CardSurface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(dash(row.number), textDirection: TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700)),
            StatusChip(text: hubStatusWord(row.status), color: row.status == 'winner' ? MashhadColors.cyan : MashhadColors.dim),
          ]),
          _line(S.hubColProduct, dash(row.productCode)),
          _line(S.hubColCreated, dayText(row.createdAt)),
          _line(S.hubColUpdated, dayText(row.updatedAt)),
        ]),
      );
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({required this.row});

  final HubRow row;

  @override
  Widget build(BuildContext context) => CardSurface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(dash(row.number), textDirection: TextDirection.ltr, style: const TextStyle(fontWeight: FontWeight.w700)),
            StatusChip(text: hubVerdictWord(row.verdict), color: row.verdict == 'succeeded' ? MashhadColors.cyan : MashhadColors.dim),
          ]),
          _line(S.hubColProduct, dash(row.productCode)),
          _line(S.hubColCountry, hubCountryWord(row.country)),
          _line(S.hubColOrders, dash(row.confirmedOrders)),
          _line(S.hubColDecided, dash(row.decidedOn)),
          _line(S.hubColBasis, dash(row.basis)),
        ]),
      );
}

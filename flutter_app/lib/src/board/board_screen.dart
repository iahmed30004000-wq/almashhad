import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/feed_view.dart';
import '../ui/format.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'board_data.dart';
import 'board_labels.dart';
import 'board_state.dart';
import 'job_sheet.dart';

/// «لوحة الشغل»: the four numbers, the jobs that need a hand (with the three things a person can do), and the latest jobs. Same reads as the site's board.
class BoardScreen extends ConsumerWidget {
  const BoardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(boardProvider);
    return Scaffold(
      appBar: AppBar(title: Text(S.phoneTabsBoard)),
      body: FeedView<BoardData>(
        feed: feed,
        staleLine: S.boardLoadFailed,
        onRefresh: () => ref.read(boardProvider.notifier).load(),
        builder: (context, data) {
          final now = DateTime.now();
          return [
            _Counts(data.counts),
            Section(
              title: S.boardHandTitle,
              children: [
                if (data.hand.isEmpty) EmptyView(message: S.boardNoHand, icon: Icons.task_alt_outlined),
                for (final job in data.hand) _HandCard(key: ValueKey(job.id), job: job, now: now),
              ],
            ),
            Section(
              title: S.boardRecent,
              children: [
                if (data.recent.isEmpty) EmptyView(message: S.boardNone),
                for (final job in data.recent) _RecentRow(key: ValueKey(job.id), job: job, now: now),
              ],
            ),
          ];
        },
      ),
    );
  }
}

class _Counts extends StatelessWidget {
  const _Counts(this.c);

  final JobCounts c;

  @override
  Widget build(BuildContext context) {
    final tiles = <(String, int, Color)>[
      (S.boardCountsQueued, c.queued, MashhadColors.dim),
      (S.boardCountsRunning, c.running, MashhadColors.cyan),
      (S.boardCountsNeedsHand, c.needsHand, c.needsHand > 0 ? MashhadColors.gold : MashhadColors.dim),
      (S.boardCountsDone, c.done, MashhadColors.ink),
    ];
    // the tile grows with the person's text size (a fixed ratio would cut the numbers off)
    final extent = MediaQuery.textScalerOf(context).scale(74) + 16;
    return GridView(
      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisSpacing: 10, crossAxisSpacing: 10, mainAxisExtent: extent),
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      children: [
        for (final (label, n, color) in tiles)
          Semantics(
            label: '$label $n',
            excludeSemantics: true,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(14)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                Text('$n', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: color, height: 1.1)),
                const SizedBox(height: 2),
                Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
              ]),
            ),
          ),
      ],
    );
  }
}

class _HandCard extends ConsumerStatefulWidget {
  const _HandCard({super.key, required this.job, required this.now});

  final JobView job;
  final DateTime now;

  @override
  ConsumerState<_HandCard> createState() => _HandCardState();
}

class _HandCardState extends ConsumerState<_HandCard> {
  bool _busy = false;
  String? _note;

  bool _asking = false;

  Future<void> _do(JobAction action) async {
    if (_busy || _asking) return;
    // the job this tap was on: a refresh under the dialog may change the card, never the target
    final job = widget.job;
    final read = ProviderScope.containerOf(context).read;
    // closing by hand and cancelling cannot be taken back: ask first
    if (action != JobAction.requeue) {
      final label = action == JobAction.cancel ? S.boardCancel : S.boardDoneByHand;
      _asking = true;
      final sure = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(job.ref == null ? job.label : '${job.label} · ${job.ref}'),
          content: Text('$label — ${S.phoneConfirm}'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: Text(S.back)),
            TextButton(onPressed: () => Navigator.pop(context, true), child: Text(label)),
          ],
        ),
      );
      _asking = false;
      if (sure != true || !mounted) return;
    }
    setState(() {
      _busy = true;
      _note = null;
    });
    final failure = await actOnJob(read, job.id, action);
    if (!mounted) return;
    setState(() {
      _busy = false;
      _note = failure == null ? null : jobErrorWord(failure);
    });
  }

  @override
  Widget build(BuildContext context) {
    final job = widget.job;
    final reason = job.stuck ? S.boardReasonsStuck : job.handReason;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.gold.withValues(alpha: 0.5)), borderRadius: BorderRadius.circular(14)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        InkWell(
          onTap: () => showJobSheet(context, job, DateTime.now()),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(job.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
              if (job.handAt(widget.now) != null) Text(job.handAt(widget.now)!, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
            ]),
            if (job.ref != null) Text(job.ref!, textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.dim, fontSize: 13)),
            if (reason != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(reason, style: const TextStyle(color: MashhadColors.gold, fontSize: 13))),
          ]),
        ),
        const SizedBox(height: 10),
        Wrap(spacing: 8, runSpacing: 8, children: [
          FilledButton.tonal(
            style: FilledButton.styleFrom(minimumSize: const Size(0, 40)),
            onPressed: _busy ? null : () => _do(JobAction.requeue),
            child: Text(S.boardRequeue),
          ),
          OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40)),
            onPressed: _busy ? null : () => _do(JobAction.done),
            child: Text(S.boardDoneByHand),
          ),
          OutlinedButton(
            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40), foregroundColor: MashhadColors.red),
            onPressed: _busy ? null : () => _do(JobAction.cancel),
            child: Text(S.boardCancel),
          ),
        ]),
        if (_busy) Padding(padding: const EdgeInsets.only(top: 10), child: LinearProgressIndicator(minHeight: 2, semanticsLabel: S.phoneLoading)),
        if (_note != null)
          Semantics(liveRegion: true, child: Padding(padding: const EdgeInsets.only(top: 8), child: Text(_note!, style: const TextStyle(color: MashhadColors.red, fontSize: 13)))),
      ]),
    );
  }
}

extension on JobView {
  String? handAt(DateTime now) => (heartbeatAt ?? takenAt ?? putAt) == null ? null : agoOf(now, (heartbeatAt ?? takenAt ?? putAt)!);
}

class _RecentRow extends StatelessWidget {
  const _RecentRow({super.key, required this.job, required this.now});

  final JobView job;
  final DateTime now;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Material(
          color: MashhadSurface.card,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: MashhadColors.line)),
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => showJobSheet(context, job, DateTime.now()),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(job.label, style: const TextStyle(fontWeight: FontWeight.w600)),
                    if (job.ref != null) Text(job.ref!, textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
                  ]),
                ),
                StatusChip(text: statusWord(job.status), color: statusColor(job.status)),
              ]),
            ),
          ),
        ),
      );
}

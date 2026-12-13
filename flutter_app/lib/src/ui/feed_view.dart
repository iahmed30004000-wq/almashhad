import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../data/feed.dart';
import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import 'state_views.dart';

/// How often a visible screen asks again. The site's board asks every 15 seconds while open; the phone does the same, only while the screen is on top
/// and the app is in front.
const Duration pollEvery = Duration(seconds: 15);

/// Calls [onTick] every [pollEvery] while this screen is the visible one and the app is in front. Costs nothing otherwise.
class LivePoll extends StatefulWidget {
  const LivePoll({super.key, required this.onTick, required this.child, this.every = pollEvery});

  final VoidCallback onTick;
  final Widget child;
  final Duration every;

  @override
  State<LivePoll> createState() => _LivePollState();
}

class _LivePollState extends State<LivePoll> with WidgetsBindingObserver {
  Timer? _timer;
  bool _front = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _timer = Timer.periodic(widget.every, (_) {
      if (_front && mounted && TickerMode.valuesOf(context).enabled) widget.onTick();
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final front = state == AppLifecycleState.resumed;
    if (front && !_front && mounted && TickerMode.valuesOf(context).enabled) widget.onTick();
    _front = front;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

/// (After a failed first load nothing polls: the retry button is the way back.)
///
/// The four honest states of a screen that reads the server: loading, error with retry, the data (with a pull-to-refresh and, when a refresh failed, the
/// site's «ما قدرنا نحدّث» line above the old data).
class FeedView<T> extends StatelessWidget {
  const FeedView({super.key, required this.feed, required this.onRefresh, required this.builder, this.onTick, this.staleLine, this.header = const <Widget>[]});

  final Feed<T> feed;
  final Future<void> Function() onRefresh;
  final List<Widget> Function(BuildContext context, T data) builder;

  /// What the 15 s round asks, when it is lighter than a pull-to-refresh (default: the same).
  final Future<void> Function()? onTick;

  /// The sentence above old data after a failed refresh.
  final String? staleLine;

  /// Always-on widgets above the data (filters), shown even before the data arrives.
  final List<Widget> header;

  @override
  Widget build(BuildContext context) {
    final data = feed.data;
    if (data == null) {
      if (feed.loading) return const SkeletonView();
      return ErrorView(message: feed.error ?? S.phoneNetUnreadable, onRetry: onRefresh);
    }
    return LivePoll(
      // a round still running is not asked again (a slow line must not pile rounds up); pull-to-refresh and actions always ask
      onTick: () {
        if (!feed.loading) unawaited((onTick ?? onRefresh)());
      },
      child: RefreshIndicator(
        color: MashhadColors.cyan,
        onRefresh: onRefresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            ...header,
            if (feed.error != null)
              Semantics(
                liveRegion: true,
                child: Container(
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: MashhadColors.gold.withValues(alpha: 0.1),
                    border: Border.all(color: MashhadColors.gold.withValues(alpha: 0.5)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(staleLine ?? feed.error!, style: const TextStyle(color: MashhadColors.ink, fontSize: 13)),
                ),
              ),
            ...builder(context, data),
          ],
        ),
      ),
    );
  }
}

/// A titled block of a screen.
class Section extends StatelessWidget {
  const Section({super.key, required this.title, required this.children, this.trailing});

  final String title;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 18),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(children: [
              Expanded(child: Semantics(header: true, child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: MashhadColors.ink)))),
              ?trailing,
            ]),
          ),
          ...children,
        ]),
      );
}

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'hub_data.dart';

/// How many rows one call asks for (the contract's page is at most 200).
const int hubPage = 50;

final hubVideosProvider = NotifierProvider.autoDispose<HubNotifier, Feed<HubPage>>(() => HubNotifier(HubDoor.videos));
final hubResultsProvider = NotifierProvider.autoDispose<HubNotifier, Feed<HubPage>>(() => HubNotifier(HubDoor.results));

/// One door of the media buyer, read through the site. Read only; asked when the screen opens and on pull-to-refresh, never on a timer (the server keeps
/// the answer a few minutes, and the media buyer has its own call limit). «كمان» adds the next page under the rows.
class HubNotifier extends FeedNotifier<HubPage> {
  HubNotifier(this.door);

  final HubDoor door;
  bool _more = false;
  int _reads = 0; // a fresh read (pull-to-refresh, retry) makes an older «كمان» answer stale

  @override
  Future<ApiResult<HubPage>> fetch() {
    _reads++;
    return _ask(null);
  }

  Future<ApiResult<HubPage>> _ask(String? cursor) async {
    final r = await askDoor(ref.read, hubPath(door), query: {'limit': '$hubPage', 'cursor': ?cursor});
    return switch (r) {
      // a 200 that is none of the server's answers (a captive portal's `{}`, `{"items":"x"}`) is not an answer, and is never shown as «empty»
      Ok(:final value) => value['linked'] == false || value['available'] == false || value['items'] is List
          ? Ok(HubPage.fromJson(door, value))
          : Err<HubPage>(failureOfNetwork(FailureKind.unreadable)),
      Err(:final failure) => Err<HubPage>(ApiFailure(failure.kind, hubFailureWord(failure), status: failure.status, retryAfterSeconds: failure.retryAfterSeconds, code: failure.code)),
    };
  }

  /// The next page, added under the rows. A failure keeps the rows and says why.
  Future<void> more() async {
    final page = state.data;
    final cursor = page?.nextCursor;
    if (_more || page == null || cursor == null) return;
    _more = true;
    final mine = _reads;
    state = Feed(data: page, loading: true);
    try {
      final r = await _ask(cursor);
      if (!ref.mounted || mine != _reads) return;
      state = switch (r) {
        Ok(:final value) when value.note == null => Feed(data: page.plus(value)),
        Ok() => Feed(data: page, error: S.hubErrorsGeneric),
        Err(:final failure) => Feed(data: page, error: failure.message),
      };
    } catch (_) {
      if (ref.mounted) state = Feed(data: page, error: S.hubErrorsGeneric);
    } finally {
      _more = false;
    }
  }
}

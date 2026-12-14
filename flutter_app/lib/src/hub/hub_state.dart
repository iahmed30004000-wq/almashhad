import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'hub_data.dart';

/// The video bank of the media buyer (with each country's verdict) as the site keeps it. Read only. The page size is the server's own setting.
final hubBankProvider = NotifierProvider.autoDispose<HubNotifier, Feed<HubBank>>(HubNotifier.new);

/// Read when the screen opens, on pull-to-refresh and when a filter changes, never on a timer. «كمان» adds the next page under the cards.
class HubNotifier extends FeedNotifier<HubBank> {
  String _country = ''; // '' = all countries
  String _product = ''; // '' = all products
  bool _more = false;
  int _reads = 0; // a fresh read (pull-to-refresh, retry, a new filter) makes an older «كمان» answer stale

  String get country => _country;
  String get product => _product;
  bool get filtered => _country.isNotEmpty || _product.isNotEmpty;

  @override
  Future<ApiResult<HubBank>> fetch() {
    _reads++;
    return _ask(null);
  }

  Future<ApiResult<HubBank>> _ask(String? cursor) async {
    final r = await askDoor(ref.read, '/api/hub/bank', query: {if (_country.isNotEmpty) 'country': _country, if (_product.isNotEmpty) 'product': _product, 'cursor': ?cursor});
    return switch (r) {
      // a 200 that is none of the server's answers (a captive portal's `{}`, `{"items":"x"}`) is not an answer, and is never shown as «empty»
      Ok(:final value) => value['items'] is List && value['countries'] is List ? Ok(HubBank.fromJson(value)) : Err<HubBank>(failureOfNetwork(FailureKind.unreadable)),
      Err(:final failure) => Err<HubBank>(ApiFailure(failure.kind, hubFailureWord(failure), status: failure.status, retryAfterSeconds: failure.retryAfterSeconds, code: failure.code)),
    };
  }

  /// A filter changed: the cards are asked again from the first page (the old ones stay on screen until the answer comes).
  Future<void> pick({String? country, String? product}) {
    _country = country ?? _country;
    _product = product ?? _product;
    return load();
  }

  /// The next page, added under the cards. A failure keeps the cards and says why.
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

/// «اسحب هلق»: asks the site to pull from the media buyer now. [note] is what it said, in words.
class HubPullState {
  const HubPullState({this.busy = false, this.note});

  final bool busy;
  final String? note;
}

final hubPullProvider = NotifierProvider.autoDispose<HubPullNotifier, HubPullState>(HubPullNotifier.new);

class HubPullNotifier extends Notifier<HubPullState> {
  @override
  HubPullState build() => const HubPullState();

  Future<void> pull(List<HubCountry> countries) async {
    if (state.busy) return;
    state = const HubPullState(busy: true);
    String note;
    try {
      final r = await sendDoor(ref.read, '/api/hub/pull', const <String, Object?>{});
      note = switch (r) {
        Ok(:final value) => hubPulledWord(value, countries),
        Err(:final failure) => hubFailureWord(failure),
      };
    } catch (_) {
      note = S.hubErrorsGeneric;
    }
    if (!ref.mounted) return;
    state = HubPullState(note: note);
    await ref.read(hubBankProvider.notifier).load(); // the copy has changed: read it again
  }
}

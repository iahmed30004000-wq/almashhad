import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../i18n/strings.g.dart';
import '../net/api_result.dart';

/// What a screen shows of one thing it reads from the server: the data it has (kept when a refresh fails, like the site's board), whether a call is
/// running, and the sentence of the last failure.
class Feed<T> {
  const Feed({this.data, this.loading = false, this.error});

  final T? data;
  final bool loading;
  final String? error;

  bool get hasData => data != null;
  bool get firstLoad => data == null && loading;
  bool get failedWithoutData => data == null && !loading && error != null;
}

/// One thing read from the server, loaded at the start and again on demand. A late answer of an older call never replaces a newer one.
abstract class FeedNotifier<T> extends Notifier<Feed<T>> {
  int _seq = 0;

  Future<ApiResult<T>> fetch();

  @override
  Feed<T> build() {
    unawaited(Future<void>.microtask(load));
    return const Feed(loading: true);
  }

  Future<void> load() async {
    final mine = ++_seq;
    state = Feed(data: state.data, loading: true, error: state.error);
    final ApiResult<T> r;
    try {
      r = await fetch();
    } catch (_) {
      if (ref.mounted && mine == _seq) state = Feed(data: state.data, error: S.phoneNetUnreadable);
      return;
    }
    if (!ref.mounted || mine != _seq) return;
    state = switch (r) {
      Ok(:final value) => Feed(data: value),
      Err(:final failure) => Feed(data: state.data, error: failure.message),
    };
  }
}

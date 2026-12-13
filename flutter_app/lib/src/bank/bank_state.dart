import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'bank_data.dart';

final bankProvider = NotifierProvider.autoDispose<BankNotifier, Feed<BankData>>(BankNotifier.new);

class PieceFilterNotifier extends Notifier<PieceFilter> {
  @override
  PieceFilter build() => const PieceFilter();

  void set(PieceFilter f) => state = f;
}

final pieceFilterProvider = NotifierProvider.autoDispose<PieceFilterNotifier, PieceFilter>(PieceFilterNotifier.new);

/// The list of pieces, read again whenever a filter changes.
class PiecesNotifier extends FeedNotifier<PiecesData> {
  @override
  Feed<PiecesData> build() {
    ref.listen(pieceFilterProvider, (previous, next) {
      // the old filter's pieces must not stand under the new filter's name: clear them, then read
      if (previous != next) {
        state = const Feed(loading: true);
        load();
      }
    });
    return super.build();
  }

  @override
  Future<ApiResult<PiecesData>> fetch() async {
    final r = await askDoor(ref.read, '/api/pieces', query: ref.read(pieceFilterProvider).query);
    return switch (r) {
      Ok(:final value) => Ok(PiecesData(
          pieces: listOf(value['pieces']).map(PieceView.fromJson).toList(),
          types: typesOf(value['types']),
          sources: mapOf(value['sources']).map((k, v) => MapEntry(k, v is String ? v : k)),
        )),
      Err(:final failure) => Err<PiecesData>(failure),
    };
  }
}

final piecesProvider = NotifierProvider.autoDispose<PiecesNotifier, Feed<PiecesData>>(PiecesNotifier.new);

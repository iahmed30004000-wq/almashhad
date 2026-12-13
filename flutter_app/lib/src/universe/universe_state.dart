import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../bank/bank_data.dart';
import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'universe_data.dart';

/// The pieces of one library (a product and a kind), newest first. Read when the library opens; a pull reads again.
class LibraryNotifier extends FeedNotifier<PiecesData> {
  LibraryNotifier(this.key);

  final ({String product, String type}) key;

  @override
  Future<ApiResult<PiecesData>> fetch() async {
    final r = await askDoor(ref.read, '/api/pieces', query: libraryQuery(key.product, key.type));
    return switch (r) {
      Ok(:final value) => Ok(PiecesData(
          // the counts leave out the pieces known to be unclean, and so does the library
          pieces: listOf(value['pieces']).map(PieceView.fromJson).where((p) => p.clean != false).toList(),
          types: typesOf(value['types']),
          sources: mapOf(value['sources']).map((k, v) => MapEntry(k, v is String ? v : k)),
        )),
      Err(:final failure) => Err<PiecesData>(failure),
    };
  }
}

final libraryProvider = NotifierProvider.autoDispose.family<LibraryNotifier, Feed<PiecesData>, ({String product, String type})>(LibraryNotifier.new);

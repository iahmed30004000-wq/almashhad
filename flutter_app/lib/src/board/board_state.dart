import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'board_data.dart';

final boardProvider = NotifierProvider<BoardNotifier, Feed<BoardData>>(BoardNotifier.new);

/// What can be done to a job that needs a hand (session-only doors of the site): put it back in the queue, close it by hand, cancel it.
enum JobAction { requeue, done, cancel }

/// Does [action] on the job [id]. Returns null when it worked (the board is read again), or the failure.
Future<ApiFailure?> actOnJob(Reader read, String id, JobAction action) async {
  final path = switch (action) {
    JobAction.requeue => '/api/jobs/$id/requeue',
    JobAction.done => '/api/jobs/$id/done',
    JobAction.cancel => '/api/jobs/$id/cancel',
  };
  final r = await sendDoor(read, path, const <String, Object?>{});
  switch (r) {
    case Ok():
      await read(boardProvider.notifier).load();
      return null;
    case Err(:final failure):
      return failure;
  }
}

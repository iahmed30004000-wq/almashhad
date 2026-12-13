import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'board_data.dart';

final boardProvider = NotifierProvider.autoDispose<BoardNotifier, Feed<BoardData>>(BoardNotifier.new);

/// What can be done to a job that needs a hand (session-only doors of the site): put it back in the queue, close it by hand, cancel it.
enum JobAction { requeue, done, cancel }

/// Does [action] on the job [id]. Returns null when it worked, or the failure. [read] must outlive the screen that asked (a container's), because the
/// card may be gone when the answer comes.
Future<ApiFailure?> actOnJob(Reader read, String id, JobAction action) async {
  final safe = Uri.encodeComponent(id);
  final path = switch (action) {
    JobAction.requeue => '/api/jobs/$safe/requeue',
    JobAction.done => '/api/jobs/$safe/done',
    JobAction.cancel => '/api/jobs/$safe/cancel',
  };
  final r = await sendDoor(read, path, const <String, Object?>{});
  // like the site: the board is read again after every answer except a 401 (then the app is on its way to sign-in)
  if (!(r is Err<Map<String, dynamic>> && r.failure.signedOut)) {
    await read(boardProvider.notifier).load();
  }
  return switch (r) { Ok() => null, Err(:final failure) => failure };
}

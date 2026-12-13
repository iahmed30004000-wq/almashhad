import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import '../ui/format.dart';

/// One job of the work board, as the server sends it (`GET /api/jobs`). Reads defensively: a missing field is null, never a crash.
class JobView {
  const JobView({
    required this.id,
    required this.label,
    required this.status,
    this.role,
    this.ref,
    this.attempts = 0,
    this.progress,
    this.handKind,
    this.handReason,
    this.putAt,
    this.takenAt,
    this.heartbeatAt,
    this.finishedAt,
    this.driveUrl,
    this.result,
  });

  factory JobView.fromJson(Map<String, dynamic> j) => JobView(
        id: strOf(j['id']) ?? '',
        label: strOf(j['label']) ?? strOf(j['type']) ?? '',
        status: strOf(j['status']) ?? '',
        role: strOf(j['role']),
        ref: strOf(j['ref']),
        attempts: intOf(j['attempts']),
        progress: strOf(j['progress']),
        handKind: strOf(j['handKind']),
        handReason: strOf(j['handReason']),
        putAt: timeOf(j['putAt']),
        takenAt: timeOf(j['takenAt']),
        heartbeatAt: timeOf(j['heartbeatAt']),
        finishedAt: timeOf(j['finishedAt']),
        driveUrl: strOf(j['driveUrl']),
        result: strOf(j['result']),
      );

  final String id;
  final String label;
  final String status;
  final String? role;
  final String? ref;
  final int attempts;
  final String? progress;
  final String? handKind;
  final String? handReason;
  final DateTime? putAt;
  final DateTime? takenAt;
  final DateTime? heartbeatAt;
  final DateTime? finishedAt;
  final String? driveUrl;
  final String? result;

  bool get stuck => handKind == 'stuck';
}

/// The four numbers on top of the board (`GET /api/jobs/summary`; «done» is the last 24 hours).
class JobCounts {
  const JobCounts({this.queued = 0, this.running = 0, this.needsHand = 0, this.done = 0});

  factory JobCounts.fromJson(Map<String, dynamic> j) =>
      JobCounts(queued: intOf(j['queued']), running: intOf(j['running']), needsHand: intOf(j['needs_hand']), done: intOf(j['done']));

  final int queued;
  final int running;
  final int needsHand;
  final int done;
}

class BoardData {
  const BoardData({required this.counts, required this.hand, required this.recent});

  final JobCounts counts;
  final List<JobView> hand;
  final List<JobView> recent;
}

/// How many of each the phone asks for: the site's own numbers (30 and 10).
const int handLimit = 30;
const int recentLimit = 10;

/// The board's three reads, together; one failing fails the round and the screen keeps what it had (the site's rule).
class BoardNotifier extends FeedNotifier<BoardData> {
  @override
  Future<ApiResult<BoardData>> fetch() async {
    final results = await Future.wait([
      askDoor(ref.read, '/api/jobs/summary'),
      askDoor(ref.read, '/api/jobs', query: {'status': 'needs_hand', 'limit': '$handLimit'}),
      askDoor(ref.read, '/api/jobs', query: {'limit': '$recentLimit'}),
    ]);
    for (final r in results) {
      if (r is Err<Map<String, dynamic>>) return Err<BoardData>(r.failure);
    }
    final summary = (results[0] as Ok<Map<String, dynamic>>).value;
    final hand = (results[1] as Ok<Map<String, dynamic>>).value;
    final recent = (results[2] as Ok<Map<String, dynamic>>).value;
    return Ok(BoardData(
      counts: JobCounts.fromJson(mapOf(summary['summary'])),
      // a job without an id cannot be acted on or opened: it is left out
      hand: listOf(hand['jobs']).map(JobView.fromJson).where((j) => j.id.isNotEmpty).toList(),
      recent: listOf(recent['jobs']).map(JobView.fromJson).where((j) => j.id.isNotEmpty).toList(),
    ));
  }
}

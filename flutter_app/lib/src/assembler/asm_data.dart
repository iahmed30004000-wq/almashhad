import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import '../ui/format.dart';

/// A video card: its number (`V001`), its series, where it stands. `GET /api/pieces/combos`.
class ComboCard {
  const ComboCard({required this.id, required this.code, required this.batch, required this.state, required this.score});

  factory ComboCard.fromJson(Map<String, dynamic> j) => ComboCard(
        id: strOf(j['id']) ?? '',
        code: strOf(j['code']) ?? '',
        batch: intOf(j['batch']),
        state: strOf(j['state']) ?? '',
        score: intOf(j['score']),
      );

  final String id;
  final String code;
  final int batch;

  /// planned · queued · review · done · golden · closed (· canceled, which the list door hides).
  final String state;
  final int score;
}

class LimitingType {
  const LimitingType({required this.label, required this.have});

  final String label;
  final int have;
}

/// The three counts of the planner (`GET /api/pieces/combos/counts`): numbers beyond the safe integer range come as decimal strings, and stay strings.
class AsmCounts {
  const AsmCounts({required this.all, required this.meaningful, required this.noRepeat, required this.limiting});

  factory AsmCounts.fromJson(Map<String, dynamic> j) => AsmCounts(
        all: strOf(j['all']) ?? '0',
        meaningful: strOf(j['meaningful']) ?? '0',
        noRepeat: strOf(j['noRepeat']) ?? '0',
        limiting: listOf(j['limiting']).map((l) => LimitingType(label: strOf(l['label']) ?? strOf(l['type']) ?? '', have: intOf(l['have']))).toList(),
      );

  final String all;
  final String meaningful;
  final String noRepeat;
  final List<LimitingType> limiting;
}

class AsmData {
  const AsmData({required this.counts, required this.cards});

  final AsmCounts counts;
  final List<ComboCard> cards;
}

/// How many cards the phone asks for: the site's own number.
const int cardLimit = 60; // تقني: the site's own number for the newest videos

/// The counts and the cards of one product, read together. One failing fails the round and the screen keeps what it had.
class AsmNotifier extends FeedNotifier<AsmData> {
  AsmNotifier(this.product);

  final String product;

  @override
  Future<ApiResult<AsmData>> fetch() async {
    final results = await Future.wait([
      askDoor(ref.read, '/api/pieces/combos/counts', query: {'product': product}),
      askDoor(ref.read, '/api/pieces/combos', query: {'product': product, 'state': 'live', 'newest': '1', 'limit': '$cardLimit'}),
    ]);
    for (final r in results) {
      if (r is Err<Map<String, dynamic>>) return Err<AsmData>(r.failure);
    }
    final counts = (results[0] as Ok<Map<String, dynamic>>).value;
    final cards = (results[1] as Ok<Map<String, dynamic>>).value;
    return Ok(AsmData(
      counts: AsmCounts.fromJson(counts),
      cards: listOf(cards['combos']).map(ComboCard.fromJson).where((c) => c.id.isNotEmpty).toList(),
    ));
  }
}

/// One piece on a video's path.
class PathPiece {
  const PathPiece({required this.pos, required this.code, required this.label, required this.sourceLabel, this.name});

  factory PathPiece.fromJson(Map<String, dynamic> j) => PathPiece(
        pos: intOf(j['pos']),
        code: strOf(j['code']) ?? '',
        label: strOf(j['label']) ?? strOf(j['type']) ?? '',
        sourceLabel: strOf(j['sourceLabel']) ?? strOf(j['source']) ?? '',
        name: strOf(j['name']),
      );

  final int pos;
  final String code;
  final String label;
  final String sourceLabel;
  final String? name;
}

/// A video with its path (`GET /api/pieces/combos/:id`).
class ComboDetail {
  const ComboDetail({required this.card, required this.pieces, this.verdictAt});

  factory ComboDetail.fromJson(Map<String, dynamic> j) => ComboDetail(
        card: ComboCard.fromJson(j),
        pieces: listOf(j['pieces']).map(PathPiece.fromJson).toList()..sort((a, b) => a.pos.compareTo(b.pos)),
        verdictAt: timeOf(j['verdictAt']),
      );

  final ComboCard card;
  final List<PathPiece> pieces;
  final DateTime? verdictAt;
}

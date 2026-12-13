import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import '../ui/format.dart';

/// A kind of piece (hook, clip, ending…) as the server names it: the Arabic label comes from the server, never from the app.
class PieceType {
  const PieceType({required this.key, required this.label, required this.sources, required this.raw});

  final String key;
  final String label;
  final List<String> sources;
  final bool raw;
}

class SummaryRow {
  const SummaryRow({required this.product, required this.type, required this.source, required this.n});

  final String? product;
  final String type;
  final String source;
  final int n;
}

/// «الجاهز»: what the bank holds, by kind and source (`GET /api/pieces/summary`, ready and clean pieces only).
class BankSummary {
  const BankSummary({required this.rows, required this.types, required this.sources});

  factory BankSummary.fromJson(Map<String, dynamic> j) => BankSummary(
        rows: listOf(j['summary'])
            .map((r) => SummaryRow(product: strOf(r['product']), type: strOf(r['type']) ?? '', source: strOf(r['source']) ?? '', n: intOf(r['n'])))
            .toList(),
        types: typesOf(j['types']),
        sources: mapOf(j['sources']).map((k, v) => MapEntry(k, v is String ? v : k)),
      );

  final List<SummaryRow> rows;
  final List<PieceType> types;

  /// `real`, `ai`, `own` → their Arabic names.
  final Map<String, String> sources;

  int count(String type, String source) => rows.where((r) => r.type == type && r.source == source).fold(0, (a, r) => a + r.n);
  int get total => rows.fold(0, (a, r) => a + r.n);
}

List<PieceType> typesOf(Object? v) => mapOf(v)
    .entries
    .map((e) {
      final t = mapOf(e.value);
      return PieceType(
        key: e.key,
        label: strOf(t['label']) ?? e.key,
        sources: (t['sources'] is List ? (t['sources'] as List).whereType<String>().toList() : <String>[]),
        raw: boolOf(t['raw']),
      );
    })
    .toList();

/// One row of the gap table: what a video of this product needs of one kind, what the bank has, what is missing.
class GapRow {
  const GapRow({
    required this.type,
    required this.label,
    required this.need,
    required this.haveReal,
    required this.missingReal,
    required this.haveAi,
    required this.missingAi,
    required this.pendingAi,
  });

  factory GapRow.fromJson(Map<String, dynamic> j) => GapRow(
        type: strOf(j['type']) ?? '',
        label: strOf(j['label']) ?? strOf(j['type']) ?? '',
        need: intOf(j['need']),
        haveReal: intOf(j['haveReal']),
        missingReal: intOf(j['missingReal']),
        haveAi: intOf(j['haveAi']),
        missingAi: intOf(j['missingAi']),
        pendingAi: intOf(j['pendingAi']),
      );

  final String type;
  final String label;
  final int need;
  final int haveReal;
  final int missingReal;
  final int haveAi;
  final int missingAi;
  final int pendingAi;
}

class GapProduct {
  const GapProduct({required this.code, required this.name, required this.rows, required this.action, required this.combos});

  factory GapProduct.fromJson(Map<String, dynamic> j) => GapProduct(
        code: strOf(j['product']) ?? '',
        name: strOf(j['name']),
        rows: listOf(j['types']).map(GapRow.fromJson).toList(),
        action: strOf(j['action']) ?? 'ok',
        combos: mapOf(j['combos']).map((k, v) => MapEntry(k, intOf(v))),
      );

  final String code;
  final String? name;
  final List<GapRow> rows;

  /// `ok` · `queue_flow` · `pause_flow` — the site's hint about the real/AI mix.
  final String action;
  final Map<String, int> combos;

  String get title => name == null ? code : '$code · $name';
}

class GapSettings {
  const GapSettings({this.targetVideos, this.aiSharePct});

  final int? targetVideos;
  final int? aiSharePct;
}

class BankData {
  const BankData({required this.summary, required this.products, required this.settings, required this.truncated, this.gapOk = true});

  final BankSummary summary;
  final List<GapProduct> products;
  final GapSettings settings;
  final bool truncated;

  /// false when the gap door failed: the product list is then missing, not empty.
  final bool gapOk;

  /// `code · name` for a product code (or «عام» for none) wherever the bank names one.
  String? nameOf(String code) {
    for (final p in products) {
      if (p.code == code) return p.title;
    }
    return null;
  }
}

class BankNotifier extends FeedNotifier<BankData> {
  @override
  Future<ApiResult<BankData>> fetch() async {
    final results = await Future.wait([askDoor(ref.read, '/api/pieces/summary'), askDoor(ref.read, '/api/pieces/gap')]);
    // the summary is the bank; the gap is a second view of it: a gap that fails (a missing right, say) leaves the bank readable
    if (results[0] is Err<Map<String, dynamic>>) return Err<BankData>((results[0] as Err<Map<String, dynamic>>).failure);
    if (results[1] is Err<Map<String, dynamic>> && (results[1] as Err<Map<String, dynamic>>).failure.signedOut) return Err<BankData>((results[1] as Err<Map<String, dynamic>>).failure);
    final summary = (results[0] as Ok<Map<String, dynamic>>).value;
    final gap = results[1] is Ok<Map<String, dynamic>> ? (results[1] as Ok<Map<String, dynamic>>).value : const <String, dynamic>{};
    final settings = mapOf(gap['settings']);
    return Ok(BankData(
      summary: BankSummary.fromJson(summary),
      products: listOf(gap['products']).map(GapProduct.fromJson).toList(),
      settings: GapSettings(targetVideos: settings['targetVideos'] == null ? null : intOf(settings['targetVideos']), aiSharePct: settings['aiSharePct'] == null ? null : intOf(settings['aiSharePct'])),
      truncated: boolOf(gap['truncated']),
      gapOk: results[1] is Ok<Map<String, dynamic>>,
    ));
  }
}

/// One piece of the bank, as the list door sends it (`GET /api/pieces`; the spoken text is never sent).
class PieceView {
  const PieceView({
    required this.id,
    required this.code,
    required this.label,
    required this.type,
    required this.source,
    required this.state,
    this.product,
    this.name,
    this.description,
    this.shotDesc,
    this.durationMs,
    this.uses = 0,
    this.clean,
    this.driveUrl,
    this.createdAt,
  });

  factory PieceView.fromJson(Map<String, dynamic> j) => PieceView(
        id: strOf(j['id']) ?? '',
        code: strOf(j['code']) ?? '',
        label: strOf(j['label']) ?? strOf(j['type']) ?? '',
        type: strOf(j['type']) ?? '',
        source: strOf(j['source']) ?? '',
        state: strOf(j['state']) ?? 'ready',
        product: strOf(j['product']),
        name: strOf(j['name']),
        description: strOf(j['description']),
        shotDesc: strOf(j['shotDesc']),
        durationMs: j['durationMs'] == null ? null : intOf(j['durationMs']),
        uses: intOf(j['uses']),
        clean: j['clean'] is bool ? j['clean'] as bool : null,
        driveUrl: strOf(j['driveUrl']),
        createdAt: timeOf(j['createdAt']),
      );

  final String id;
  final String code;
  final String label;
  final String type;
  final String source;
  final String state;
  final String? product;
  final String? name;
  final String? description;
  final String? shotDesc;
  final int? durationMs;
  final int uses;
  final bool? clean;
  final String? driveUrl;
  final DateTime? createdAt;
}

class PiecesData {
  const PiecesData({required this.pieces, required this.types, required this.sources});

  final List<PieceView> pieces;
  final List<PieceType> types;
  final Map<String, String> sources;
}

/// The three filters of the list; null = all. The product `_general` is «عام» (the door's own word for it).
class PieceFilter {
  const PieceFilter({this.product, this.type, this.source});

  final String? product;
  final String? type;
  final String? source;

  @override
  bool operator ==(Object other) => other is PieceFilter && other.product == product && other.type == type && other.source == source;

  @override
  int get hashCode => Object.hash(product, type, source);

  PieceFilter copyWith({String? product, String? type, String? source, bool clearProduct = false, bool clearType = false, bool clearSource = false}) =>
      PieceFilter(product: clearProduct ? null : (product ?? this.product), type: clearType ? null : (type ?? this.type), source: clearSource ? null : (source ?? this.source));

  Map<String, String> get query => {'limit': '$pieceLimit', 'product': ?product, 'type': ?type, 'source': ?source};
}

/// The door's own limit is 200; the phone asks for fewer, newest first.
const int pieceLimit = 60; // تقني: عدد ما بنطلبه من القطع بالمرة؛ الأحدث أول والباقي بالفلاتر

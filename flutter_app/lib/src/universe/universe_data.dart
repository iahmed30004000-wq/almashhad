import '../bank/bank_data.dart';
import '../catalog/catalog_data.dart';

/// The door's own word for «what belongs to no product» (the «عام» cluster).
const String generalCode = '_general';

/// The library of a cluster that holds its reference links, and the one that holds its videos. Their keys cannot be a piece kind's key.
const String linksLibrary = '_links';
const String videosLibrary = '_videos';

/// A product cluster: how much of each thing it holds. Built from what the bank, the gap and the catalog already read, so the universe needs no door of its own.
/// A number is null when the read behind it failed or has not come yet: the screen then says «—», never a believable 0.
class ClusterView {
  const ClusterView({required this.code, required this.title, required this.pieces, required this.links, required this.videos, this.active = true});

  final String code;
  final String title;

  /// Ready and clean pieces (what `GET /api/pieces/summary` counts).
  final int? pieces;

  /// Among the newest links the catalog read (see `CatalogData.maybeMore`).
  final int? links;

  /// The product's videos by any state but canceled (`combos` of `GET /api/pieces/gap`); null for «عام», which has none.
  final int? videos;
  final bool active;

  bool get isGeneral => code == generalCode;
}

/// A product's videos by any state but canceled.
int videosOf(GapProduct g) => g.combos.entries.where((e) => e.key != 'canceled').fold(0, (a, e) => a + e.value);

/// The links of a cluster among the newest ones read; «عام» is the links of no product.
int linksCountOf(CatalogData catalog, String code) => code == generalCode ? catalog.links.where((l) => l.productCode == null).length : catalog.linksOf(code).length;

/// The clusters, in the order of the catalog, then any product only the bank knows (the gap, then the summary), then «عام» last.
List<ClusterView> clustersOf({required BankData? bank, required CatalogData? catalog, required String generalWord}) {
  final out = <ClusterView>[];
  final seen = <String>{};
  int? piecesOf(String? product) => bank?.summary.rows.where((r) => r.product == product).fold<int>(0, (a, r) => a + r.n);
  int? linksOf(String code) => catalog == null ? null : linksCountOf(catalog, code);
  GapProduct? gapOf(String code) {
    for (final g in bank?.products ?? const <GapProduct>[]) {
      if (g.code == code) return g;
    }
    return null;
  }

  int? videosFor(String code) {
    if (bank == null || !bank.gapOk) return null;
    final g = gapOf(code);
    return g == null ? 0 : videosOf(g);
  }

  for (final p in catalog?.products ?? const <ProductView>[]) {
    seen.add(p.code);
    out.add(ClusterView(code: p.code, title: p.title, pieces: piecesOf(p.code), links: linksOf(p.code), videos: videosFor(p.code), active: p.active));
  }
  for (final g in bank?.products ?? const <GapProduct>[]) {
    if (seen.add(g.code)) out.add(ClusterView(code: g.code, title: g.title, pieces: piecesOf(g.code), links: linksOf(g.code), videos: videosFor(g.code)));
  }
  for (final r in bank?.summary.rows ?? const <SummaryRow>[]) {
    final code = r.product;
    if (code != null && seen.add(code)) out.add(ClusterView(code: code, title: code, pieces: piecesOf(code), links: linksOf(code), videos: videosFor(code)));
  }
  out.add(ClusterView(code: generalCode, title: generalWord, pieces: piecesOf(null), links: linksOf(generalCode), videos: null));
  return out;
}

/// One library of a cluster: a kind of piece, with how many are ready and from which source.
class LibraryView {
  const LibraryView({required this.key, required this.label, required this.total, required this.bySource});

  final String key;
  final String label;
  final int total;
  final Map<String, int> bySource;
}

/// The kinds of piece the server names, with the cluster's ready count of each (the kinds with none are still libraries: they are empty, not missing).
List<LibraryView> librariesOf(BankData bank, String product) {
  final rows = bank.summary.rows.where((r) => (product == generalCode ? r.product == null : r.product == product));
  return [
    for (final t in bank.summary.types)
      () {
        final mine = rows.where((r) => r.type == t.key);
        final by = <String, int>{};
        for (final r in mine) {
          by[r.source] = (by[r.source] ?? 0) + r.n;
        }
        return LibraryView(key: t.key, label: t.label, total: by.values.fold(0, (a, n) => a + n), bySource: by);
      }(),
  ];
}

/// The query of a library's pieces: the product (or `_general`) and the kind, ready ones only (what the counts count; a retired piece is not in the library).
Map<String, String> libraryQuery(String product, String type) => {'limit': '$pieceLimit', 'product': product, 'type': type, 'state': 'ready'};

/// The name of a cluster: «عام», the catalog's title, the bank's name, or the code itself.
String clusterTitle(String code, BankData? bank, CatalogData? catalog, String generalWord) {
  if (code == generalCode) return generalWord;
  for (final p in catalog?.products ?? const <ProductView>[]) {
    if (p.code == code) return p.title;
  }
  return bank?.nameOf(code) ?? code;
}

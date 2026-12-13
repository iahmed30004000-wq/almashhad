import '../bank/bank_data.dart';
import '../catalog/catalog_data.dart';

/// The door's own word for «what belongs to no product» (the «عام» cluster).
const String generalCode = '_general';

/// The library of a cluster that holds its reference links, and the one that holds its videos. Their keys cannot be a piece kind's key.
const String linksLibrary = '_links';
const String videosLibrary = '_videos';

/// A product cluster: how much of each thing it holds. Built from what the bank, the gap and the catalog already read, so the universe needs no door of its own.
class ClusterView {
  const ClusterView({required this.code, required this.title, required this.pieces, required this.links, required this.videos, this.active = true});

  final String code;
  final String title;

  /// Ready and clean pieces (what `GET /api/pieces/summary` counts).
  final int pieces;
  final int links;

  /// The product's videos by any state but canceled (`combos` of `GET /api/pieces/gap`).
  final int videos;
  final bool active;

  bool get isGeneral => code == generalCode;
}

int _videosOf(GapProduct? g) => g == null ? 0 : g.combos.entries.where((e) => e.key != 'canceled').fold(0, (a, e) => a + e.value);

/// The clusters, in the order of the catalog, then any product only the bank knows, then «عام» last.
List<ClusterView> clustersOf({required BankData? bank, required CatalogData? catalog, required String generalWord}) {
  final out = <ClusterView>[];
  final seen = <String>{};
  int piecesOf(String? product) => bank?.summary.rows.where((r) => r.product == product).fold<int>(0, (a, r) => a + r.n) ?? 0;
  GapProduct? gapOf(String code) {
    for (final g in bank?.products ?? const <GapProduct>[]) {
      if (g.code == code) return g;
    }
    return null;
  }

  for (final p in catalog?.products ?? const <ProductView>[]) {
    seen.add(p.code);
    out.add(ClusterView(code: p.code, title: p.title, pieces: piecesOf(p.code), links: catalog?.linksOf(p.code).length ?? 0, videos: _videosOf(gapOf(p.code)), active: p.active));
  }
  for (final g in bank?.products ?? const <GapProduct>[]) {
    if (seen.add(g.code)) out.add(ClusterView(code: g.code, title: g.title, pieces: piecesOf(g.code), links: catalog?.linksOf(g.code).length ?? 0, videos: _videosOf(g)));
  }
  out.add(ClusterView(
    code: generalCode,
    title: generalWord,
    pieces: piecesOf(null),
    links: catalog?.links.where((l) => l.productCode == null).length ?? 0,
    videos: 0,
  ));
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

/// The query of a library's pieces: the product (or `_general`) and the kind.
Map<String, String> libraryQuery(String product, String type) => {'limit': '$pieceLimit', 'product': product, 'type': type};

/// The number a route carries is the code as the server wrote it.
String clusterTitle(String code, BankData? bank, CatalogData? catalog, String generalWord) {
  if (code == generalCode) return generalWord;
  for (final p in catalog?.products ?? const <ProductView>[]) {
    if (p.code == code) return p.title;
  }
  return bank?.nameOf(code) ?? code;
}

import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import '../ui/format.dart';

/// How many of the newest links the phone reads (the server's default is 50, its top 500). تقني: the same order of size the site's list shows.
const int linkLimit = 200;

/// A product of the catalog (`GET /api/products`).
class ProductView {
  const ProductView({required this.code, required this.name, required this.active});

  factory ProductView.fromJson(Map<String, dynamic> j) => ProductView(code: strOf(j['code']) ?? '', name: strOf(j['name']) ?? '', active: j['active'] != false);

  final String code;
  final String name;
  final bool active;

  /// `code · name`, the way the board names a product.
  String get title => name.isEmpty ? code : '$code · $name';
}

/// A reference link (`GET /api/links`). It has no download state of its own: that comes from the downloads door, joined by [code].
class LinkView {
  const LinkView({required this.code, required this.platform, required this.url, this.productCode, this.account, this.foundBy, this.createdAt});

  factory LinkView.fromJson(Map<String, dynamic> j) => LinkView(
        code: strOf(j['code']) ?? '',
        platform: strOf(j['platform']) ?? '',
        url: strOf(j['canonicalUrl']) ?? '',
        productCode: strOf(j['productCode']),
        account: strOf(j['account']),
        foundBy: strOf(j['foundBy']),
        createdAt: timeOf(j['createdAt']),
      );

  final String code;
  final String platform;
  final String url;
  final String? productCode;
  final String? account;
  final String? foundBy;
  final DateTime? createdAt;
}

/// The latest download of one link (`GET /api/jobs/downloads`).
class DownloadView {
  const DownloadView({required this.link, required this.state, this.reason, this.attempts = 0, this.at});

  factory DownloadView.fromJson(Map<String, dynamic> j) =>
      DownloadView(link: strOf(j['link']) ?? '', state: strOf(j['state']) ?? '', reason: strOf(j['reason']), attempts: intOf(j['attempts']), at: timeOf(j['at']));

  final String link;
  final String state;
  final String? reason;
  final int attempts;
  final DateTime? at;

  bool get notDownloaded => state == 'failed' || state == 'stuck' || state == 'canceled';
}

/// The order the site writes the download states in.
const List<String> downloadStates = ['queued', 'running', 'done', 'failed', 'stuck', 'canceled'];

class CatalogData {
  const CatalogData({required this.products, required this.links, required this.downloads, required this.downloadsOk});

  final List<ProductView> products;
  final List<LinkView> links;

  /// By link code.
  final Map<String, DownloadView> downloads;

  /// false when the downloads door failed (a missing right, say): the links stay readable, without a state.
  final bool downloadsOk;

  bool get maybeMore => links.length >= linkLimit;

  DownloadView? downloadOf(String code) => downloads[code];

  List<LinkView> linksOf(String productCode) => links.where((l) => l.productCode == productCode).toList();
}

/// [known] is the product list of the last full read: the 15 s round asks for the links and their downloads only (products hardly move).
Future<ApiResult<CatalogData>> fetchCatalog(Reader read, {List<ProductView>? known}) async {
  final results = await Future.wait([
    if (known == null) askDoor(read, '/api/products') else Future.value(const Ok<Map<String, dynamic>>(<String, dynamic>{})),
    askDoor(read, '/api/links', query: {'limit': '$linkLimit'}),
    // the same cut as the links: the server puts the ones that did not download first, and the counts come from its database
    askDoor(read, '/api/jobs/downloads', query: {'limit': '$linkLimit'}),
  ]);
  // products and links are the catalog; the download state is an addition: a refusal there (a 401 is the exception, it ends the session) leaves them readable
  for (final i in [0, 1]) {
    final r = results[i];
    if (r is Err<Map<String, dynamic>>) return Err<CatalogData>(r.failure);
  }
  final d = results[2];
  // only a refusal (a missing right) is tolerated; a slow line or a server fault is a failed refresh: the old data stays under the stale line
  if (d is Err<Map<String, dynamic>> && d.failure.kind != FailureKind.forbidden) return Err<CatalogData>(d.failure);
  final products = (results[0] as Ok<Map<String, dynamic>>).value;
  final links = (results[1] as Ok<Map<String, dynamic>>).value;
  final dl = d is Ok<Map<String, dynamic>> ? d.value : const <String, dynamic>{};
  final downloads = <String, DownloadView>{};
  for (final j in [...listOf(dl['links']), ...listOf(dl['notDownloaded'])]) {
    final v = DownloadView.fromJson(j);
    if (v.link.isNotEmpty) downloads[v.link] = v;
  }
  return Ok(CatalogData(
    products: known ?? listOf(products['products']).map(ProductView.fromJson).where((p) => p.code.isNotEmpty).toList(),
    links: listOf(links['links']).map(LinkView.fromJson).where((l) => l.code.isNotEmpty).toList(),
    downloads: downloads,
    downloadsOk: d is Ok<Map<String, dynamic>>,
  ));
}

class CatalogNotifier extends FeedNotifier<CatalogData> {
  bool _light = false;

  /// The 15 s round: links and downloads again, products kept. A pull (or the first read) asks for everything.
  Future<void> loadLight() {
    _light = state.data != null;
    return load();
  }

  @override
  Future<ApiResult<CatalogData>> fetch() {
    final known = _light ? state.data?.products : null;
    _light = false;
    return fetchCatalog(ref.read, known: known);
  }
}

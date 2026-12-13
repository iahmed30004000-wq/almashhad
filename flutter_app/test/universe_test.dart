import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/bank/bank_data.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:mashhad/src/shell/router.dart';
import 'package:mashhad/src/universe/clusters_tab.dart';
import 'package:mashhad/src/universe/universe_data.dart';
import 'package:mashhad/src/universe/universe_state.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

Map<String, dynamic> piece(String id, int n, {String type = 'hook_related', String source = 'real', String? product = 'P1', String? name}) => {
      'id': id,
      'code': 'P$n',
      'type': type,
      'label': type == 'hook_related' ? 'هوك مرتبط بالمنتج' : 'نهاية',
      'source': source,
      'state': 'ready',
      'product': product,
      'name': name,
      'clean': true,
      'uses': 0,
    };

const types = {
  'hook_related': {'label': 'هوك مرتبط بالمنتج', 'sources': ['real', 'ai'], 'raw': false},
  'ending': {'label': 'نهاية', 'sources': ['ai'], 'raw': false},
};
const sources = {'real': 'منزّلة من النت', 'ai': 'مصنوعة بالذكاء', 'own': 'تصويرنا'};

FakeApi universeApi() => FakeApi()
  ..doors['/api/products'] = {
    'products': [
      {'code': 'P1', 'name': 'منتج تجريبي', 'kind': 'exact', 'active': true},
      {'code': 'P2', 'name': 'منتج فاضي', 'kind': 'fit', 'active': true},
    ],
  }
  ..doors['/api/links?limit=200'] = {
    'links': [
      {'code': 'L1', 'platform': 'tiktok', 'canonicalUrl': 'https://example.test/1', 'productCode': 'P1', 'createdAt': '2026-12-13T07:00:00.000Z'},
      {'code': 'L2', 'platform': 'tiktok', 'canonicalUrl': 'https://example.test/2', 'productCode': null, 'createdAt': '2026-12-13T07:00:00.000Z'},
    ],
  }
  ..doors['/api/jobs/downloads?limit=200'] = {
    'counts': <String, Object>{},
    'notDownloaded': <Object>[],
    'links': [{'link': 'L1', 'state': 'done', 'attempts': 1, 'at': '2026-12-13T07:30:00.000Z'}],
  }
  ..doors['/api/pieces/summary'] = {
    'summary': [
      {'product': 'P1', 'type': 'hook_related', 'source': 'real', 'n': 3},
      {'product': 'P1', 'type': 'hook_related', 'source': 'ai', 'n': 1},
      {'product': 'P1', 'type': 'ending', 'source': 'ai', 'n': 2},
      {'product': null, 'type': 'ending', 'source': 'ai', 'n': 5},
    ],
    'types': types,
    'sources': sources,
  }
  ..doors['/api/pieces/gap'] = {
    'settings': {'targetVideos': 20, 'aiSharePct': 25},
    'products': [
      {'product': 'P1', 'name': 'منتج تجريبي', 'action': 'ok', 'combos': {'planned': 2, 'review': 1, 'canceled': 9}, 'types': <Object>[], 'totals': {}},
      {'product': 'P2', 'name': 'منتج فاضي', 'action': 'ok', 'combos': <String, Object>{}, 'types': <Object>[], 'totals': {}},
    ],
  }
  ..doors['/api/pieces?limit=60&product=P1&state=ready&type=hook_related'] = {
    'pieces': [piece('a', 1, name: 'هوك الصبح'), piece('b', 2, source: 'ai')],
    'types': types,
    'sources': sources,
  };

Future<void> openUniverse(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2600);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
}

Future<void> openCluster(WidgetTester tester, FakeApi api, String title) async {
  await openUniverse(tester, api);
  await tester.tap(find.text(title));
  await tester.pumpAndSettle();
}

void main() {
  test('the clusters and libraries come out of what the bank and the catalog already read', () {
    final bank = BankData(
      summary: BankSummary.fromJson({
        'summary': [
          {'product': 'P1', 'type': 'ending', 'source': 'ai', 'n': 2},
          {'product': 'P1', 'type': 'ending', 'source': 'real', 'n': 1},
          {'product': null, 'type': 'ending', 'source': 'ai', 'n': 7},
        ],
        'types': types,
        'sources': sources,
      }),
      products: [GapProduct.fromJson({'product': 'P9', 'combos': {'done': 2, 'canceled': 5}})],
      settings: const GapSettings(),
      truncated: false,
    );
    final clusters = clustersOf(bank: bank, catalog: null, generalWord: 'عام');
    expect(clusters.map((c) => c.code), ['P9', 'P1', generalCode], reason: 'a product only the bank knows (the gap, then the summary) still gets a cluster; «عام» is last');
    expect(clusters.first.videos, 2, reason: 'a canceled video is not counted');
    expect(clusters.last.pieces, 7);
    expect(clusters.last.links, isNull, reason: 'no catalog yet: the number is unknown, not 0');
    expect(clustersOf(bank: null, catalog: null, generalWord: 'عام').single.pieces, isNull);
    final p1 = librariesOf(bank, 'P1');
    expect(p1.map((l) => l.key), ['hook_related', 'ending'], reason: 'every kind the server names is a library, even an empty one');
    expect(p1.last.total, 3);
    expect(p1.last.bySource, {'ai': 2, 'real': 1});
    expect(librariesOf(bank, generalCode).last.total, 7);
    expect(libraryQuery('_general', 'ending'), {'limit': '60', 'product': '_general', 'type': 'ending', 'state': 'ready'}, reason: 'ready pieces only, like the counts');
  });

  testWidgets('the universe: a cluster per product and «عام», each with what it holds', (tester) async {
    await openUniverse(tester, universeApi());
    expect(find.text('P1 · منتج تجريبي'), findsOneWidget);
    expect(find.text('6 ${S.phoneUniversePieces}'), findsOneWidget, reason: 'P1 has 3 + 1 + 2 ready pieces');
    expect(find.text('1 ${S.phoneCatalogLinksOf}'), findsNWidgets(2), reason: 'P1 has L1; «عام» has L2');
    expect(find.text('3 ${S.phoneUniverseVideos}'), findsOneWidget, reason: 'planned 2 + review 1; the canceled ones are not videos');
    expect(find.text('P2 · منتج فاضي'), findsOneWidget);
    expect(find.text(S.general), findsOneWidget);
    expect(find.text('5 ${S.phoneUniversePieces}'), findsOneWidget, reason: '«عام»: the pieces of no product');
  });

  testWidgets('a cluster opens on its libraries with the breadcrumb: kinds, links, videos', (tester) async {
    await openCluster(tester, universeApi(), 'P1 · منتج تجريبي');
    expect(find.text('${S.phoneTabsUniverse} ${S.phoneUniverseCrumb} P1 · منتج تجريبي'), findsOneWidget);
    expect(find.text('هوك مرتبط بالمنتج'), findsOneWidget);
    expect(find.text('نهاية'), findsOneWidget);
    expect(find.text('${sources['real']} 3'), findsOneWidget);
    expect(find.text(S.phoneCatalogTabsLinks), findsOneWidget);
    expect(find.text(S.boardAssemblerCardsTitle), findsOneWidget);
  });

  testWidgets('a library lists its pieces and a piece opens (the neuron); back returns up the path', (tester) async {
    await openCluster(tester, universeApi(), 'P1 · منتج تجريبي');
    await tester.tap(find.text('هوك مرتبط بالمنتج'));
    await tester.pumpAndSettle();
    expect(find.text('${S.phoneTabsUniverse} ${S.phoneUniverseCrumb} P1 · منتج تجريبي ${S.phoneUniverseCrumb} هوك مرتبط بالمنتج'), findsOneWidget);
    expect(find.text('P1'), findsOneWidget);
    expect(find.text('هوك الصبح'), findsOneWidget);
    await tester.tap(find.text('هوك الصبح'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneBankPieceCode), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.arrow_back));
    await tester.pumpAndSettle();
    expect(find.text('${S.phoneTabsUniverse} ${S.phoneUniverseCrumb} P1 · منتج تجريبي'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.arrow_back));
    await tester.pumpAndSettle();
    expect(find.text('P2 · منتج فاضي'), findsOneWidget);
  });

  testWidgets('an empty library says so; a failing one has a retry that works', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces?limit=60&product=P1&state=ready&type=ending'] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    await openCluster(tester, api, 'P1 · منتج تجريبي');
    await tester.tap(find.text('نهاية'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneNetSlow), findsOneWidget);
    api.doors['/api/pieces?limit=60&product=P1&state=ready&type=ending'] = {'pieces': <Object>[], 'types': types, 'sources': sources};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneUniverseLibraryNone), findsOneWidget);
  });

  testWidgets('«عام» asks for _general and has no videos door', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces?limit=60&product=_general&state=ready&type=ending'] = {'pieces': [piece('g', 9, type: 'ending', product: null)], 'types': types, 'sources': sources};
    await openUniverse(tester, api);
    await tester.tap(find.text(S.general));
    await tester.pumpAndSettle();
    expect(find.text(S.boardAssemblerCardsTitle), findsNothing);
    await tester.tap(find.text('نهاية'));
    await tester.pumpAndSettle();
    expect(api.asked, contains('/api/pieces?limit=60&product=_general&state=ready&type=ending'));
    expect(find.text('P9'), findsWidgets);
  });

  testWidgets('the links library lists the cluster\'s links with their download state; «عام» lists the ones of no product', (tester) async {
    await openCluster(tester, universeApi(), 'P1 · منتج تجريبي');
    await tester.tap(find.text(S.phoneCatalogTabsLinks));
    await tester.pumpAndSettle();
    expect(find.text('L1'), findsOneWidget);
    expect(find.text('L2'), findsNothing);
    expect(find.text(S.boardDownloadsStatesDone), findsOneWidget);
  });

  testWidgets('the videos door opens the assembler on that product', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces/combos/counts?product=P2'] = {'all': '9', 'meaningful': '8', 'noRepeat': '7', 'limiting': <Object>[]};
    api.doors['/api/pieces/combos?limit=60&newest=1&product=P2&state=live'] = {'combos': <Object>[]};
    await openCluster(tester, api, 'P2 · منتج فاضي');
    await tester.tap(find.text(S.boardAssemblerCardsTitle));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneAsmNoCards), findsOneWidget);
    expect(api.asked, contains('/api/pieces/combos/counts?product=P2'), reason: 'the assembler opens on the product it was sent from, not on the first one');
  });

  testWidgets('a product the catalog does not know but the address names still opens (its code stands for its name)', (tester) async {
    final api = universeApi();
    await openUniverse(tester, api);
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    container.read(routerProvider).go(clusterPath('Z%/9'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Z%/9'), findsOneWidget);
    expect(find.text(S.boardAssemblerCardsTitle), findsNothing, reason: 'a product the gap does not know has no videos door');
    expect(tester.takeException(), isNull);
  });

  testWidgets('at twice the text size nothing overflows in the universe, a cluster or a library', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openCluster(tester, universeApi(), 'P1 · منتج تجريبي');
    await tester.tap(find.text('هوك مرتبط بالمنتج'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('the library is forgotten when the person signs out', (tester) async {
    final api = universeApi();
    await openCluster(tester, api, 'P1 · منتج تجريبي');
    await tester.tap(find.text('هوك مرتبط بالمنتج'));
    await tester.pumpAndSettle();
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(sessionProvider.notifier).signOut();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    // ignore: deprecated_member_use
    expect(container.exists(libraryProvider((product: 'P1', type: 'hook_related'))), isFalse);
  });

  testWidgets('a library key the server does not name asks nothing', (tester) async {
    final api = universeApi();
    await openUniverse(tester, api);
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    container.read(routerProvider).go(libraryPath('P1', videosLibrary));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneUniverseLibraryNone), findsOneWidget);
    expect(api.asked.where((a) => a.startsWith('/api/pieces?')), isEmpty);
  });

  testWidgets('the 15 s round on a cluster asks the bank only', (tester) async {
    final api = universeApi();
    await openCluster(tester, api, 'P1 · منتج تجريبي');
    final gap = api.asked.where((a) => a == '/api/pieces/gap').length;
    final products = api.asked.where((a) => a == '/api/products').length;
    await tester.pump(const Duration(seconds: 16));
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a == '/api/pieces/gap').length, greaterThan(gap));
    expect(api.asked.where((a) => a == '/api/products').length, products);
  });

  testWidgets('a code with odd characters travels encoded in the query of its library', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces?limit=60&product=Z%/9&state=ready&type=ending'] = {'pieces': <Object>[], 'types': types, 'sources': sources};
    await openUniverse(tester, api);
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    container.read(routerProvider).go(libraryPath('Z%/9', 'ending'));
    await tester.pumpAndSettle();
    // the router decodes the address back to the code as the server wrote it (Dio encodes the query on the wire: the HTTP tests pin that)
    expect(api.asked, contains('/api/pieces?limit=60&product=Z%/9&state=ready&type=ending'));
  });

  testWidgets('a retired or unclean piece is not in a library', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces?limit=60&product=P1&state=ready&type=hook_related'] = {
      'pieces': [piece('a', 1, name: 'نظيفة'), {...piece('b', 2, name: 'مش نظيفة'), 'clean': false}],
      'types': types,
      'sources': sources,
    };
    await openCluster(tester, api, 'P1 · منتج تجريبي');
    await tester.tap(find.text('هوك مرتبط بالمنتج'));
    await tester.pumpAndSettle();
    expect(find.text('نظيفة'), findsOneWidget);
    expect(find.text('مش نظيفة'), findsNothing);
  });

  testWidgets('the bottom bar stays on the cluster and the library; a product only the summary knows has a cluster', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces/summary'] = {
      'summary': [{'product': 'PX', 'type': 'ending', 'source': 'ai', 'n': 4}],
      'types': types,
      'sources': sources,
    };
    await openUniverse(tester, api);
    expect(find.text('PX'), findsOneWidget);
    await tester.tap(find.text('PX'));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
    await tester.tap(find.text('نهاية'));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('a bank that fails to read shows «—» for what it counts, not 0', (tester) async {
    final api = universeApi();
    api.doors['/api/pieces/summary'] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    await openUniverse(tester, api);
    expect(find.text('— ${S.phoneUniversePieces}'), findsWidgets);
    expect(find.text('0 ${S.phoneUniversePieces}'), findsNothing);
  });

  testWidgets('at twice the text size the library name is still on the title', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openCluster(tester, universeApi(), 'P1 · منتج تجريبي');
    await tester.tap(find.text('هوك مرتبط بالمنتج'));
    await tester.pumpAndSettle();
    final title = tester.widget<AppBar>(find.byType(AppBar)).title! as Text;
    expect(title.data, contains('هوك مرتبط بالمنتج'));
    expect(title.maxLines, 2, reason: 'the product and the library stay on the title: two lines before an ellipsis');
  });
}

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/catalog/catalog_data.dart';
import 'package:mashhad/src/catalog/catalog_state.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

const linksKey = '/api/links?limit=200';

Map<String, dynamic> link(String code, {String platform = 'tiktok', String? product = 'P1', String? account}) =>
    {'code': code, 'platform': platform, 'canonicalUrl': 'https://example.test/$code', 'productCode': product, 'account': account, 'foundBy': 'owner', 'createdAt': '2026-12-13T07:00:00.000Z', 'state': 'new'};

Map<String, dynamic> dl(String code, String state, {String? reason, int attempts = 1}) => {'link': code, 'state': state, 'reason': reason, 'attempts': attempts, 'jobId': 'j$code', 'at': '2026-12-13T07:30:00.000Z'};

FakeApi catalogApi() {
  final dls = [dl('L1', 'done'), dl('L2', 'failed', reason: 'الرابط خاص', attempts: 3), dl('L3', 'stuck')];
  return FakeApi()
    ..doors['/api/products'] = {
      'products': [
        {'code': 'P1', 'name': 'منتج تجريبي', 'kind': 'exact', 'active': true},
        {'code': 'P2', 'name': 'منتج قديم', 'kind': 'fit', 'active': false},
      ],
    }
    ..doors[linksKey] = {'links': [link('L4', platform: 'snapchat', product: null), link('L3', account: 'someone'), link('L2'), link('L1', platform: 'weird', product: 'P2')]}
    ..doors['/api/jobs/downloads?limit=200'] = {
      'counts': {'queued': 0, 'running': 0, 'done': 1, 'failed': 1, 'stuck': 1, 'canceled': 0},
      'notDownloaded': [dls[1], dls[2]],
      'links': [dls[1], dls[2], dls[0]],
    };
}

Future<void> openCatalog(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2600);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
}

Future<void> openLinks(WidgetTester tester, FakeApi api) async {
  await openCatalog(tester, api);
  await tester.tap(find.text(S.phoneCatalogTabsLinks));
  await tester.pumpAndSettle();
}

void main() {
  test('the catalog is read defensively and joined by link code', () {
    final d = DownloadView.fromJson({'link': 'L2', 'state': 'failed', 'attempts': '3'});
    expect(d.notDownloaded, isTrue);
    expect(d.attempts, 3);
    expect(DownloadView.fromJson({'link': 'L9', 'state': 'done'}).notDownloaded, isFalse);
    expect(LinkView.fromJson({'platform': 'x'}).code, isEmpty);
    expect(ProductView.fromJson({'code': 'P1'}).title, 'P1');
    expect(ProductView.fromJson({'code': 'P1', 'name': 'اسم'}).title, 'P1 · اسم');
  });

  testWidgets('products: code and name, how many links among the newest, a stopped one says so', (tester) async {
    await openCatalog(tester, catalogApi());
    expect(find.text('P1 · منتج تجريبي'), findsOneWidget);
    expect(find.text('2 ${S.phoneCatalogLinksOf}'), findsOneWidget);
    expect(find.text('P2 · منتج قديم'), findsOneWidget);
    expect(find.text(S.phoneCatalogInactive), findsOneWidget);
  });

  testWidgets('a product opens with its links and how they downloaded', (tester) async {
    await openCatalog(tester, catalogApi());
    await tester.tap(find.text('P1 · منتج تجريبي'));
    await tester.pumpAndSettle();
    expect(find.text('L3'), findsOneWidget);
    expect(find.text('L2'), findsOneWidget);
    expect(find.text('L4'), findsNothing, reason: 'a link without a product is not under P1');
    expect(find.text(S.boardDownloadsStatesFailed), findsWidgets);
  });

  testWidgets('links: the state of each, from the downloads door by code; «ما نزلوا» filters and the whole list comes back', (tester) async {
    await openLinks(tester, catalogApi());
    expect(find.text('L1'), findsOneWidget);
    expect(find.text('L4'), findsOneWidget);
    expect(find.text('${S.phoneCatalogNotDownloaded} (2)'), findsOneWidget);
    Finder tile(String code) => find.ancestor(of: find.text(code), matching: find.byType(InkWell)).first;
    expect(find.descendant(of: tile('L1'), matching: find.text(S.boardDownloadsStatesDone)), findsOneWidget);
    expect(find.descendant(of: tile('L2'), matching: find.text(S.boardDownloadsStatesFailed)), findsOneWidget);
    expect(find.descendant(of: tile('L3'), matching: find.text(S.boardDownloadsStatesStuck)), findsOneWidget);
    for (final w in [S.boardDownloadsStatesDone, S.boardDownloadsStatesFailed, S.boardDownloadsStatesStuck, S.boardDownloadsStatesQueued, S.boardDownloadsStatesRunning, S.boardDownloadsStatesCanceled]) {
      expect(find.descendant(of: tile('L4'), matching: find.text(w)), findsNothing, reason: 'L4 has no download: it shows no state');
    }
    expect(find.text(S.ownPagesPlatformsSnapchat), findsOneWidget);
    expect(find.text('weird'), findsOneWidget, reason: 'a platform the site does not name shows as the server wrote it');
    await tester.tap(find.text('${S.phoneCatalogNotDownloaded} (2)'));
    await tester.pumpAndSettle();
    expect(find.text('L2'), findsOneWidget);
    expect(find.text('L3'), findsOneWidget);
    expect(find.text('L1'), findsNothing);
    expect(find.text('L4'), findsNothing);
    await tester.tap(find.text(S.phoneCatalogAll));
    await tester.pumpAndSettle();
    expect(find.text('L1'), findsOneWidget);
    expect(find.text('L4'), findsOneWidget);
  });

  testWidgets('a link opens with its address, its attempts and why it failed', (tester) async {
    await openLinks(tester, catalogApi());
    await tester.tap(find.text('L2'));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(SelectableText, 'https://example.test/L2'), findsOneWidget);
    expect(find.text('الرابط خاص'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
  });

  testWidgets('a refused downloads door leaves the links readable and says the state is missing', (tester) async {
    final api = catalogApi();
    api.doors['/api/jobs/downloads?limit=200'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.forbidden, 'x', status: 403, code: 'forbidden'));
    await openLinks(tester, api);
    expect(find.text('L1'), findsOneWidget);
    expect(find.text(S.phoneCatalogDownloadsMissing), findsOneWidget);
    expect(find.text(S.phoneCatalogAll), findsNothing, reason: 'no filter chips without a state to filter by');
  });

  testWidgets('a 401 on the downloads door ends the session', (tester) async {
    final api = catalogApi();
    api.doors['/api/jobs/downloads?limit=200'] = Err<Map<String, dynamic>>(failure(FailureKind.signedOut, S.phoneSessionEnded));
    await openCatalog(tester, api);
    expect(find.text(S.loginSubmit), findsOneWidget);
  });

  testWidgets('a failing links door shows the sentence with a retry that works', (tester) async {
    final api = catalogApi();
    api.doors[linksKey] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    await openCatalog(tester, api);
    expect(find.text(S.phoneNetSlow), findsOneWidget);
    api.doors[linksKey] = {'links': [link('L7')]};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneCatalogTabsLinks));
    await tester.pumpAndSettle();
    expect(find.text('L7'), findsOneWidget);
  });

  testWidgets('nothing yet: products and links say so', (tester) async {
    final api = FakeApi()
      ..doors['/api/products'] = {'products': <Object>[]}
      ..doors[linksKey] = {'links': <Object>[]}
      ..doors['/api/jobs/downloads?limit=200'] = {'counts': <String, Object>{}, 'notDownloaded': <Object>[], 'links': <Object>[]};
    await openCatalog(tester, api);
    expect(find.text(S.phoneCatalogNoProducts), findsOneWidget);
    await tester.tap(find.text(S.phoneCatalogTabsLinks));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneCatalogNoLinks), findsOneWidget);
  });

  testWidgets('at twice the text size nothing overflows, on either tab or in a sheet', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openCatalog(tester, catalogApi());
    await tester.tap(find.text('P1 · منتج تجريبي'));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneCatalogTabsLinks));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('the catalog is forgotten when the person signs out', (tester) async {
    await openCatalog(tester, catalogApi());
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(sessionProvider.notifier).signOut();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    // ignore: deprecated_member_use
    expect(container.exists(catalogProvider), isFalse);
  });

  Future<ProviderContainer> openLinksWithContainer(WidgetTester tester, FakeApi api) async {
    await openLinks(tester, api);
    return ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
  }

  testWidgets('a state filter whose links are gone after a refresh falls back to all, and stays there', (tester) async {
    final api = catalogApi();
    final container = await openLinksWithContainer(tester, api);
    await tester.ensureVisible(find.text('${S.boardDownloadsStatesStuck} 1'));
    await tester.tap(find.text('${S.boardDownloadsStatesStuck} 1'));
    await tester.pumpAndSettle();
    expect(find.text('L1'), findsNothing);
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': [dl('L2', 'failed')], 'links': [dl('L2', 'failed'), dl('L1', 'done'), dl('L3', 'done')]};
    await container.read(catalogProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('L1'), findsOneWidget, reason: 'back to the whole list, not an empty list under «علق»');
    expect(find.text('L4'), findsOneWidget);
    // «علق» comes back later: the filter does not silently apply again
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': [dl('L3', 'stuck')], 'links': [dl('L3', 'stuck'), dl('L1', 'done')]};
    await container.read(catalogProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('L1'), findsOneWidget);
  });

  testWidgets('«ما نزلوا» with nothing left to show goes back to all', (tester) async {
    final api = catalogApi();
    final container = await openLinksWithContainer(tester, api);
    await tester.tap(find.text('${S.phoneCatalogNotDownloaded} (2)'));
    await tester.pumpAndSettle();
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': <Object>[], 'links': [dl('L1', 'done'), dl('L2', 'done'), dl('L3', 'done')]};
    await container.read(catalogProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text(S.phoneCatalogNoneInFilter), findsNothing);
    expect(find.text('L4'), findsOneWidget);
  });

  testWidgets('a failed refresh keeps the old data under the stale line (a slow downloads door too)', (tester) async {
    final api = catalogApi();
    final container = await openLinksWithContainer(tester, api);
    api.doors['/api/jobs/downloads?limit=200'] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    await container.read(catalogProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text(S.boardLoadFailed), findsOneWidget);
    expect(find.text('L2'), findsOneWidget);
    expect(find.descendant(of: find.ancestor(of: find.text('L2'), matching: find.byType(InkWell)).first, matching: find.text(S.boardDownloadsStatesFailed)), findsOneWidget, reason: 'the states stay');
    api.doors[linksKey] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': <Object>[], 'links': <Object>[]};
    await container.read(catalogProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('L2'), findsOneWidget);
  });

  testWidgets('a 401 on the links door ends the session', (tester) async {
    final api = catalogApi();
    api.doors[linksKey] = Err<Map<String, dynamic>>(failure(FailureKind.signedOut, S.phoneSessionEnded));
    await openCatalog(tester, api);
    expect(find.text(S.loginSubmit), findsOneWidget);
  });

  testWidgets('the 15 s round asks links and downloads only; a pull asks products too', (tester) async {
    final api = catalogApi();
    final container = await openLinksWithContainer(tester, api);
    final products = api.asked.where((a) => a == '/api/products').length;
    final links = api.asked.where((a) => a == linksKey).length;
    await tester.pump(const Duration(seconds: 16));
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a == linksKey).length, greaterThan(links));
    expect(api.asked.where((a) => a == '/api/products').length, products);
    await container.read(catalogProvider.notifier).load();
    expect(api.asked.where((a) => a == '/api/products').length, products + 1);
  });

  testWidgets('200 links: the list says it shows the newest only, and a product count says «+»', (tester) async {
    final api = catalogApi();
    api.doors[linksKey] = {'links': [for (var i = 1; i <= 200; i++) link('L$i')]};
    await openCatalog(tester, api);
    expect(find.text('200+ ${S.phoneCatalogLinksOf}'), findsOneWidget);
    await tester.tap(find.text(S.phoneCatalogTabsLinks));
    await tester.pumpAndSettle();
    tester.view.physicalSize = const Size(1080, 60000); // tall enough that the whole list is built
    await tester.pumpAndSettle();
    expect(find.text(S.phoneBankNewestOnly), findsOneWidget);
  });

  testWidgets('a link with a long account and a long reason does not overflow at twice the text size', (tester) async {
    final api = catalogApi();
    final long = 'حساب_طويل_جدا_' * 6;
    api.doors[linksKey] = {'links': [link('L2', account: long)]};
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': [dl('L2', 'failed', reason: 'سبب طويل ' * 20)], 'links': [dl('L2', 'failed', reason: 'سبب طويل ' * 20)]};
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openLinks(tester, api);
    await tester.tap(find.text('L2'));
    await tester.pumpAndSettle();
    tester.view.physicalSize = const Size(1080, 12000); // tall enough that the whole sheet is built
    await tester.pumpAndSettle();
    expect(find.text(S.phoneCatalogWhy), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('an open sheet closes when the session ends', (tester) async {
    await openLinks(tester, catalogApi());
    await tester.tap(find.text('L2'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneCatalogUrl), findsOneWidget);
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(sessionProvider.notifier).signOut();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    expect(find.text(S.phoneCatalogUrl), findsNothing);
  });
}

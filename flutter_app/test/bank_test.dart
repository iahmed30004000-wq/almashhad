import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/bank/bank_data.dart';
import 'package:mashhad/src/bank/bank_state.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

const types = {
  'hook_related': {'label': 'هوك مرتبط بالمنتج', 'sources': ['real', 'ai', 'own'], 'raw': false},
  'ending': {'label': 'نهاية', 'sources': ['real', 'ai'], 'raw': false},
};
const sources = {'real': 'منزّلة من النت', 'ai': 'مصنوعة بالذكاء', 'own': 'تصويرنا'};

Map<String, dynamic> piece(String id, int seq, {String type = 'hook_related', String? product = 'P1', bool? clean, String? name, String? desc}) => {
      'id': id,
      'seq': seq,
      'code': 'P$seq',
      'product': product,
      'type': type,
      'label': types[type]!['label'],
      'source': 'real',
      'state': 'ready',
      'name': name,
      'description': desc,
      'uses': 2,
      'clean': clean,
      'durationMs': 4200,
      'driveUrl': 'https://drive.example.test/x',
      'createdAt': '2026-12-13T09:00:00.000Z',
    };

FakeApi bankApi({List<Map<String, dynamic>> pieces = const []}) => FakeApi()
  ..doors['/api/pieces/summary'] = {
    'summary': [
      {'product': 'P1', 'type': 'hook_related', 'source': 'real', 'n': 5},
      {'product': null, 'type': 'hook_related', 'source': 'own', 'n': 2},
      {'product': 'P1', 'type': 'ending', 'source': 'ai', 'n': 1},
    ],
    'types': types,
    'sources': sources,
  }
  ..doors['/api/pieces/gap'] = {
    'settings': {'targetVideos': 20, 'aiSharePct': 25},
    'truncated': false,
    'products': [
      {
        'product': 'P1',
        'name': 'منتج تجريبي',
        'action': 'queue_flow',
        'types': [
          {'type': 'hook_related', 'label': 'هوك مرتبط بالمنتج', 'need': 20, 'haveReal': 5, 'missingReal': 10, 'haveAi': 0, 'missingAi': 5, 'pendingAi': 2, 'credits': 10},
        ],
        'totals': {'credits': 10},
      },
      {'product': 'P2', 'action': 'ok', 'types': <Object>[], 'totals': {}},
    ],
  }
  ..doors['/api/pieces?limit=60'] = {'pieces': pieces, 'types': types, 'sources': sources};

Future<void> openBank(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsBank)));
  await tester.pumpAndSettle();
}

void main() {
  test('the filter becomes the door\'s query, and nothing else', () {
    expect(const PieceFilter().query, {'limit': '$pieceLimit'});
    expect(const PieceFilter(product: '_general', type: 'ending', source: 'own').query, {'limit': '$pieceLimit', 'product': '_general', 'type': 'ending', 'source': 'own'});
    expect(const PieceFilter(type: 'a') == const PieceFilter(type: 'a'), isTrue);
  });

  test('a piece is read defensively (clean can be unknown)', () {
    final p = PieceView.fromJson({'id': 'x', 'code': 'P9', 'type': 'ending', 'clean': 'yes', 'uses': '3'});
    expect(p.clean, isNull);
    expect(p.uses, 3);
    expect(p.label, 'ending');
  });

  testWidgets('«الجاهز»: each kind with its sources and counts, labels from the server', (tester) async {
    await openBank(tester, bankApi());
    expect(find.text('هوك مرتبط بالمنتج'), findsOneWidget);
    expect(find.text('منزّلة من النت 5'), findsOneWidget);
    expect(find.text('تصويرنا 2'), findsOneWidget);
    expect(find.text('نهاية'), findsOneWidget);
    expect(find.text('مصنوعة بالذكاء 1'), findsOneWidget);
    expect(find.text('${S.phoneTotal}: 8'), findsOneWidget);
  });

  testWidgets('«الناقص»: the product, the target, the hint, and have/missing/on the way', (tester) async {
    await openBank(tester, bankApi());
    await tester.tap(find.text(S.phoneBankTabsGap));
    await tester.pumpAndSettle();
    expect(find.text('P1 · منتج تجريبي'), findsOneWidget);
    expect(find.text('${S.phoneTargetVideos} 20 · ${S.phoneAiShare} 25%'), findsOneWidget);
    expect(find.text(S.boardGapActionsQueueFlow), findsOneWidget);
    expect(find.text('5 ${S.phoneHave} · 10 ${S.phoneMissing}'), findsOneWidget);
    expect(find.text('0 ${S.phoneHave} · 5 ${S.phoneMissing} · 2 ${S.phoneOnTheWay}'), findsOneWidget);
    await tester.tap(find.text('P2'));
    await tester.pumpAndSettle();
    expect(find.text(S.boardGapActionsOk), findsOneWidget);
  });

  testWidgets('«القطع»: a list, a detail on tap, and a filter that asks the door again', (tester) async {
    final api = bankApi(pieces: [piece('a', 1, name: 'هوك الصبح', clean: true), piece('b', 2, clean: false, desc: 'وصف')]);
    api.doors['/api/pieces?limit=60&source=own'] = {'pieces': [piece('c', 3)], 'types': types, 'sources': sources};
    await openBank(tester, api);
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    expect(find.text('P1'), findsWidgets);
    expect(find.text('هوك الصبح'), findsOneWidget);
    expect(find.byIcon(Icons.block), findsOneWidget, reason: 'the unclean piece is marked');
    await tester.tap(find.text('هوك الصبح'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneBankPieceCleanYes), findsOneWidget);
    expect(find.text('4.2 ${S.phoneBankPieceSeconds}'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text(S.phoneAnySource, skipOffstage: false));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneAnySource));
    await tester.pumpAndSettle();
    await tester.tap(find.text('تصويرنا').last);
    await tester.pumpAndSettle();
    expect(api.asked, contains('/api/pieces?limit=60&source=own'));
  });

  testWidgets('empty bank and empty list say so', (tester) async {
    final api = FakeApi()
      ..doors['/api/pieces/summary'] = {'summary': <Object>[], 'types': types, 'sources': sources}
      ..doors['/api/pieces/gap'] = {'products': <Object>[]}
      ..doors['/api/pieces?limit=60'] = {'pieces': <Object>[], 'types': types, 'sources': sources};
    await openBank(tester, api);
    expect(find.text(S.boardPiecesNone), findsOneWidget);
    await tester.tap(find.text(S.phoneBankTabsGap));
    await tester.pumpAndSettle();
    expect(find.text(S.boardGapNone), findsOneWidget);
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    expect(find.text(S.boardPiecesNone), findsOneWidget);
  });

  testWidgets('a failing bank shows the error and a retry', (tester) async {
    final api = FakeApi()
      ..doors['/api/pieces/summary'] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline))
      ..doors['/api/pieces/gap'] = {'products': <Object>[]}
      ..doors['/api/pieces?limit=60'] = {'pieces': <Object>[], 'types': types, 'sources': sources};
    await openBank(tester, api);
    expect(find.text(S.phoneNetOffline), findsOneWidget);
    expect(find.text(S.phoneRetry), findsOneWidget);
  });

  testWidgets('a filter can be set and then cleared again (the «all» entry works)', (tester) async {
    final api = bankApi(pieces: [piece('a', 1), piece('b', 2)]);
    api.doors['/api/pieces?limit=60&source=own'] = {'pieces': [piece('c', 3, name: 'تصويرنا الوحيدة')], 'types': types, 'sources': sources};
    await openBank(tester, api);
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text(S.phoneAnySource, skipOffstage: false));
    await tester.tap(find.text(S.phoneAnySource));
    await tester.pumpAndSettle();
    await tester.tap(find.text('تصويرنا').last);
    await tester.pumpAndSettle();
    expect(find.text('تصويرنا الوحيدة'), findsOneWidget);
    expect(find.text('P1'), findsNothing, reason: 'the old list is gone, not left under the new filter');
    final asksBefore = api.asked.where((a) => a == '/api/pieces?limit=60').length;
    await tester.tap(find.text('تصويرنا').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneAnySource).last);
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a == '/api/pieces?limit=60').length, asksBefore + 1, reason: 'clearing asks the unfiltered list again');
    expect(find.text('P1'), findsWidgets);
  });

  testWidgets('the «general» product is asked as _general', (tester) async {
    final api = bankApi();
    api.doors['/api/pieces?limit=60&product=_general'] = {'pieces': [piece('g', 7, product: null)], 'types': types, 'sources': sources};
    await openBank(tester, api);
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneAllProducts));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.general).last);
    await tester.pumpAndSettle();
    expect(api.asked, contains('/api/pieces?limit=60&product=_general'));
  });

  testWidgets('an old slow answer never replaces a newer filter\'s list', (tester) async {
    final api = bankApi(pieces: [piece('a', 1)]);
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/pieces?limit=60&source=own'] = slow;
    api.doors['/api/pieces?limit=60&source=real'] = {'pieces': [piece('r', 5, name: 'الحقيقية')], 'types': types, 'sources': sources};
    await openBank(tester, api);
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    container.read(pieceFilterProvider.notifier).set(const PieceFilter(source: 'own'));
    await tester.pump();
    container.read(pieceFilterProvider.notifier).set(const PieceFilter(source: 'real'));
    await tester.pumpAndSettle();
    slow.complete(Ok({'pieces': [piece('o', 9, name: 'القديمة')], 'types': types, 'sources': sources}));
    await tester.pumpAndSettle();
    expect(find.text('الحقيقية'), findsOneWidget);
    expect(find.text('القديمة'), findsNothing);
  });

  testWidgets('a gap that fails leaves the ready tab readable; a truncated gap says so', (tester) async {
    final api = bankApi();
    api.doors['/api/pieces/gap'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.forbidden, 'x', status: 403, code: 'forbidden'));
    await openBank(tester, api);
    expect(find.text('منزّلة من النت 5'), findsOneWidget);
    api.doors['/api/pieces/gap'] = {'truncated': true, 'products': [{'product': 'P1', 'action': 'ok', 'types': <Object>[]}]};
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(bankProvider.notifier).load();
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneBankTabsGap));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneBankTruncated), findsOneWidget);
  });

  testWidgets('at twice the text size nothing overflows', (tester) async {
    final api = bankApi(pieces: [piece('a', 1, name: 'هوك الصبح')]);
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openBank(tester, api);
    for (final tab in [S.phoneBankTabsGap, S.phoneBankTabsList, S.phoneBankTabsReady]) {
      await tester.tap(find.text(tab));
      await tester.pumpAndSettle();
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('a piece shows its Drive link as selectable text', (tester) async {
    await openBank(tester, bankApi(pieces: [piece('a', 1, name: 'هوك الصبح')]));
    await tester.tap(find.text(S.phoneBankTabsList));
    await tester.pumpAndSettle();
    await tester.tap(find.text('هوك الصبح'));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(SelectableText, 'https://drive.example.test/x'), findsOneWidget);
  });
}

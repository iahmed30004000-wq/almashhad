import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/assembler/asm_data.dart';
import 'package:mashhad/src/assembler/asm_state.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/bank/bank_state.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

const cardsKey = '/api/pieces/combos?limit=60&newest=1&product=P1&state=live';

Map<String, dynamic> card(String id, int rank, String state, {int batch = 1}) => {'id': id, 'product': 'P1', 'rank': rank, 'videoNo': rank, 'code': 'V${rank.toString().padLeft(3, '0')}', 'batch': batch, 'score': 50, 'state': state};

FakeApi asmApi(List<Map<String, dynamic>> cards) => FakeApi()
  ..doors['/api/pieces/summary'] = {'summary': <Object>[], 'types': <String, Object>{}, 'sources': <String, Object>{}}
  ..doors['/api/pieces/gap'] = {
    'settings': {'targetVideos': 20, 'aiSharePct': 25},
    'products': [
      {'product': 'P1', 'name': 'منتج تجريبي', 'action': 'ok', 'combos': {'planned': 0, 'queued': 0, 'review': 1, 'done': 1, 'golden': 1, 'closed': 0}, 'types': <Object>[], 'totals': {}},
      {'product': 'P2', 'action': 'ok', 'combos': <String, Object>{}, 'types': <Object>[], 'totals': {}},
    ],
  }
  ..doors['/api/pieces/combos/counts?product=P1'] = {
    'product': 'P1',
    'all': '31363200',
    'meaningful': '12345678901234567890',
    'noRepeat': '120',
    'limiting': [{'type': 'ending', 'label': 'نهاية', 'have': 4}],
    'perType': <Object>[],
  }
  ..doors[cardsKey] = {'combos': cards};

Future<void> openAsm(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2600);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsAssembler)));
  await tester.pumpAndSettle();
}

void main() {
  test('counts stay strings, cards are read defensively', () {
    final c = AsmCounts.fromJson({'all': '99999999999999999999', 'limiting': [{'type': 'ending', 'have': '3'}]});
    expect(c.all, '99999999999999999999');
    expect(c.meaningful, '0');
    expect(c.limiting.single.label, 'ending');
    expect(c.limiting.single.have, 3);
    expect(ComboCard.fromJson({'code': 'V001'}).id, isEmpty);
    final d = ComboDetail.fromJson({'id': 'x', 'pieces': [{'pos': 2, 'code': 'P2'}, {'pos': 1, 'code': 'P1'}]});
    expect(d.pieces.map((p) => p.code), ['P1', 'P2'], reason: 'the path is in cut order');
  });

  testWidgets('the three counts (grouped, even past the safe integer), the limiting kind, and the cards by number', (tester) async {
    await openAsm(tester, asmApi([card('c1', 3, 'golden', batch: 2), card('c2', 2, 'done'), card('c3', 1, 'review')]));
    expect(find.text('31,363,200'), findsOneWidget);
    expect(find.text('12,345,678,901,234,567,890'), findsOneWidget);
    expect(find.text('120'), findsOneWidget);
    expect(find.textContaining('${S.phoneAsmLimiting}: نهاية (4)'), findsOneWidget);
    expect(find.text('V003'), findsOneWidget);
    expect(find.text('${S.phoneAsmSeries} 2'), findsOneWidget);
    expect(find.text(S.boardAssemblerStatesGolden), findsWidgets);
    expect(find.text(S.boardAssemblerWorked), findsOneWidget, reason: 'only the «done» card is judged');
    expect(find.text(S.phoneAsmWatched), findsOneWidget, reason: 'only the «review» card is marked watched');
  });

  testWidgets('judging: asks first, posts the verdict for that video only, then reads again', (tester) async {
    final api = asmApi([card('c2', 2, 'done')]);
    api.doors['POST /api/pieces/combos/c2/verdict'] = {'id': 'c2', 'state': 'golden'};
    await openAsm(tester, api);
    final before = api.asked.where((a) => a == cardsKey).length;
    await tester.tap(find.text(S.boardAssemblerWorked));
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a.startsWith('POST')), isEmpty, reason: 'the question comes first');
    await tester.tap(find.text(S.back));
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a.startsWith('POST')), isEmpty);
    await tester.tap(find.text(S.boardAssemblerWorked));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneYes));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/pieces/combos/c2/verdict'));
    expect(api.posted.single, {'verdict': 'worked'});
    expect(api.asked.where((a) => a == cardsKey).length, before + 1);
  });

  testWidgets('«ما مشي» posts failed; a refusal shows the site\'s sentence', (tester) async {
    final api = asmApi([card('c2', 2, 'done')]);
    api.doors['POST /api/pieces/combos/c2/verdict'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.other, 'x', status: 409, code: 'already_judged'));
    await openAsm(tester, api);
    await tester.tap(find.text(S.boardAssemblerFailedVerdict));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneYes));
    await tester.pumpAndSettle();
    expect(api.posted.single, {'verdict': 'failed'});
    expect(find.text(S.boardAssemblerErrorsAlreadyJudged), findsOneWidget);
  });

  testWidgets('marking a «review» video watched posts an empty JSON object', (tester) async {
    final api = asmApi([card('c3', 1, 'review')]);
    api.doors['POST /api/pieces/combos/c3/watched'] = {'id': 'c3', 'state': 'done'};
    await openAsm(tester, api);
    await tester.tap(find.text(S.phoneAsmWatched));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneYes));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/pieces/combos/c3/watched'));
    expect(api.posted.single, <String, Object?>{});
  });

  testWidgets('a video opens with its path in cut order; a failing path has a retry', (tester) async {
    final api = asmApi([card('c1', 1, 'golden')]);
    api.doors['/api/pieces/combos/c1'] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
    await openAsm(tester, api);
    await tester.tap(find.text('V001'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneNetOffline), findsOneWidget);
    api.doors['/api/pieces/combos/c1'] = {
      ...card('c1', 1, 'golden'),
      'verdictAt': '2026-12-13T08:00:00.000Z',
      'pieces': [
        {'pos': 2, 'id': 'b', 'code': 'P8', 'type': 'ending', 'label': 'نهاية', 'source': 'ai', 'sourceLabel': 'مصنوعة بالذكاء', 'name': null},
        {'pos': 1, 'id': 'a', 'code': 'P3', 'type': 'hook_related', 'label': 'هوك مرتبط بالمنتج', 'source': 'real', 'sourceLabel': 'منزّلة من النت', 'name': 'هوك الصبح'},
      ],
    };
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text('P3'), findsOneWidget);
    expect(find.text('منزّلة من النت — هوك الصبح'), findsOneWidget);
    final first = tester.getTopLeft(find.text('P3')).dy;
    final second = tester.getTopLeft(find.text('P8')).dy;
    expect(first, lessThan(second));
  });

  testWidgets('picking another product reads that product; no videos says so', (tester) async {
    final api = asmApi([card('c1', 1, 'golden')]);
    api.doors['/api/pieces/combos/counts?product=P2'] = {'all': '0', 'meaningful': '0', 'noRepeat': '0', 'limiting': <Object>[]};
    api.doors['/api/pieces/combos?limit=60&newest=1&product=P2&state=live'] = {'combos': <Object>[]};
    await openAsm(tester, api);
    await tester.tap(find.text('P2'));
    await tester.pumpAndSettle();
    expect(api.asked, contains('/api/pieces/combos/counts?product=P2'));
    expect(find.text(S.phoneAsmNoCards), findsOneWidget);
  });

  testWidgets('a failing product read shows the error with a retry', (tester) async {
    final api = asmApi([]);
    api.doors['/api/pieces/combos/counts?product=P1'] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    await openAsm(tester, api);
    expect(find.text(S.phoneNetSlow), findsOneWidget);
    api.doors['/api/pieces/combos/counts?product=P1'] = {'all': '5', 'meaningful': '4', 'noRepeat': '3', 'limiting': <Object>[]};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text('5'), findsOneWidget);
  });

  testWidgets('no products yet: it says so', (tester) async {
    final api = FakeApi()
      ..doors['/api/pieces/summary'] = {'summary': <Object>[], 'types': <String, Object>{}, 'sources': <String, Object>{}}
      ..doors['/api/pieces/gap'] = {'products': <Object>[]};
    await openAsm(tester, api);
    expect(find.text(S.boardGapNone), findsOneWidget);
  });

  testWidgets('an id is encoded in the path of the write', (tester) async {
    final api = asmApi([card('a/b%c', 1, 'review')]);
    api.doors['POST /api/pieces/combos/a%2Fb%25c/watched'] = {'id': 'x', 'state': 'done'};
    await openAsm(tester, api);
    await tester.tap(find.text(S.phoneAsmWatched));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneYes));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/pieces/combos/a%2Fb%25c/watched'));
  });

  testWidgets('a 401 on a write ends the session and asks nothing more', (tester) async {
    final api = asmApi([card('c3', 1, 'review')]);
    api.doors['POST /api/pieces/combos/c3/watched'] = Err<Map<String, dynamic>>(failure(FailureKind.signedOut, S.phoneSessionEnded));
    await openAsm(tester, api);
    final before = api.asked.length;
    await tester.tap(find.text(S.phoneAsmWatched));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.phoneYes));
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    expect(api.asked.skip(before).where((a) => !a.startsWith('POST') && a != '/api/me'), isEmpty, reason: 'no reload after a 401');
  });

  testWidgets('a product that failed to load while another was picked does not replace the picked one\'s data', (tester) async {
    final api = asmApi([card('c1', 1, 'golden')]);
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/pieces/combos/counts?product=P2'] = slow;
    api.doors['/api/pieces/combos?limit=60&newest=1&product=P2&state=live'] = {'combos': [card('z9', 9, 'golden')]};
    await openAsm(tester, api);
    await tester.tap(find.textContaining('P2'));
    await tester.pump();
    await tester.tap(find.textContaining('منتج تجريبي'));
    await tester.pumpAndSettle();
    slow.complete(Ok({'all': '7', 'meaningful': '7', 'noRepeat': '7', 'limiting': <Object>[]}));
    await tester.pumpAndSettle();
    expect(find.text('V001'), findsOneWidget);
    expect(find.text('V009'), findsNothing);
    expect(find.text('31,363,200'), findsOneWidget);
  });

  testWidgets('a failed gap door says so (with a retry), it is not «no products»', (tester) async {
    final api = FakeApi()
      ..doors['/api/pieces/summary'] = {'summary': <Object>[], 'types': <String, Object>{}, 'sources': <String, Object>{}}
      ..doors['/api/pieces/gap'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.forbidden, 'x', status: 403, code: 'forbidden'));
    await openAsm(tester, api);
    expect(find.text(S.boardGapNone), findsNothing);
    expect(find.text(S.phoneRetry), findsOneWidget);
  });

  testWidgets('the 15 s round asks the videos only; a pull asks the bank too', (tester) async {
    final api = asmApi([card('c1', 1, 'golden')]);
    await openAsm(tester, api);
    final bankAsks = api.asked.where((a) => a == '/api/pieces/gap').length;
    final cardAsks = api.asked.where((a) => a == cardsKey).length;
    await tester.pump(const Duration(seconds: 16));
    await tester.pumpAndSettle();
    expect(api.asked.where((a) => a == cardsKey).length, greaterThan(cardAsks));
    expect(api.asked.where((a) => a == '/api/pieces/gap').length, bankAsks);
  });

  testWidgets('at twice the text size, with a 20-digit count and a 10-piece video, nothing overflows', (tester) async {
    final api = asmApi([card('c1', 1, 'golden'), card('c2', 2, 'done'), card('c3', 3, 'review')]);
    api.doors['/api/pieces/combos/c1'] = {
      ...card('c1', 1, 'golden'),
      'pieces': [for (var i = 1; i <= 10; i++) {'pos': i, 'id': 'p$i', 'code': 'P$i', 'type': 'ending', 'label': 'نهاية', 'source': 'ai', 'sourceLabel': 'مصنوعة بالذكاء', 'name': null}],
    };
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openAsm(tester, api);
    await tester.scrollUntilVisible(find.text('V001'), 200, scrollable: find.byType(Scrollable).first);
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -200));
    await tester.pumpAndSettle();
    await tester.tap(find.text('V001'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('P10'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.text('P10'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the assembler is forgotten when the person signs out', (tester) async {
    await openAsm(tester, asmApi([card('c1', 1, 'golden')]));
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(sessionProvider.notifier).signOut();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    // ignore: deprecated_member_use
    expect(container.exists(asmProvider('P1')), isFalse);
    // ignore: deprecated_member_use
    expect(container.exists(bankProvider), isFalse);
  });
}

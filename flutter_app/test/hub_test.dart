import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/hub/hub_data.dart';
import 'package:mashhad/src/hub/hub_state.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:mashhad/src/ui/state_views.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

const bankPath = '/api/hub/bank';

Map<String, dynamic> line(String code, String name, {bool judged = false, String? verdict, int? orders, String? decided}) =>
    {'country': code, 'name': name, 'judged': judged, if (judged) ...{'verdict': verdict, 'confirmedOrders': orders, 'decidedOn': decided, 'basis': 'owner_rule_v2'}};

Map<String, dynamic> card(String number, {String? status = 'testing', List<Map<String, dynamic>>? lines}) => {
      'number': number,
      'productCode': 'RDY01',
      'bankStatus': status,
      'countries': lines ?? [line('SY', 'سوريا'), line('JO', 'الأردن')],
    };

const countries = [{'code': 'SY', 'name': 'سوريا'}, {'code': 'JO', 'name': 'الأردن'}];

List<Map<String, dynamic>> pulls({String? videos = '2026-12-14T10:00:00Z', String? sy = '2026-12-14T10:00:00Z', String? jo, bool joTried = false, String? joError}) => [
      {'kind': 'videos', 'country': null, 'tried': videos != null, 'ok': videos != null ? true : null, 'error': null, 'lastOkAt': videos},
      {'kind': 'results', 'country': 'SY', 'tried': sy != null, 'ok': sy != null ? true : null, 'error': null, 'lastOkAt': sy},
      {'kind': 'results', 'country': 'JO', 'tried': joTried, 'ok': joTried ? joError == null : null, 'error': joError, 'lastOkAt': jo},
    ];

Map<String, dynamic> bank(List<Map<String, dynamic>> items, {String? next, bool linked = true, List<Map<String, dynamic>>? pull}) =>
    {'linked': linked, 'source': 'media_buyer', 'displayOnly': true, 'countries': countries, 'products': ['RDY01', 'RDY02'], 'pulls': pull ?? pulls(), 'items': items, 'nextCursor': next};

Future<void> openHub(WidgetTester tester, FakeApi api, {bool settle = true}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsMe)));
  await tester.pumpAndSettle();
  await tester.tap(find.text(S.hubTitle));
  if (settle) {
    await tester.pumpAndSettle();
  } else {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
  }
}

FakeApi quietApi() => FakeApi()..doors[bankPath] = bank([]);

void main() {
  group('reading what the door says', () {
    test('not linked yet is a note (not rows, not a failure); with something pulled before it is data, said so', () {
      expect(HubBank.fromJson({'linked': false, 'countries': <Object>[], 'items': <Object>[], 'pulls': <Object>[]}).note, HubNote.unlinked);
      expect(HubBank.fromJson({'linked': false, 'reason': 'key_unreadable', 'items': <Object>[]}).note, HubNote.keyUnreadable);
      final old = HubBank.fromJson(bank([card('A_V001')], linked: false));
      expect(old.note, isNull);
      expect(old.linked, isFalse);
      expect(old.cards, hasLength(1));
      final tried = HubBank.fromJson(bank([], linked: false, pull: pulls()));
      expect(tried.note, isNull, reason: 'something was pulled before: not «not linked yet»');
    });

    test('a country with no row is «not judged», a missing count stays null (never 0), a real 0 stays 0', () {
      final b = HubBank.fromJson(bank([
        card('A_V001', lines: [line('SY', 'سوريا', judged: true, verdict: 'succeeded', orders: 14, decided: '2026-12-10'), line('JO', 'الأردن')]),
        card('A_V002', lines: [line('SY', 'سوريا', judged: true, verdict: null, orders: null), line('JO', 'الأردن', judged: true, verdict: 'failed', orders: 0)]),
      ]));
      expect(b.cards.first.lines.first.judged, isTrue);
      expect(b.cards.first.lines.last.judged, isFalse);
      expect(b.cards.first.lines.last.verdict, isNull, reason: 'never copied from the other country');
      expect(b.cards.last.lines.first.confirmedOrders, isNull);
      expect(b.cards.last.lines.last.confirmedOrders, 0);
      expect(dash(b.cards.last.lines.first.confirmedOrders), '—');
      expect(dash(b.cards.last.lines.last.confirmedOrders), '0');
      expect(b.countries.map((c) => c.code), ['SY', 'JO']);
      expect(b.products, ['RDY01', 'RDY02']);
    });

    test('a field of the wrong type does not crash a screen', () {
      final b = HubBank.fromJson({
        'items': [{'number': 5, 'bankStatus': [], 'countries': 'x'}, 'x', null],
        'countries': [{'code': 7}, {'name': 'x'}, 'y'],
        'products': [1, '', 'P'],
        'pulls': ['z', {'kind': 3}],
        'nextCursor': 7,
      });
      expect(b.cards, hasLength(1));
      expect(b.cards.single.number, isNull);
      expect(b.cards.single.lines, isEmpty);
      expect(b.countries, isEmpty);
      expect(b.products, ['P']);
      expect(b.nextCursor, isNull);
    });

    test('a hostile value is cleaned: no direction or control characters, cut short, nothing left is «—»', () {
      final b = HubBank.fromJson(bank([
        {'number': 'RDY\u202E01\u2069_V1', 'productCode': '\u202E\u2069', 'bankStatus': 'x' * 5000, 'countries': [{'country': 'SY', 'name': 'س\u202Eوريا', 'judged': true, 'verdict': 'a\u0000b'}]},
      ]));
      expect(b.cards.single.number, 'RDY01_V1');
      expect(b.cards.single.productCode, isNull);
      expect(b.cards.single.bankStatus, hasLength(64));
      expect(b.cards.single.lines.single.name, 'سوريا');
      expect(b.cards.single.lines.single.verdict, 'ab');
      expect(dash('\u202E\u2069'), '—');
      expect(dash('x' * 5000), hasLength(64));
      expect(dash(<String>['a']), '—');
      expect(dash(0), '0');
      expect(hubStatusWord('constructor'), 'constructor');
    });

    test('words: known values in the site\'s words, unknown ones as they are, missing «—»', () {
      expect(hubStatusWord('winner'), S.hubStatusesWinner);
      expect(hubStatusWord('future_state'), 'future_state');
      expect(hubStatusWord(null), '—');
      expect(hubVerdictWord('wronged_twice'), S.hubVerdictsWrongedTwice);
      expect(dayText(dayOfIso('2026-12-03T22:00:00Z')), '2026-12-03');
      expect(dayText(dayOfIso('2026-12-01T01:00:00+03:00')), '2026-12-01', reason: 'the day as written, the same one the site shows');
      expect(dayText(dayOfIso('yesterday')), '—');
      expect(dayText(null), '—');
      expect(cleanText('😀' * 100)!.runes.length, 64, reason: 'cut by whole characters');
    });

    test('every code the server can say has its sentence; the rest is the generic one', () {
      for (final c in ['hub_denied', 'hub_throttled', 'hub_error', 'hub_unreachable', 'hub_private_address', 'hub_too_big', 'hub_bad_answer', 'hub_bad_url', 'bad_request', 'forbidden']) {
        expect(hubFailureWord(ApiFailure(FailureKind.server, 'x', code: c)), isNot(S.hubErrorsGeneric), reason: c);
      }
      expect(hubFailureWord(const ApiFailure(FailureKind.server, 'x', code: 'new_code')), S.hubErrorsGeneric);
      expect(hubFailureWord(const ApiFailure(FailureKind.server, 'x')), S.hubErrorsGeneric);
      expect(hubFailureWord(const ApiFailure(FailureKind.offline, 'no line')), 'no line');
    });

    test('last pulls: the day of each door, «—» for none, the failed and the partial said in words', () {
      final b = HubBank.fromJson(bank([], pull: [
        {'kind': 'videos', 'country': null, 'tried': true, 'ok': true, 'error': null, 'lastOkAt': '2026-12-14T10:00:00Z'},
        {'kind': 'results', 'country': 'SY', 'tried': true, 'ok': true, 'error': 'partial', 'lastOkAt': '2026-12-14T10:00:00Z'},
        {'kind': 'results', 'country': 'JO', 'tried': true, 'ok': false, 'error': 'not_built', 'lastOkAt': null},
      ]));
      expect(hubPullLines(b), [
        '${S.hubVideosTitle}: 2026-12-14',
        'سوريا: 2026-12-14 · ${S.hubPullErrorsPartial}',
        'الأردن: — · ${S.hubLastTryFailed}: ${S.hubPullErrorsNotBuilt}',
      ]);
      expect(hubPullLines(HubBank.fromJson(bank([], pull: <Map<String, dynamic>>[]))), ['${S.hubVideosTitle}: —', 'سوريا: —', 'الأردن: —']);
      expect(hubPullErrorWord('weird'), S.hubErrorsGeneric);
    });

    test('what «اسحب هلق» said: done · not linked · the doors that did not work with their reasons', () {
      final cs = [const HubCountry('SY', 'سوريا'), const HubCountry('JO', 'الأردن')];
      expect(hubPulledWord({'linked': true, 'doors': [{'kind': 'videos', 'ok': true}]}, cs), S.hubPulled);
      expect(hubPulledWord({'linked': false, 'doors': <Object>[]}, cs), S.hubUnlinked);
      expect(hubPulledWord({'linked': true, 'doors': [{'kind': 'videos', 'ok': true, 'error': 'partial'}]}, cs), S.hubPulledPartial);
      expect(hubPulledWord({'linked': true, 'running': true, 'doors': <Object>[]}, cs), S.hubPullRunning);
      expect(hubPulledWord({'linked': true, 'doors': [{'kind': 'results', 'country': 'JO', 'ok': false, 'error': 'hub_denied'}]}, cs), '${S.hubPulledWith} الأردن: ${S.hubErrorsHubDenied}');
    });
  });

  testWidgets('loading: a skeleton, never a blank screen', (tester) async {
    final gate = Completer<ApiResult<Map<String, dynamic>>>();
    final api = quietApi()..doors[bankPath] = gate;
    await openHub(tester, api, settle: false);
    expect(find.byType(SkeletonView), findsOneWidget);
    gate.complete(Ok(bank([])));
    await tester.pumpAndSettle();
    expect(find.byType(SkeletonView), findsNothing);
  });

  testWidgets('a video card: one line per country, the judged one with its words, the other «not judged here» (never copied)', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([
        card('RDY01_V001', lines: [line('SY', 'سوريا', judged: true, verdict: 'succeeded', orders: 14, decided: '2026-12-10'), line('JO', 'الأردن')]),
        card('RDY01_V002', status: 'ready'),
      ]);
    await openHub(tester, api);
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text(S.hubVerdictsSucceeded), findsOneWidget, reason: 'only Syria succeeded');
    expect(find.text('14'), findsOneWidget);
    expect(find.text('2026-12-10'), findsOneWidget);
    expect(find.text('الأردن: ${S.hubNotJudged}'), findsNWidgets(2), reason: 'Jordan has no row for either video');
    expect(find.text('سوريا: ${S.hubNotJudged}'), findsOneWidget);
    expect(find.text(S.hubStatusesTesting), findsOneWidget);
    expect(find.text(S.hubStatusesReady), findsOneWidget);
    expect(find.text(S.hubDisplayOnly), findsOneWidget);
  });

  testWidgets('a missing count is «—», a real zero stays 0', (tester) async {
    final api = quietApi()..doors[bankPath] = bank([card('A_V001', lines: [line('SY', 'سوريا', judged: true, verdict: null, orders: null), line('JO', 'الأردن', judged: true, verdict: 'failed', orders: 0, decided: '2026-12-11')])]);
    await openHub(tester, api);
    expect(find.text('0'), findsOneWidget);
    expect(find.text('—'), findsWidgets);
    expect(find.text(S.hubVerdictsFailed), findsOneWidget);
  });

  testWidgets('the country filter asks again for that country and shows only its line', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([card('A_V001', lines: [line('SY', 'سوريا', judged: true, verdict: 'succeeded', orders: 3), line('JO', 'الأردن')])])
      ..doors['$bankPath?country=JO'] = bank([card('A_V001', lines: [line('JO', 'الأردن')])]);
    await openHub(tester, api);
    expect(find.text('سوريا: ${S.hubNotJudged}'), findsNothing);
    await tester.tap(find.widgetWithText(ChoiceChip, 'الأردن'));
    await tester.pumpAndSettle();
    expect(api.asked, contains('$bankPath?country=JO'));
    expect(find.text(S.hubVerdictsSucceeded), findsNothing, reason: 'Syria\'s verdict is not on the Jordan view');
    expect(find.text('الأردن: ${S.hubNotJudged}'), findsOneWidget);
    await tester.tap(find.widgetWithText(ChoiceChip, S.hubFilterAll));
    await tester.pumpAndSettle();
    expect(find.text(S.hubVerdictsSucceeded), findsOneWidget);
  });

  testWidgets('the product filter asks again for that product; an empty filter says so in its own words', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([card('RDY01_V001')])
      ..doors['$bankPath?product=RDY02'] = bank([]);
    await openHub(tester, api);
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('RDY02').last);
    await tester.pumpAndSettle();
    expect(api.asked, contains('$bankPath?product=RDY02'));
    expect(find.text(S.hubEmptyFilter), findsOneWidget);
    expect(find.text(S.hubEmptyPull), findsNothing);
  });

  testWidgets('«كمان» adds the next page under the cards; a failed one keeps the cards and says why', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([card('RDY01_V001')], next: 'RDY01_V001')
      ..doors['$bankPath?cursor=RDY01_V001'] = bank([card('RDY01_V002')], next: 'RDY01_V002')
      ..doors['$bankPath?cursor=RDY01_V002'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_throttled'));
    await openHub(tester, api);
    await tester.tap(find.text(S.hubMore));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text('RDY01_V002'), findsOneWidget);
    await tester.scrollUntilVisible(find.text(S.hubMore), 200, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text(S.hubMore));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text(S.hubErrorsHubThrottled), -200, scrollable: find.byType(Scrollable).first);
    expect(find.text(S.hubErrorsHubThrottled), findsOneWidget);
    expect(find.text('RDY01_V001'), findsOneWidget, reason: 'the cards stay');
  });

  testWidgets('not linked yet, and nothing pulled yet, each have their own words (neither is a failure)', (tester) async {
    final api = quietApi()..doors[bankPath] = {'linked': false, 'countries': countries, 'items': <Object>[], 'pulls': pulls(videos: null, sy: null)};
    await openHub(tester, api);
    expect(find.text(S.hubUnlinked), findsOneWidget);
    expect(find.byType(ErrorView), findsNothing, reason: 'not linked is not a failure');
    api.doors[bankPath] = bank([], pull: pulls(videos: null, sy: null));
    await tester.drag(find.byType(Scrollable).first, const Offset(0, 300));
    await tester.pumpAndSettle();
    final c = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await c.read(hubBankProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text(S.hubEmptyPull), findsOneWidget);
    expect(find.text(S.hubUnlinked), findsNothing);
  });

  testWidgets('the last pull of each door is on the screen, «—» when nothing was pulled', (tester) async {
    final api = quietApi()..doors[bankPath] = bank([card('A_V001')], pull: pulls(jo: null, joTried: true, joError: 'not_built'));
    await openHub(tester, api);
    await tester.scrollUntilVisible(find.text(S.hubLastPull), 200, scrollable: find.byType(Scrollable).first);
    expect(find.text('${S.hubVideosTitle}: 2026-12-14'), findsOneWidget);
    expect(find.text('الأردن: — · ${S.hubLastTryFailed}: ${S.hubPullErrorsNotBuilt}'), findsOneWidget);
    expect(find.text(S.hubSource), findsOneWidget);
  });

  testWidgets('«اسحب هلق» asks the site to pull, says what happened, and reads the copy again', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([])
      ..doors['POST /api/hub/pull'] = {'linked': true, 'doors': [{'kind': 'videos', 'ok': true}, {'kind': 'results', 'country': 'JO', 'ok': false, 'error': 'not_built'}]};
    await openHub(tester, api);
    final before = api.asked.where((a) => a == bankPath).length;
    api.doors[bankPath] = bank([card('A_V009')]);
    await tester.tap(find.text(S.hubPull));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/hub/pull'));
    expect(find.text('${S.hubPulledWith} الأردن: ${S.hubPullErrorsNotBuilt}'), findsOneWidget);
    expect(find.text('A_V009'), findsOneWidget);
    expect(api.asked.where((a) => a == bankPath).length, before + 1);
  });

  testWidgets('a failure says what it is in the site\'s words and the retry button asks again', (tester) async {
    final api = quietApi()..doors[bankPath] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_denied'));
    await openHub(tester, api);
    expect(find.text(S.hubErrorsHubDenied), findsOneWidget);
    api.doors[bankPath] = bank([card('RDY01_V009')]);
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V009'), findsOneWidget);
    expect(find.text(S.hubErrorsHubDenied), findsNothing);
  });

  testWidgets('no line: the line\'s own sentence with retry; a 200 that is not an answer is «not understood»', (tester) async {
    final api = quietApi()..doors[bankPath] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
    await openHub(tester, api);
    expect(find.text(S.phoneNetOffline), findsOneWidget);
    api.doors[bankPath] = <String, dynamic>{};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneNetUnreadable), findsOneWidget);
    expect(find.text(S.hubEmptyPull), findsNothing);
  });

  testWidgets('at twice the text size nothing overflows', (tester) async {
    final api = quietApi()
      ..doors[bankPath] = bank([
        card('RDY01_V001', status: 'winner', lines: [line('SY', 'سوريا', judged: true, verdict: 'wronged_twice', orders: 12, decided: '2026-12-10'), line('JO', 'الأردن')]),
      ], next: 'c1');
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openHub(tester, api);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a «كمان» answer that comes after a refresh is ignored, and the button waits while it loads', (tester) async {
    final gate = Completer<ApiResult<Map<String, dynamic>>>();
    final api = quietApi()
      ..doors[bankPath] = bank([card('RDY01_V001')], next: 'c1')
      ..doors['$bankPath?cursor=c1'] = gate;
    await openHub(tester, api);
    await tester.tap(find.text(S.hubMore));
    await tester.pump();
    final waiting = tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, S.hubLoading));
    expect(waiting.onPressed, isNull, reason: 'one «كمان» at a time');
    api.doors[bankPath] = bank([card('RDY01_V009')]);
    final container = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await container.read(hubBankProvider.notifier).load();
    gate.complete(Ok(bank([card('RDY01_V002')])));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V009'), findsOneWidget);
    expect(find.text('RDY01_V002'), findsNothing, reason: 'the old answer must not come back over the fresh list');
    expect(find.text('RDY01_V001'), findsNothing);
  });

  testWidgets('a refresh that fails keeps the cards and says why above them', (tester) async {
    final api = quietApi()..doors[bankPath] = bank([card('RDY01_V001')]);
    await openHub(tester, api);
    api.doors[bankPath] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_unreachable'));
    final container = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await container.read(hubBankProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text(S.hubErrorsHubUnreachable), findsOneWidget);
  });

  testWidgets('nothing is asked on a timer (the server keeps the copy)', (tester) async {
    final api = quietApi();
    await openHub(tester, api);
    final before = api.asked.where((a) => a.startsWith('/api/hub/')).length;
    await tester.pump(const Duration(minutes: 2));
    expect(api.asked.where((a) => a.startsWith('/api/hub/')).length, before);
  });
}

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

const videosPath = '/api/hub/videos?limit=50';
const resultsPath = '/api/hub/test-results?limit=50';

Map<String, dynamic> video(String number, {String status = 'ready', String? created = '2026-12-01T10:00:00Z', String? updated}) =>
    {'job': 'J', 'number': number, 'productCode': 'RDY01', 'status': status, 'createdAt': created, 'updatedAt': updated};

Map<String, dynamic> page(List<Map<String, dynamic>> items, {String? next, int skipped = 0, bool displayOnly = false}) =>
    {'linked': true, 'available': true, 'schema': 'hub-read.v1', 'items': items, 'nextCursor': next, 'skipped': skipped, if (displayOnly) 'displayOnly': true};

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

FakeApi quietApi() => FakeApi()
  ..doors[videosPath] = page([])
  ..doors[resultsPath] = page([], displayOnly: true);

void main() {
  group('reading what the door says', () {
    test('a note is not a failure and not rows', () {
      expect(HubPage.fromJson(HubDoor.videos, {'linked': false}).note, HubNote.unlinked);
      expect(HubPage.fromJson(HubDoor.videos, {'linked': false, 'reason': 'key_unreadable'}).note, HubNote.keyUnreadable);
      expect(HubPage.fromJson(HubDoor.results, {'linked': true, 'available': false, 'reason': 'not_ready'}).note, HubNote.notReady);
      expect(HubPage.fromJson(HubDoor.results, {'linked': true, 'available': false, 'reason': 'not_built'}).note, HubNote.notBuilt);
      expect(noteWord(HubNote.notBuilt), isNot(noteWord(HubNote.notReady)));
    });

    test('rows keep a missing value null (never 0), and the result door is display only', () {
      final p = HubPage.fromJson(HubDoor.results, page([
        {'number': 'A_V001', 'productCode': 'A', 'country': 'SY', 'verdict': null, 'confirmedOrders': null, 'decidedOn': null, 'basis': null},
        {'number': 'A_V002', 'productCode': 'A', 'country': 'JO', 'verdict': 'succeeded', 'confirmedOrders': 0, 'decidedOn': '2026-12-10', 'basis': 'owner_rule_v2'},
      ]));
      expect(p.displayOnly, isTrue);
      expect(p.rows.first.confirmedOrders, isNull);
      expect(p.rows.first.verdict, isNull);
      expect(p.rows.last.confirmedOrders, 0);
      expect(dash(p.rows.first.confirmedOrders), '—');
      expect(dash(p.rows.last.confirmedOrders), '0');
      expect(HubPage.fromJson(HubDoor.videos, page([video('A')])).displayOnly, isFalse);
    });

    test('a field of the wrong type does not crash a screen', () {
      final p = HubPage.fromJson(HubDoor.videos, {'items': [{'number': 5, 'status': [], 'createdAt': 'yesterday', 'confirmedOrders': '3'}, 'x', null], 'skipped': 'many', 'nextCursor': 7});
      expect(p.rows, hasLength(1));
      expect(p.rows.single.number, isNull);
      expect(p.rows.single.createdAt, isNull);
      expect(p.rows.single.confirmedOrders, isNull);
      expect(p.skipped, 0);
      expect(p.nextCursor, isNull);
    });

    test('a hostile value is cleaned: no direction or control characters, cut short, nothing left is «—»', () {
      final p = HubPage.fromJson(HubDoor.videos, page([
        {'number': 'RDY\u202E01\u2069_V1', 'productCode': '\u202E\u2069', 'status': 'x' * 5000, 'basis': 'a\u0000b'},
      ]));
      expect(p.rows.single.number, 'RDY01_V1');
      expect(p.rows.single.productCode, isNull);
      expect(p.rows.single.status, hasLength(64));
      expect(p.rows.single.basis, 'ab');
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
      expect(hubCountryWord('SY'), S.hubCountriesSY);
      expect(hubCountryWord('XX'), 'XX');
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
  });

  testWidgets('loading: a skeleton, never a blank screen', (tester) async {
    final gate = Completer<ApiResult<Map<String, dynamic>>>();
    final api = quietApi()..doors[videosPath] = gate;
    await openHub(tester, api, settle: false);
    expect(find.byType(SkeletonView), findsOneWidget);
    gate.complete(Ok(page([])));
    await tester.pumpAndSettle();
    expect(find.byType(SkeletonView), findsNothing);
  });

  testWidgets('the video bank: rows with their words, a missing day is «—»', (tester) async {
    final api = quietApi()..doors[videosPath] = page([video('RDY01_V001', status: 'winner', updated: '2026-12-02T09:00:00Z'), video('RDY01_V002', created: null)], skipped: 2);
    await openHub(tester, api);
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text(S.hubStatusesWinner), findsOneWidget);
    expect(find.text(S.hubStatusesReady), findsOneWidget);
    expect(find.text('2026-12-01'), findsOneWidget);
    expect(find.text('2026-12-02'), findsOneWidget);
    expect(find.text('—'), findsWidgets);
    expect(find.text('${S.hubSkippedNote} 2'), findsOneWidget);
    expect(find.text(S.hubMore), findsNothing, reason: 'no next page, no button');
  });

  testWidgets('«كمان» adds the next page under the rows; a failed one keeps the rows and says why', (tester) async {
    final api = quietApi()
      ..doors[videosPath] = page([video('RDY01_V001')], next: 'c1')
      ..doors['/api/hub/videos?cursor=c1&limit=50'] = page([video('RDY01_V002')], next: 'c2')
      ..doors['/api/hub/videos?cursor=c2&limit=50'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_throttled'));
    await openHub(tester, api);
    await tester.tap(find.text(S.hubMore));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text('RDY01_V002'), findsOneWidget);
    await tester.ensureVisible(find.text(S.hubMore));
    await tester.tap(find.text(S.hubMore));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V001'), findsOneWidget, reason: 'the rows stay');
    expect(find.text(S.hubErrorsHubThrottled), findsOneWidget);
  });

  testWidgets('not linked yet, not built yet, and nothing in the list each have their own words', (tester) async {
    final api = quietApi()
      ..doors[videosPath] = {'linked': false}
      ..doors[resultsPath] = {'linked': true, 'available': false, 'reason': 'not_built'};
    await openHub(tester, api);
    expect(find.text(S.hubUnlinked), findsOneWidget);
    expect(find.byType(ErrorView), findsNothing, reason: 'not linked is not a failure');
    await tester.tap(find.text(S.hubResultsTitle));
    await tester.pumpAndSettle();
    expect(find.text(S.hubNotBuilt), findsOneWidget);
    expect(find.byType(ErrorView), findsNothing, reason: 'not built is not a failure');
  });

  testWidgets('empty says so', (tester) async {
    await openHub(tester, quietApi());
    expect(find.text(S.hubEmpty), findsOneWidget);
  });

  testWidgets('the results: verdict and orders as the media buyer said them, missing «—», and the display-only line', (tester) async {
    final api = quietApi()
      ..doors[resultsPath] = page([
        {'number': 'A_V001', 'productCode': 'A', 'country': 'SY', 'verdict': null, 'confirmedOrders': null, 'decidedOn': null, 'basis': null},
        {'number': 'A_V002', 'productCode': 'A', 'country': 'JO', 'verdict': 'succeeded', 'confirmedOrders': 0, 'decidedOn': '2026-12-10', 'basis': 'owner_rule_v2'},
      ], displayOnly: true);
    await openHub(tester, api);
    await tester.tap(find.text(S.hubResultsTitle));
    await tester.pumpAndSettle();
    expect(find.text(S.hubDisplayOnly), findsOneWidget);
    expect(find.text(S.hubVerdictsSucceeded), findsOneWidget);
    expect(find.text('—'), findsWidgets);
    expect(find.text('0'), findsOneWidget, reason: 'a real zero stays a zero');
    expect(find.text('2026-12-10'), findsOneWidget);
  });

  testWidgets('a failure says what it is in the site\'s words and the retry button asks again', (tester) async {
    final api = quietApi()..doors[videosPath] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_denied'));
    await openHub(tester, api);
    expect(find.text(S.hubErrorsHubDenied), findsOneWidget);
    api.doors[videosPath] = page([video('RDY01_V009')]);
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V009'), findsOneWidget);
    expect(find.text(S.hubErrorsHubDenied), findsNothing);
  });

  testWidgets('no line: the line\'s own sentence with retry; a 200 that is not an answer is «not understood»', (tester) async {
    final api = quietApi()..doors[videosPath] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
    await openHub(tester, api);
    expect(find.text(S.phoneNetOffline), findsOneWidget);
    api.doors[videosPath] = <String, dynamic>{};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneNetUnreadable), findsOneWidget);
  });

  testWidgets('at twice the text size nothing overflows', (tester) async {
    final api = quietApi()
      ..doors[videosPath] = page([video('RDY01_V001', status: 'winner', updated: '2026-12-02T09:00:00Z')], next: 'c1', skipped: 1)
      ..doors[resultsPath] = page([
        {'number': 'RDY01_V001', 'productCode': 'RDY01', 'country': 'SY', 'verdict': 'wronged_twice', 'confirmedOrders': 12, 'decidedOn': '2026-12-10', 'basis': 'owner_rule_v2'},
      ], displayOnly: true);
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openHub(tester, api);
    await tester.tap(find.text(S.hubResultsTitle));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('a 200 that has no valid shape is «not understood», never «empty»', (tester) async {
    final api = quietApi()..doors[videosPath] = <String, dynamic>{'items': 'x'};
    await openHub(tester, api);
    expect(find.text(S.phoneNetUnreadable), findsOneWidget);
    expect(find.text(S.hubEmpty), findsNothing);
    api.doors[videosPath] = <String, dynamic>{'linked': true, 'available': true};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneNetUnreadable), findsOneWidget);
  });

  testWidgets('a «كمان» answer that comes after a refresh is ignored, and the button waits while it loads', (tester) async {
    final gate = Completer<ApiResult<Map<String, dynamic>>>();
    final api = quietApi()
      ..doors[videosPath] = page([video('RDY01_V001')], next: 'c1')
      ..doors['/api/hub/videos?cursor=c1&limit=50'] = gate;
    await openHub(tester, api);
    await tester.tap(find.text(S.hubMore));
    await tester.pump();
    final waiting = tester.widget<OutlinedButton>(find.byType(OutlinedButton));
    expect(waiting.onPressed, isNull, reason: 'one «كمان» at a time');
    // a fresh read (pull-to-refresh) comes in while the old «كمان» is still out
    api.doors[videosPath] = page([video('RDY01_V009')]);
    final container = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await container.read(hubVideosProvider.notifier).load();
    gate.complete(Ok(page([video('RDY01_V002')])));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V009'), findsOneWidget);
    expect(find.text('RDY01_V002'), findsNothing, reason: 'the old answer must not come back over the fresh list');
    expect(find.text('RDY01_V001'), findsNothing);
  });

  testWidgets('a refresh that fails keeps the rows and says why above them', (tester) async {
    final api = quietApi()..doors[videosPath] = page([video('RDY01_V001')]);
    await openHub(tester, api);
    api.doors[videosPath] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.server, 'x', status: 502, code: 'hub_unreachable'));
    final container = ProviderScope.containerOf(tester.element(find.byType(Scaffold).first));
    await container.read(hubVideosProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V001'), findsOneWidget);
    expect(find.text(S.hubErrorsHubUnreachable), findsOneWidget);
  });

  testWidgets('switching tabs does not read again and does not lose what «كمان» added', (tester) async {
    final api = quietApi()
      ..doors[videosPath] = page([video('RDY01_V001')], next: 'c1')
      ..doors['/api/hub/videos?cursor=c1&limit=50'] = page([video('RDY01_V002')]);
    await openHub(tester, api);
    await tester.tap(find.text(S.hubMore));
    await tester.pumpAndSettle();
    final before = api.asked.where((a) => a.startsWith('/api/hub/videos')).length;
    await tester.tap(find.text(S.hubResultsTitle));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.hubVideosTitle));
    await tester.pumpAndSettle();
    expect(find.text('RDY01_V002'), findsOneWidget);
    expect(api.asked.where((a) => a.startsWith('/api/hub/videos')).length, before);
  });

  testWidgets('nothing is asked on a timer (the server keeps the answer)', (tester) async {
    final api = quietApi();
    await openHub(tester, api);
    final before = api.asked.where((a) => a.startsWith('/api/hub/')).length;
    await tester.pump(const Duration(minutes: 2));
    expect(api.asked.where((a) => a.startsWith('/api/hub/')).length, before);
  });
}

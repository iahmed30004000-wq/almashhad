import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/board/board_data.dart';
import 'package:mashhad/src/board/board_state.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mashhad/src/ui/feed_view.dart';

import 'support/fakes.dart';

Map<String, dynamic> job(String id, String status, {String label = 'تنزيل', String? ref, String? handKind, String? handReason}) =>
    {'id': id, 'type': 'download', 'label': label, 'status': status, 'role': 'hermes', 'ref': ref, 'attempts': 2, 'handKind': handKind, 'handReason': handReason, 'putAt': '2026-12-13T09:00:00.000Z'};

FakeApi boardApi({List<Map<String, dynamic>> hand = const [], List<Map<String, dynamic>> recent = const []}) => FakeApi()
  ..doors['/api/jobs/summary'] = {'summary': {'queued': 3, 'running': 1, 'needs_hand': hand.length, 'done': 12}}
  ..doors['/api/jobs?limit=30&status=needs_hand'] = {'jobs': hand}
  ..doors['/api/jobs?limit=10'] = {'jobs': recent};

Future<void> openBoard(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsBoard)));
  await tester.pumpAndSettle();
}

void main() {
  test('a job and the counts are read defensively', () {
    final j = JobView.fromJson({'id': 'a', 'type': 'cut', 'status': 'needs_hand', 'handKind': 'stuck', 'attempts': '3', 'ref': 5});
    expect(j.label, 'cut', reason: 'no Arabic label: the type');
    expect(j.attempts, 3);
    expect(j.ref, isNull);
    expect(j.stuck, isTrue);
    final empty = JobCounts.fromJson(const {});
    expect([empty.queued, empty.running, empty.needsHand, empty.done], [0, 0, 0, 0]);
  });

  testWidgets('the board shows the four numbers, the jobs that need a hand, and the latest jobs', (tester) async {
    final api = boardApi(
      hand: [job('h1', 'needs_hand', label: 'قص قطع', ref: 'L12', handKind: 'failed', handReason: 'الملف ما انفتح'), job('h2', 'needs_hand', label: 'تنزيل', handKind: 'stuck')],
      recent: [job('r1', 'done', label: 'تصنيف وتسمية', ref: 'P4'), job('r2', 'queued')],
    );
    await openBoard(tester, api);
    for (final label in [S.boardCountsQueued, S.boardCountsRunning, S.boardCountsNeedsHand, S.boardCountsDone]) {
      expect(find.text(label), findsWidgets, reason: label);
    }
    expect(find.text('12'), findsOneWidget);
    expect(find.text(S.boardHandTitle), findsNWidgets(2), reason: 'the count tile and the section title');
    expect(find.text('الملف ما انفتح'), findsOneWidget);
    expect(find.text(S.boardReasonsStuck), findsOneWidget);
    expect(find.text(S.boardRequeue), findsNWidgets(2));
    await tester.scrollUntilVisible(find.text(S.boardRecent), 300, scrollable: find.byType(Scrollable).first);
    expect(find.text(S.boardRecent), findsOneWidget);
    expect(find.text(S.boardStatusesDone, skipOffstage: false), findsWidgets);
  });

  testWidgets('nothing needs a hand and no jobs yet: it says so, not a blank page', (tester) async {
    await openBoard(tester, boardApi());
    expect(find.text(S.boardNoHand), findsOneWidget);
    expect(find.text(S.boardNone), findsOneWidget);
  });

  testWidgets('first load failing shows the error with a retry that works', (tester) async {
    final api = FakeApi()..doors['/api/jobs/summary'] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
    await openBoard(tester, api);
    expect(find.text(S.phoneNetOffline), findsOneWidget);
    expect(find.text(S.phoneRetry), findsOneWidget);
    api.doors['/api/jobs/summary'] = {'summary': {'queued': 7}};
    api.doors['/api/jobs?limit=30&status=needs_hand'] = {'jobs': <Object>[]};
    api.doors['/api/jobs?limit=10'] = {'jobs': <Object>[]};
    await tester.tap(find.text(S.phoneRetry));
    await tester.pumpAndSettle();
    expect(find.text('7'), findsOneWidget);
    expect(find.text(S.phoneNetOffline), findsNothing);
  });

  testWidgets('a failed refresh keeps the old data and says the site\'s sentence', (tester) async {
    final api = boardApi(recent: [job('r1', 'done', label: 'تصنيف وتسمية')]);
    await openBoard(tester, api);
    expect(find.text('تصنيف وتسمية'), findsOneWidget);
    api.doors['/api/jobs/summary'] = Err<Map<String, dynamic>>(failure(FailureKind.slow, S.phoneNetSlow));
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(boardProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text(S.boardLoadFailed), findsOneWidget);
    expect(find.text('تصنيف وتسمية'), findsOneWidget);
  });

  testWidgets('requeue is one tap and reads the board again; cancel asks first', (tester) async {
    final api = boardApi(hand: [job('h1', 'needs_hand', label: 'قص قطع', handKind: 'failed', handReason: 'x')]);
    api.doors['POST /api/jobs/h1/requeue'] = {'job': job('h1', 'queued')};
    api.doors['POST /api/jobs/h1/cancel'] = {'job': job('h1', 'canceled')};
    await openBoard(tester, api);
    final before = api.asked.where((a) => a == '/api/jobs/summary').length;
    await tester.tap(find.text(S.boardRequeue));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/jobs/h1/requeue'));
    expect(api.asked.where((a) => a == '/api/jobs/summary').length, before + 1);
    // cancel: the question first, «no» does nothing
    await tester.tap(find.widgetWithText(OutlinedButton, S.boardCancel));
    await tester.pumpAndSettle();
    await tester.tap(find.text(S.back));
    await tester.pumpAndSettle();
    expect(api.asked, isNot(contains('POST /api/jobs/h1/cancel')));
    await tester.tap(find.widgetWithText(OutlinedButton, S.boardCancel));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, S.boardCancel));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/jobs/h1/cancel'));
  });

  testWidgets('a refused action shows the site\'s own sentence on the card', (tester) async {
    final api = boardApi(hand: [job('h1', 'needs_hand', label: 'قص قطع', handKind: 'failed', handReason: 'x')]);
    api.doors['POST /api/jobs/h1/requeue'] = Err<Map<String, dynamic>>(const ApiFailure(FailureKind.other, 'x', status: 409, code: 'bad_state'));
    await openBoard(tester, api);
    await tester.tap(find.text(S.boardRequeue));
    await tester.pumpAndSettle();
    expect(find.text(S.boardErrorsBadState), findsOneWidget);
  });

  testWidgets('a 401 on the board ends the session and returns to sign-in', (tester) async {
    final api = boardApi();
    await openBoard(tester, api);
    api.doors['/api/jobs/summary'] = Err<Map<String, dynamic>>(failure(FailureKind.signedOut, S.phoneSessionEnded));
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(boardProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    expect(find.text(S.phoneSessionEnded), findsOneWidget);
  });

  testWidgets('a job opens in full on tap', (tester) async {
    final api = boardApi(recent: [job('r1', 'done', label: 'تصنيف وتسمية', ref: 'P4')]);
    await openBoard(tester, api);
    await tester.tap(find.text('تصنيف وتسمية'));
    await tester.pumpAndSettle();
    expect(find.text(S.phoneJobAttempts), findsOneWidget);
    expect(find.text(S.boardRolesHermes), findsOneWidget);
  });

  testWidgets('a late answer of an older load never replaces a newer one', (tester) async {
    final api = boardApi();
    await openBoard(tester, api);
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/jobs/summary'] = slow;
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    final first = container.read(boardProvider.notifier).load();
    await tester.pump();
    api.doors['/api/jobs/summary'] = {'summary': {'queued': 41}};
    await container.read(boardProvider.notifier).load();
    slow.complete(const Ok({'summary': {'queued': 5}}));
    await first;
    await tester.pumpAndSettle();
    expect(find.text('41'), findsOneWidget);
    expect(find.text('5'), findsNothing);
  });

  testWidgets('closing a job by hand asks first, then posts an empty JSON object to that job only', (tester) async {
    final api = boardApi(hand: [job('h1', 'needs_hand', label: 'قص قطع', ref: 'L12', handKind: 'failed', handReason: 'x'), job('h2', 'needs_hand', label: 'تنزيل', ref: 'L13', handKind: 'failed', handReason: 'y')]);
    api.doors['POST /api/jobs/h2/done'] = {'job': job('h2', 'done')};
    await openBoard(tester, api);
    await tester.tap(find.widgetWithText(OutlinedButton, S.boardDoneByHand).last);
    await tester.pumpAndSettle();
    expect(find.textContaining('تنزيل · L13'), findsOneWidget, reason: 'the question names the job and its ref');
    expect(api.asked.where((a) => a.startsWith('POST')), isEmpty);
    await tester.tap(find.widgetWithText(TextButton, S.boardDoneByHand));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/jobs/h2/done'));
    expect(api.asked, isNot(contains('POST /api/jobs/h1/done')));
    expect(api.posted.single, <String, Object?>{});
  });

  testWidgets('a job id is encoded into the path, and a job without an id is not shown', (tester) async {
    final api = boardApi(hand: [job('a/b?c', 'needs_hand', label: 'غريبة', handKind: 'failed', handReason: 'x'), {'type': 'cut', 'status': 'needs_hand', 'label': 'بلا رقم'}]);
    api.doors['POST /api/jobs/a%2Fb%3Fc/requeue'] = {'job': job('a/b?c', 'queued')};
    await openBoard(tester, api);
    expect(find.text('بلا رقم'), findsNothing);
    await tester.tap(find.text(S.boardRequeue));
    await tester.pumpAndSettle();
    expect(api.asked, contains('POST /api/jobs/a%2Fb%3Fc/requeue'));
  });

  testWidgets('a refresh that throws keeps the old data and says so', (tester) async {
    final api = boardApi(recent: [job('r1', 'done', label: 'تصنيف وتسمية')]);
    await openBoard(tester, api);
    api.doors['/api/jobs/summary'] = 'not a door answer';
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(boardProvider.notifier).load();
    await tester.pumpAndSettle();
    expect(find.text('تصنيف وتسمية'), findsOneWidget);
  });

  testWidgets('the board asks again every poll interval while it is on top, and not while a round is running', (tester) async {
    final api = boardApi();
    await openBoard(tester, api);
    int rounds() => api.asked.where((a) => a == '/api/jobs/summary').length;
    final before = rounds();
    await tester.pump(pollEvery + const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(rounds(), before + 1);
    // a round that does not answer: the next tick does not start another
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/jobs/summary'] = slow;
    await tester.pump(pollEvery + const Duration(seconds: 1));
    final during = rounds();
    await tester.pump(pollEvery + const Duration(seconds: 1));
    expect(rounds(), during, reason: 'one round at a time');
    slow.complete(const Ok({'summary': {}}));
    await tester.pumpAndSettle();
  });

  testWidgets('a hidden tab does not poll', (tester) async {
    final api = boardApi();
    await openBoard(tester, api);
    await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsMe)));
    await tester.pumpAndSettle();
    final before = api.asked.length;
    await tester.pump(pollEvery * 2);
    expect(api.asked.length, before);
  });

  testWidgets('the board is forgotten when the person signs out', (tester) async {
    final api = boardApi(recent: [job('r1', 'done', label: 'تصنيف وتسمية')]);
    await openBoard(tester, api);
    final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
    await container.read(sessionProvider.notifier).signOut();
    await tester.pumpAndSettle();
    expect(find.text(S.loginSubmit), findsOneWidget);
    // ignore: deprecated_member_use
    expect(container.exists(boardProvider), isFalse, reason: 'autoDispose: nothing of the last person stays in memory');
  });
}

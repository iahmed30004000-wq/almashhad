import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/net/mashhad_api.dart';
import 'package:mashhad/src/providers.dart';

import 'support/fakes.dart';

ProviderContainer containerOf(FakeApi api) {
  final c = ProviderContainer(overrides: [mashhadApiProvider.overrideWithValue(api)]);
  addTearDown(c.dispose);
  return c;
}

Future<SessionState> settled(ProviderContainer c) async {
  c.read(sessionProvider);
  await Future<void>.delayed(Duration.zero);
  await Future<void>.delayed(Duration.zero);
  return c.read(sessionProvider);
}

void main() {
  test('starts on the splash, then goes in when the server knows the session', () async {
    final c = containerOf(FakeApi());
    expect(c.read(sessionProvider).gate, Gate.starting);
    final s = await settled(c);
    expect(s.gate, Gate.inside);
    expect(s.email, 'owner@example.test');
  });

  test('no session: the sign-in screen', () async {
    final c = containerOf(FakeApi(meResult: Err(failure(FailureKind.signedOut))));
    expect((await settled(c)).gate, Gate.signedOut);
  });

  test('offline with a saved session: stays in and says it is offline', () async {
    final c = containerOf(FakeApi(meResult: Err(failure(FailureKind.offline)), saved: true));
    final s = await settled(c);
    expect(s.gate, Gate.inside);
    expect(s.offline, isTrue);
  });

  test('offline with nothing saved: the sign-in screen', () async {
    final c = containerOf(FakeApi(meResult: Err(failure(FailureKind.offline))));
    expect((await settled(c)).gate, Gate.signedOut);
  });

  test('open mode (a server without sign-in): in, no email', () async {
    final c = containerOf(FakeApi(meResult: const Ok(Me(open: true))));
    final s = await settled(c);
    expect(s.gate, Gate.inside);
    expect(s.email, isNull);
  });

  test('sign-in: a refusal changes nothing, a success opens the gate', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)), loginResult: Err(failure(FailureKind.badCredentials, 'x')));
    final c = containerOf(api);
    await settled(c);
    final bad = await c.read(sessionProvider.notifier).signIn('a@b.test', 'nope');
    expect(bad, isA<Err<void>>());
    expect(c.read(sessionProvider).gate, Gate.signedOut);
    api
      ..loginResult = const Ok<void>(null)
      ..meResult = const Ok(Me(email: 'a@b.test'));
    final good = await c.read(sessionProvider.notifier).signIn('a@b.test', 'pw');
    expect(good, isA<Ok<void>>());
    expect(c.read(sessionProvider).gate, Gate.inside);
    expect(c.read(sessionProvider).email, 'a@b.test');
  });

  test('sign-out tells the server, forgets the session on the phone and returns to sign-in', () async {
    final api = FakeApi();
    final c = containerOf(api);
    await settled(c);
    await c.read(sessionProvider.notifier).signOut();
    expect(api.logoutCalls, 1);
    expect(api.clears, 1);
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a 401 from anywhere ends the session and the reason is said once', () async {
    final api = FakeApi();
    final c = containerOf(api);
    await settled(c);
    await c.read(sessionProvider.notifier).expired(failure(FailureKind.signedOut, 'انتهت'));
    expect(c.read(sessionProvider).gate, Gate.signedOut);
    expect(c.read(sessionProvider).endedBecause, 'انتهت');
    c.read(sessionProvider.notifier).consumeEndedReason();
    expect(c.read(sessionProvider).endedBecause, isNull);
  });

  test('refresh from the offline banner: success clears the offline mark', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.offline)), saved: true);
    final c = containerOf(api);
    await settled(c);
    api.meResult = const Ok(Me(email: 'a@b.test'));
    await c.read(sessionProvider.notifier).refresh();
    expect(c.read(sessionProvider).offline, isFalse);
    expect(c.read(sessionProvider).email, 'a@b.test');
  });

  test('a 401 at start clears the dead cookie, so an offline restart does not let it in', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)), saved: true);
    final c = containerOf(api);
    expect((await settled(c)).gate, Gate.signedOut);
    expect(api.clears, 1);
    expect(api.saved, isFalse);
  });

  test('the phone\'s storage failing at start never leaves the splash up', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.offline)))..throwOnHasSession = true;
    final c = containerOf(api);
    expect((await settled(c)).gate, Gate.signedOut);
  });

  testWidgets('the phone\'s storage hanging at start leaves the splash after its deadline', (tester) async {
    final api = FakeApi(meResult: Err(failure(FailureKind.offline)))..hangOnHasSession = true;
    final c = containerOf(api);
    c.read(sessionProvider);
    await tester.pump();
    expect(c.read(sessionProvider).gate, Gate.starting);
    await tester.pump(SessionController.storageDeadline + const Duration(seconds: 1));
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a sign-out with no line parks the old cookie; a server answer or a signed-out phone parks nothing', () async {
    final offline = FakeApi()..logoutResult = Err(failure(FailureKind.offline));
    final c = containerOf(offline);
    await settled(c);
    await c.read(sessionProvider.notifier).signOut();
    expect(offline.parks, 1);
    expect(c.read(sessionProvider).gate, Gate.signedOut, reason: 'the phone forgets at once, line or no line');

    final answered = FakeApi()..logoutResult = Err(failure(FailureKind.server));
    final c2 = containerOf(answered);
    await settled(c2);
    await c2.read(sessionProvider.notifier).signOut();
    expect(answered.parks, 0);

    final fine = FakeApi();
    final c3 = containerOf(fine);
    await settled(c3);
    await c3.read(sessionProvider.notifier).signOut();
    expect(fine.parks, 0);
  });

  test('a parked sign-out is told to the server at start, and BEFORE a sign-in (its logout ends every session, so never after)', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)));
    final c = containerOf(api);
    await settled(c);
    for (var i = 0; i < 5; i++) {
      await Future<void>.delayed(Duration.zero);
    }
    expect(api.events, ['retry']);
    api.meResult = null;
    await c.read(sessionProvider.notifier).signIn('owner@example.test', 'x');
    await Future<void>.delayed(Duration.zero);
    expect(api.events, ['retry', 'retry', 'login'], reason: 'the retry comes first, nothing after the login');
  });

  test('at start the retry runs only when the person ends up signed out, after the decision, on every path', () async {
    final cases = <(String, FakeApi, int)>[
      ('session fine', FakeApi(), 0),
      ('session dead', FakeApi(meResult: Err(failure(FailureKind.signedOut))), 1),
      ('no line, a saved session', FakeApi(meResult: Err(failure(FailureKind.offline)), saved: true), 0),
      ('no line, nothing saved', FakeApi(meResult: Err(failure(FailureKind.offline))), 1),
      ('keystore throws', FakeApi(meResult: Err(failure(FailureKind.offline)))..throwOnHasSession = true, 1),
    ];
    for (final (name, api, expected) in cases) {
      final c = containerOf(api);
      api.gateNow = () => c.read(sessionProvider).gate;
      await settled(c);
      for (var i = 0; i < 5; i++) {
        await Future<void>.delayed(Duration.zero);
      }
      expect(api.retries, expected, reason: name);
      if (expected == 1) expect(api.gatesAtRetry.single, Gate.signedOut, reason: '$name: after the decision, never before');
    }
  });

  testWidgets('a sign-out whose parking hangs on the keystore still closes the gate', (tester) async {
    final api = FakeApi()..logoutResult = Err(failure(FailureKind.offline));
    final c = containerOf(api);
    c.read(sessionProvider);
    await tester.pump();
    api.hangOnPark = true;
    final out = c.read(sessionProvider.notifier).signOut();
    await tester.pump(SessionController.storageDeadline + const Duration(seconds: 1));
    await out;
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a proxy\'s 502 or 429 on sign-out also parks; the server\'s own refusal does not', () async {
    for (final (kind, status, parks) in [(FailureKind.server, 502, 1), (FailureKind.other, 429, 1), (FailureKind.forbidden, 403, 0)]) {
      final api = FakeApi()..logoutResult = Err(ApiFailure(kind, 'x', status: status));
      final c = containerOf(api);
      await settled(c);
      await c.read(sessionProvider.notifier).signOut();
      expect(api.parks, parks, reason: '$status');
    }
  });

  testWidgets('a stalled keystore never holds a sign-out or a dead session', (tester) async {
    final api = FakeApi();
    final c = containerOf(api);
    c.read(sessionProvider);
    await tester.pump();
    expect(c.read(sessionProvider).gate, Gate.inside);
    api.hangOnClear = true;
    final out = c.read(sessionProvider.notifier).signOut();
    await tester.pump(SessionController.storageDeadline + const Duration(seconds: 1));
    await out;
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  testWidgets('a dead cookie at start with a stalled keystore still lands on sign-in', (tester) async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)), saved: true)..hangOnClear = true;
    final c = containerOf(api);
    c.read(sessionProvider);
    await tester.pump();
    await tester.pump(SessionController.storageDeadline + const Duration(seconds: 1));
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('sign-out closes the gate even if forgetting the session throws', () async {
    final api = FakeApi();
    final c = containerOf(api);
    await settled(c);
    api.throwOnClear = true;
    await c.read(sessionProvider.notifier).signOut();
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a refresh still in flight cannot bring a signed-out person back in', () async {
    final api = FakeApi();
    final c = containerOf(api);
    await settled(c);
    final gate = Completer<ApiResult<Me>>();
    api.meGate = gate;
    final pending = c.read(sessionProvider.notifier).refresh();
    await c.read(sessionProvider.notifier).signOut();
    gate.complete(const Ok(Me(email: 'late@example.test')));
    await pending;
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a good login whose cookie did not stick (me says 401) does not let the person in', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)));
    final c = containerOf(api);
    await settled(c);
    final r = await c.read(sessionProvider.notifier).signIn('a@b.test', 'pw');
    expect(r, isA<Err<void>>());
    expect(c.read(sessionProvider).gate, Gate.signedOut);
  });

  test('a good login then a network error lets the person in, offline', () async {
    final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)));
    final c = containerOf(api);
    await settled(c);
    api.meResult = Err(failure(FailureKind.offline));
    final r = await c.read(sessionProvider.notifier).signIn('a@b.test', 'pw');
    expect(r, isA<Ok<void>>());
    expect(c.read(sessionProvider).gate, Gate.inside);
    expect(c.read(sessionProvider).offline, isTrue);
  });
}

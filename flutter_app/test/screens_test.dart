import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/auth/session.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/net/mashhad_api.dart';
import 'package:mashhad/src/providers.dart';
import 'package:mashhad/src/shell/router.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

Future<void> open(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2200);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [
      mashhadApiProvider.overrideWithValue(api),
      appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test')),
      appVersionProvider.overrideWith((ref) => '1.2.3+4'),
    ],
    child: const MashhadApp(),
  ));
  await tester.pumpAndSettle();
}

Future<void> signIn(WidgetTester tester, {String email = 'owner@example.test', String password = 'pw'}) async {
  await tester.enterText(find.byType(TextField).at(0), email);
  await tester.enterText(find.byType(TextField).at(1), password);
}

void main() {
  setUp(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.textInput, (call) async => null));

  group('gateRedirect', () {
    test('where a person may stand', () {
      expect(gateRedirect(Gate.starting, '/universe'), splashPath);
      expect(gateRedirect(Gate.starting, splashPath), isNull);
      expect(gateRedirect(Gate.signedOut, '/board'), signInPath);
      expect(gateRedirect(Gate.signedOut, signInPath), isNull);
      expect(gateRedirect(Gate.inside, signInPath), homePath);
      expect(gateRedirect(Gate.inside, splashPath), homePath);
      expect(gateRedirect(Gate.inside, '/bank'), isNull);
    });
  });

  group('sign-in', () {
    testWidgets('right to left, in the site\'s words, and signed-out people land here', (tester) async {
      await open(tester, FakeApi(meResult: Err(failure(FailureKind.signedOut))));
      expect(find.text(S.loginEmail), findsOneWidget);
      expect(find.text(S.loginPassword), findsOneWidget);
      expect(find.text(S.loginSubmit), findsOneWidget);
      expect(find.text(S.phoneUntested), findsOneWidget);
      final dir = Directionality.of(tester.element(find.text(S.loginSubmit)));
      expect(dir, TextDirection.rtl);
    });

    testWidgets('empty fields are said before any call', (tester) async {
      final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)));
      await open(tester, api);
      await tester.tap(find.text(S.loginSubmit));
      await tester.pumpAndSettle();
      expect(find.text(S.loginEmpty), findsOneWidget);
      expect(api.loginCalls, 0);
    });

    testWidgets('a wrong password: the sentence shows, the password is cleared, and the button works again', (tester) async {
      final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)), loginResult: Err(failure(FailureKind.badCredentials, S.loginBad)));
      await open(tester, api);
      await signIn(tester, password: 'wrong');
      await tester.tap(find.text(S.loginSubmit));
      await tester.pumpAndSettle();
      expect(find.text(S.loginBad), findsOneWidget);
      expect((tester.widget(find.byType(TextField).at(1)) as TextField).controller!.text, isEmpty);
      expect(find.text(S.loginSubmit), findsOneWidget);
      expect(api.loginCalls, 1);
    });

    testWidgets('while the call runs the button shows it and cannot be pressed twice', (tester) async {
      final gate = Completer<ApiResult<void>>();
      final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)))..loginGate = gate;
      await open(tester, api);
      await signIn(tester);
      await tester.tap(find.text(S.loginSubmit));
      await tester.pump();
      expect(find.text(S.phoneSigningIn), findsOneWidget);
      await tester.tap(find.text(S.phoneSigningIn), warnIfMissed: false);
      await tester.pump();
      expect(api.loginCalls, 1);
      api.meResult = const Ok(Me(email: 'owner@example.test'));
      gate.complete(const Ok<void>(null));
      await tester.pumpAndSettle();
      expect(find.text(S.phoneComing), findsOneWidget);
    });

    testWidgets('too many tries and no connection say their own sentences', (tester) async {
      final api = FakeApi(meResult: Err(failure(FailureKind.signedOut)), loginResult: Err(failure(FailureKind.throttled, S.loginThrottled)));
      await open(tester, api);
      await signIn(tester);
      await tester.tap(find.text(S.loginSubmit));
      await tester.pumpAndSettle();
      expect(find.text(S.loginThrottled), findsOneWidget);
      api.loginResult = Err(failure(FailureKind.offline, S.loginNet));
      await tester.tap(find.text(S.loginSubmit));
      await tester.pumpAndSettle();
      expect(find.text(S.loginNet), findsOneWidget);
      expect(find.text(S.loginThrottled), findsNothing);
    });

    testWidgets('a session that ended says why, once', (tester) async {
      final api = FakeApi();
      await open(tester, api);
      final container = ProviderScope.containerOf(tester.element(find.byType(NavigationBar)));
      await container.read(sessionProvider.notifier).expired(failure(FailureKind.signedOut, S.phoneSessionEnded));
      await tester.pumpAndSettle();
      expect(find.text(S.phoneSessionEnded), findsOneWidget);
      await signIn(tester);
      api.loginGate = Completer<ApiResult<void>>();
      await tester.tap(find.text(S.loginSubmit));
      await tester.pump();
      expect(find.text(S.phoneSessionEnded), findsNothing);
    });
  });

  group('inside', () {
    testWidgets('a signed-in person lands on the universe with the five places of the bar', (tester) async {
      await open(tester, FakeApi());
      expect(find.byType(NavigationBar), findsOneWidget);
      for (final label in [S.phoneTabsUniverse, S.phoneTabsBoard, S.phoneTabsBank, S.phoneTabsAssembler, S.phoneTabsMe]) {
        expect(find.descendant(of: find.byType(NavigationBar), matching: find.text(label)), findsOneWidget, reason: label);
      }
      expect(find.text(S.phoneComing), findsOneWidget);
      expect(find.text(S.phoneUntested), findsOneWidget);
    });

    testWidgets('each place opens on its own title', (tester) async {
      await open(tester, FakeApi());
      for (final label in [S.phoneTabsBoard, S.phoneTabsBank, S.phoneTabsAssembler]) {
        await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(label)));
        await tester.pumpAndSettle();
        expect(find.descendant(of: find.byType(AppBar), matching: find.text(label)), findsOneWidget, reason: label);
      }
    });

    testWidgets('«حسابي» shows who, where and which version, and signing out returns to sign-in after a confirm', (tester) async {
      final api = FakeApi();
      await open(tester, api);
      await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsMe)));
      await tester.pumpAndSettle();
      expect(find.text('owner@example.test'), findsOneWidget);
      expect(find.text('mashhad.example.test'), findsOneWidget);
      expect(find.text('1.2.3+4'), findsOneWidget);
      await tester.tap(find.widgetWithText(OutlinedButton, S.accountSignOut));
      await tester.pumpAndSettle();
      await tester.tap(find.text(S.phoneCancel));
      await tester.pumpAndSettle();
      expect(api.logoutCalls, 0);
      await tester.tap(find.widgetWithText(OutlinedButton, S.accountSignOut));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, S.accountSignOut));
      await tester.pumpAndSettle();
      expect(api.logoutCalls, 1);
      expect(find.text(S.loginSubmit), findsOneWidget);
    });

    testWidgets('offline at start: the app opens, says so, and the retry brings it back', (tester) async {
      final api = FakeApi(meResult: Err(failure(FailureKind.offline)), saved: true);
      await open(tester, api);
      await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(S.phoneTabsMe)));
      await tester.pumpAndSettle();
      expect(find.text(S.phoneNetOffline), findsOneWidget);
      api.meResult = const Ok(Me(email: 'owner@example.test'));
      await tester.tap(find.text(S.phoneRetry));
      await tester.pumpAndSettle();
      expect(find.text(S.phoneNetOffline), findsNothing);
      expect(find.text('owner@example.test'), findsOneWidget);
    });
  });
}

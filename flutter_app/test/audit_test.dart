import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:mashhad/src/ui/state_views.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

/// The last round: every place of the app, in the three states a person can meet (loading, nothing there, a failure), at twice the text size and on a
/// narrow phone. None of them may throw a layout error, none may be a blank page, and none may stay on a spinner once the answer has come.

/// A line that never answers: the screen must say it is loading, not freeze.
class HangApi extends FakeApi {
  @override
  Future<ApiResult<Map<String, dynamic>>> getJson(String path, {Map<String, String>? query}) => Completer<ApiResult<Map<String, dynamic>>>().future;
}

/// Every door answers with nothing in it.
FakeApi emptyApi() => FakeApi()
  ..doors['/api/products'] = {'products': <Object>[]}
  ..doors['/api/links'] = {'links': <Object>[]}
  ..doors['/api/jobs/downloads'] = {'counts': <String, Object>{}, 'notDownloaded': <Object>[], 'links': <Object>[]}
  ..doors['/api/jobs/summary'] = {'summary': <String, Object>{}}
  ..doors['/api/jobs'] = {'jobs': <Object>[]}
  ..doors['/api/pieces/summary'] = {'summary': <Object>[], 'types': <String, Object>{}, 'sources': <String, Object>{}}
  ..doors['/api/pieces/gap'] = {'products': <Object>[]}
  ..doors['/api/pieces'] = {'pieces': <Object>[], 'types': <String, Object>{}, 'sources': <String, Object>{}}
  ..doors['/api/pieces/combos'] = {'combos': <Object>[]}
  ..doors['/api/pieces/combos/counts'] = <String, dynamic>{}
  ..doors['/api/hub/videos'] = {'linked': true, 'available': true, 'items': <Object>[]}
  ..doors['/api/hub/test-results'] = {'linked': true, 'available': true, 'items': <Object>[]};

/// Every door fails the way a dead line does.
FakeApi failingApi() {
  final api = FakeApi();
  for (final p in ['/api/products', '/api/links', '/api/jobs/downloads', '/api/jobs/summary', '/api/jobs', '/api/pieces/summary', '/api/pieces/gap', '/api/pieces', '/api/pieces/combos', '/api/pieces/combos/counts', '/api/hub/videos', '/api/hub/test-results']) {
    api.doors[p] = Err<Map<String, dynamic>>(failure(FailureKind.offline, S.phoneNetOffline));
  }
  return api;
}

enum Place { universe, board, bank, assembler, me, hub }

String tabOf(Place p) => switch (p) {
      Place.universe => S.phoneTabsUniverse,
      Place.board => S.phoneTabsBoard,
      Place.bank => S.phoneTabsBank,
      Place.assembler => S.phoneTabsAssembler,
      Place.me || Place.hub => S.phoneTabsMe,
    };

Future<void> openAt(WidgetTester tester, FakeApi api, Place place, {required bool settle}) async {
  tester.view.physicalSize = const Size(720, 1600); // 320 × 711: a small phone
  tester.view.devicePixelRatio = 2.25;
  tester.platformDispatcher.textScaleFactorTestValue = 2.0;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test')), appVersionProvider.overrideWith((ref) => '1.2.3+4')],
    child: const MashhadApp(),
  ));
  // a silent line keeps the skeleton shimmering forever: pumpAndSettle would never return, so move by fixed steps
  Future<void> calm() async {
    if (settle) {
      await tester.pumpAndSettle();
      return;
    }
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 300));
    }
  }
  await calm();
  if (place != Place.universe) {
    await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(tabOf(place))));
    await calm();
  }
  if (place == Place.hub) {
    await tester.tap(find.text(S.hubTitle));
  }
  if (settle) {
    await tester.pumpAndSettle();
  } else {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
  }
}

bool onSpinner(WidgetTester tester) => find.byType(SkeletonView).evaluate().isNotEmpty || find.byType(CircularProgressIndicator).evaluate().isNotEmpty;

void main() {
  for (final place in Place.values) {
    group(place.name, () {
      testWidgets('loading: it says so while the line is silent, and nothing overflows', skip: place == Place.me, (tester) async { // «حسابي» reads nothing: nothing to wait for
        await openAt(tester, HangApi(), place, settle: false);
        expect(onSpinner(tester), isTrue, reason: 'a silent line shows a loading view, not a blank page');
        await tester.pump(const Duration(seconds: 30));
        expect(tester.takeException(), isNull);
        expect(onSpinner(tester), isTrue, reason: 'still loading, and still saying so');
      });

      testWidgets('nothing there: it says so in words, and nothing overflows', (tester) async {
        await openAt(tester, emptyApi(), place, settle: true);
        expect(tester.takeException(), isNull);
        expect(onSpinner(tester), isFalse, reason: 'the answer came: no spinner left');
        final words = find.descendant(of: find.byType(Scaffold), matching: find.byType(Text)).evaluate().where((e) => e.findAncestorWidgetOfExactType<NavigationBar>() == null);
        expect(words, isNotEmpty, reason: 'not a blank page: some words outside the tab bar');
      });

      testWidgets('a failure: the sentence and a retry, and nothing overflows', skip: place == Place.me, (tester) async {
        await openAt(tester, failingApi(), place, settle: true);
        expect(tester.takeException(), isNull);
        expect(onSpinner(tester), isFalse, reason: 'the failure came: no spinner left');
        expect(find.text(S.phoneRetry), findsWidgets, reason: 'a failure always has the way back');
      });
    });
  }

  testWidgets('board numbers: the four tiles, long labels wrapped, none cut at twice the text size', (tester) async {
    final api = emptyApi()..doors['/api/jobs/summary'] = {'summary': {'queued': 3, 'running': 1, 'needs_hand': 7, 'done': 1234}};
    await openAt(tester, api, Place.board, settle: true);
    expect(tester.takeException(), isNull);
    for (final label in [S.boardCountsQueued, S.boardCountsRunning, S.boardCountsNeedsHand, S.boardCountsDone]) {
      expect(find.text(label), findsWidgets, reason: label);
    }
    expect(find.text('1234'), findsOneWidget);
    // the two tiles of a row are as tall as each other
    final a = tester.getSize(find.ancestor(of: find.text(S.boardCountsQueued), matching: find.byType(Container)).first).height;
    final b = tester.getSize(find.ancestor(of: find.text(S.boardCountsRunning), matching: find.byType(Container)).first).height;
    expect(a, b);
  });
}

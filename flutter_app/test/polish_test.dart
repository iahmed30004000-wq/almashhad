import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/providers.dart';
import 'package:mashhad/src/ui/card_surface.dart';
import 'package:mashhad/src/ui/state_views.dart';
import 'package:material_ui/material_ui.dart';

import 'support/fakes.dart';

Future<void> open(WidgetTester tester, FakeApi api) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.75;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(ProviderScope(
    overrides: [mashhadApiProvider.overrideWithValue(api), appConfigProvider.overrideWithValue(AppConfig.parse('https://mashhad.example.test'))],
    child: const MashhadApp(),
  ));
}

void main() {
  testWidgets('the first load of a list shows the shape of the list, not a blank page; the data replaces it', (tester) async {
    final api = FakeApi();
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/products'] = slow;
    api.doors['/api/links?limit=200'] = {'links': <Object>[]};
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': <Object>[], 'links': <Object>[]};
    await open(tester, api);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.byType(SkeletonView), findsOneWidget);
    expect(find.bySemanticsLabel(S.phoneLoading), findsWidgets);
    slow.complete(Ok({'products': <Object>[]}));
    await tester.pumpAndSettle();
    expect(find.byType(SkeletonView), findsNothing);
  });

  testWidgets('with animations turned off the skeleton stands still (nothing keeps a frame running)', (tester) async {
    await tester.pumpWidget(const MediaQuery(
      data: MediaQueryData(disableAnimations: true),
      child: Directionality(textDirection: TextDirection.rtl, child: SkeletonView()),
    ));
    await tester.pumpAndSettle(const Duration(milliseconds: 100));
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('a card shows its ripple above its colour: the surface is a Material that holds the tap', (tester) async {
    var taps = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: CardSurface(onTap: () => taps++, child: const Text('x'))),
    ));
    expect(find.descendant(of: find.byType(CardSurface), matching: find.byType(Material)), findsWidgets);
    expect(find.descendant(of: find.byType(Material), matching: find.byType(InkWell)), findsOneWidget);
    await tester.tap(find.text('x'));
    expect(taps, 1);
  });
}

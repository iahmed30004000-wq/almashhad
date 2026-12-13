import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/app.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/theme/mashhad_theme.dart';
import 'package:mashhad/src/theme/palette.g.dart';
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
  testWidgets('the first load of a list shows the shape of the list, not a blank page; the data replaces it and nothing keeps running', (tester) async {
    final semantics = tester.ensureSemantics();
    final api = FakeApi();
    final slow = Completer<ApiResult<Map<String, dynamic>>>();
    api.doors['/api/products'] = slow;
    api.doors['/api/links?limit=200'] = {'links': <Object>[]};
    api.doors['/api/jobs/downloads?limit=200'] = {'notDownloaded': <Object>[], 'links': <Object>[]};
    await open(tester, api);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.byType(SkeletonView), findsOneWidget);
    final node = tester.getSemantics(find.byType(SkeletonView));
    expect(node.label, S.phoneLoading);
    expect(node.flagsCollection.isLiveRegion, isTrue);
    slow.complete(Ok({'products': <Object>[]}));
    await tester.pumpAndSettle();
    expect(find.byType(SkeletonView), findsNothing);
    semantics.dispose();
  });

  testWidgets('the skeleton breathes, stands still (fully there) when animations are turned off, and leaves no ticker behind', (tester) async {
    Widget host({required bool still, bool show = true}) => MediaQuery(
          data: MediaQueryData(disableAnimations: still),
          child: Directionality(textDirection: TextDirection.rtl, child: show ? const SkeletonView() : const SizedBox()),
        );
    await tester.pumpWidget(host(still: false));
    expect(tester.hasRunningAnimations, isTrue);
    await tester.pumpWidget(host(still: true));
    expect(tester.hasRunningAnimations, isFalse);
    expect(tester.widget<FadeTransition>(find.byType(FadeTransition)).opacity.value, 1.0);
    await tester.pumpWidget(host(still: false));
    expect(tester.hasRunningAnimations, isTrue);
    await tester.pumpWidget(host(still: false, show: false));
    expect(tester.hasRunningAnimations, isFalse);
    // starting with animations off: never runs, and is fully there from the first frame
    await tester.pumpWidget(host(still: true));
    expect(tester.hasRunningAnimations, isFalse);
    expect(tester.widget<FadeTransition>(find.byType(FadeTransition)).opacity.value, 1.0);
  });

  testWidgets('a card is one Material with the card colour and its border; the ripple lives inside it, and a card without a tap has none', (tester) async {
    var taps = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Column(children: [
          CardSurface(key: const Key('tappable'), borderColor: MashhadColors.gold, onTap: () => taps++, child: const Text('x')),
          const CardSurface(key: Key('still'), child: Text('y')),
        ]),
      ),
    ));
    final material = tester.widget<Material>(find.descendant(of: find.byKey(const Key('tappable')), matching: find.byType(Material)).first);
    expect(material.color, MashhadSurface.card);
    expect((material.shape! as RoundedRectangleBorder).side.color, MashhadColors.gold);
    expect(find.descendant(of: find.byKey(const Key('tappable')), matching: find.byType(InkWell)), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('still')), matching: find.byType(InkWell)), findsNothing);
    await tester.tap(find.text('x'));
    expect(taps, 1);
  });

  testWidgets('a card under right-to-left and twice the text size lays out without an error', (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Directionality(
        textDirection: TextDirection.rtl,
        child: MediaQuery(
          data: MediaQueryData(textScaler: TextScaler.linear(2)),
          child: Scaffold(body: CardSurface(child: Text('نص طويل نسبياً داخل بطاقة بنص مكبّر مرتين للتأكد من أن لا شي بيفيض'))),
        ),
      ),
    ));
    expect(tester.takeException(), isNull);
  });
}

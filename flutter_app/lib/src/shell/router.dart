import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../assembler/asm_screen.dart';
import '../assembler/asm_state.dart';
import '../auth/session.dart';
import '../bank/bank_screen.dart';
import '../board/board_screen.dart';
import '../catalog/catalog_screen.dart';
import '../hub/hub_screen.dart';
import '../universe/cluster_screen.dart';
import '../universe/library_screen.dart';
import '../auth/sign_in_screen.dart';
import 'me_screen.dart';
import 'nav_shell.dart';
import 'splash.dart';

const String splashPath = '/splash';
const String signInPath = '/sign-in';
const String homePath = '/universe';

/// Which address a person may be on, by where they stand. Pure: a test pins every row.
String? gateRedirect(Gate gate, String location) {
  switch (gate) {
    case Gate.starting:
      return location == splashPath ? null : splashPath;
    case Gate.signedOut:
      return location == signInPath ? null : signInPath;
    case Gate.inside:
      return (location == splashPath || location == signInPath || location == '/') ? homePath : null;
  }
}

/// The router follows the session: every change of the gate re-decides the address.
final routerProvider = Provider<GoRouter>((ref) {
  final changes = ValueNotifier<int>(0);
  late final GoRouter router;
  ref.listen<SessionState>(sessionProvider, (previous, next) {
    if (previous?.gate != next.gate) {
      changes.value++;
      // a sheet or dialog open over a screen (a link, a video, a question) must not stay over the sign-in page: close what is not a page of the router
      if (next.gate != Gate.inside) ref.invalidate(asmProductProvider);
      if (next.gate != Gate.inside) router.routerDelegate.navigatorKey.currentState?.popUntil((r) => r.settings is Page<Object?>);
    }
  });
  ref.onDispose(changes.dispose);
  router = GoRouter(
    initialLocation: splashPath,
    refreshListenable: changes,
    redirect: (context, state) => gateRedirect(ref.read(sessionProvider).gate, state.uri.path),
    routes: <RouteBase>[
      GoRoute(path: splashPath, builder: (context, state) => const SplashScreen()),
      GoRoute(path: signInPath, builder: (context, state) => const SignInScreen()),
      StatefulShellRoute.indexedStack(
        builder: (context, state, shell) => NavShell(shell: shell),
        branches: <StatefulShellBranch>[
          StatefulShellBranch(routes: [
            GoRoute(
              path: '/universe',
              builder: (context, state) => const CatalogScreen(),
              routes: [
                GoRoute(
                  path: 'cluster/:product',
                  builder: (context, state) => ClusterScreen(code: state.pathParameters['product'] ?? ''),
                  routes: [
                    GoRoute(path: 'library/:key', builder: (context, state) => LibraryScreen(code: state.pathParameters['product'] ?? '', library: state.pathParameters['key'] ?? '')),
                  ],
                ),
              ],
            ),
          ]),
          StatefulShellBranch(routes: [GoRoute(path: '/board', builder: (context, state) => const BoardScreen())]),
          StatefulShellBranch(routes: [GoRoute(path: '/bank', builder: (context, state) => const BankScreen())]),
          StatefulShellBranch(routes: [GoRoute(path: '/assembler', builder: (context, state) => const AsmScreen())]),
          StatefulShellBranch(routes: [
            GoRoute(
              path: '/me',
              builder: (context, state) => const MeScreen(),
              routes: [GoRoute(path: 'hub', builder: (context, state) => const HubScreen())],
            ),
          ]),
        ],
      ),
    ],
  );
  ref.onDispose(router.dispose);
  return router;
});

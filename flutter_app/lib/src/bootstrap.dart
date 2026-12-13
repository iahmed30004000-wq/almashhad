import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app.dart';
import 'config/app_config.dart';
import 'net/http_mashhad_api.dart';
import 'net/secure_cookie_storage.dart';
import 'net/session_cookie_jar.dart';
import 'providers.dart';

/// Starts the app: the address, the encrypted cookie jar, the doors. The first frame waits for nothing else (the version is read later, for «حسابي»).
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();
  final config = AppConfig.fromEnvironment();
  final storage = SecureCookieStorage();
  final jar = SessionCookieJar(storage: storage);
  final api = HttpMashhadApi(config: config, jar: jar, userAgent: 'MashhadApp (Flutter; android)', parked: storage);
  runApp(ProviderScope(
    overrides: [
      appConfigProvider.overrideWithValue(config),
      mashhadApiProvider.overrideWithValue(api),
    ],
    child: const MashhadApp(),
  ));
}

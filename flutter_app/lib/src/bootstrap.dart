import 'dart:async';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'app.dart';
import 'config/app_config.dart';
import 'net/http_mashhad_api.dart';
import 'net/secure_cookie_storage.dart';
import 'providers.dart';

/// Starts the app: the address, the encrypted cookie jar, the doors.
Future<void> bootstrap() async {
  WidgetsFlutterBinding.ensureInitialized();
  final config = AppConfig.fromEnvironment();
  final info = await PackageInfo.fromPlatform();
  final jar = PersistCookieJar(storage: SecureCookieStorage());
  final api = HttpMashhadApi(config: config, jar: jar, userAgent: 'MashhadApp/${info.version} (Flutter; android)');
  runApp(ProviderScope(
    overrides: [
      appConfigProvider.overrideWithValue(config),
      mashhadApiProvider.overrideWithValue(api),
      appVersionProvider.overrideWithValue('${info.version}+${info.buildNumber}'),
    ],
    child: const MashhadApp(),
  ));
}

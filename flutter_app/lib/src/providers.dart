import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'config/app_config.dart';
import 'net/mashhad_api.dart';

/// What `bootstrap` (or a test) puts in: the address, the doors, and the version line.
final appConfigProvider = Provider<AppConfig>((ref) => throw UnimplementedError('appConfigProvider is overridden at start'));
final mashhadApiProvider = Provider<MashhadApi>((ref) => throw UnimplementedError('mashhadApiProvider is overridden at start'));
/// The version line of «حسابي», read from the platform after the first frame.
final appVersionProvider = FutureProvider<String>((ref) async {
  final info = await PackageInfo.fromPlatform();
  return '${info.version}+${info.buildNumber}';
});

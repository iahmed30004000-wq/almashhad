import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'config/app_config.dart';
import 'net/mashhad_api.dart';

/// What `bootstrap` (or a test) puts in: the address, the doors, and the version line.
final appConfigProvider = Provider<AppConfig>((ref) => throw UnimplementedError('appConfigProvider is overridden at start'));
final mashhadApiProvider = Provider<MashhadApi>((ref) => throw UnimplementedError('mashhadApiProvider is overridden at start'));
final appVersionProvider = Provider<String>((ref) => '');

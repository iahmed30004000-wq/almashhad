import 'package:flutter_riverpod/misc.dart' show ProviderListenable;

import '../auth/session.dart';
import '../providers.dart';
import 'api_result.dart';

/// `ref.read` of a `Ref` or of a `WidgetRef`: the doors need nothing else of them.
typedef Reader = T Function<T>(ProviderListenable<T> provider);

/// The one way a screen asks the server for JSON: a 401 anywhere ends the session (the app returns to sign-in, saying why), every other failure comes
/// back to the screen as its Arabic sentence.
Future<ApiResult<Map<String, dynamic>>> askDoor(Reader read, String path, {Map<String, String>? query}) async {
  final r = await read(mashhadApiProvider).getJson(path, query: query);
  return _watch(read, r);
}

Future<ApiResult<Map<String, dynamic>>> sendDoor(Reader read, String path, Map<String, Object?> body) async {
  final r = await read(mashhadApiProvider).postJson(path, body);
  return _watch(read, r);
}

Future<ApiResult<Map<String, dynamic>>> _watch(Reader read, ApiResult<Map<String, dynamic>> r) async {
  if (r is Err<Map<String, dynamic>> && r.failure.signedOut) {
    await read(sessionProvider.notifier).expired(r.failure);
  }
  return r;
}

/// Reading a field that may be missing or of the wrong type never crashes a screen.
int intOf(Object? v, [int fallback = 0]) => v is int ? v : (v is num ? v.toInt() : (v is String ? (int.tryParse(v) ?? fallback) : fallback));
String? strOf(Object? v) => v is String && v.isNotEmpty ? v : null;
bool boolOf(Object? v) => v == true;
List<Map<String, dynamic>> listOf(Object? v) => v is List ? v.whereType<Map<String, dynamic>>().toList() : const <Map<String, dynamic>>[];
Map<String, dynamic> mapOf(Object? v) => v is Map<String, dynamic> ? v : const <String, dynamic>{};

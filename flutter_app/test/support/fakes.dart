import 'dart:async';
import 'dart:typed_data';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/net/mashhad_api.dart';

/// A server in the test: scripted answers, no network. Counts what was asked.
class FakeApi implements MashhadApi {
  FakeApi({this.meResult, this.loginResult, this.saved = false});

  ApiResult<Me>? meResult;
  ApiResult<void>? loginResult;
  bool saved;
  Completer<ApiResult<void>>? loginGate;
  Completer<ApiResult<Me>>? meGate;
  bool throwOnHasSession = false;
  bool hangOnHasSession = false;
  bool hangOnClear = false;
  bool throwOnClear = false;
  int meCalls = 0;
  int loginCalls = 0;
  int logoutCalls = 0;
  int clears = 0;
  String? lastEmail;
  String? lastPassword;

  @override
  Future<ApiResult<void>> login(String email, String password) async {
    loginCalls++;
    events.add('login');
    lastEmail = email;
    lastPassword = password;
    final gate = loginGate;
    if (gate != null) return gate.future;
    final r = loginResult ?? const Ok<void>(null);
    if (r is Ok<void>) saved = true;
    return r;
  }

  @override
  Future<ApiResult<Me>> me() async {
    meCalls++;
    final gate = meGate;
    if (gate != null) return gate.future;
    return meResult ?? const Ok<Me>(Me(email: 'owner@example.test'));
  }

  @override
  Future<ApiResult<void>> logout() async {
    logoutCalls++;
    return logoutResult ?? const Ok<void>(null);
  }

  /// Scripted doors: path → answer (a Map is a 200; an Err is that failure). A path not in the script is a 404-like failure.
  final Map<String, Object> doors = <String, Object>{};
  final List<String> asked = <String>[];
  final List<Map<String, Object?>> posted = <Map<String, Object?>>[];

  Object? _door(String path) => doors[path];

  @override
  Future<ApiResult<Map<String, dynamic>>> getJson(String path, {Map<String, String>? query}) async {
    final key = query == null || query.isEmpty ? path : '$path?${(query.entries.map((e) => '${e.key}=${e.value}').toList()..sort()).join('&')}';
    asked.add(key);
    final r = _door(key) ?? _door(path);
    if (r is Completer<ApiResult<Map<String, dynamic>>>) return r.future;
    if (r is ApiResult<Map<String, dynamic>>) return r;
    if (r is Map<String, dynamic>) return Ok<Map<String, dynamic>>(r);
    return Err<Map<String, dynamic>>(failure(FailureKind.other));
  }

  @override
  Future<ApiResult<Map<String, dynamic>>> postJson(String path, Map<String, Object?> body) async {
    asked.add('POST $path');
    posted.add(body);
    final r = _door('POST $path') ?? _door(path);
    if (r is Completer<ApiResult<Map<String, dynamic>>>) return r.future;
    if (r is ApiResult<Map<String, dynamic>>) return r;
    if (r is Map<String, dynamic>) return Ok<Map<String, dynamic>>(r);
    return Err<Map<String, dynamic>>(failure(FailureKind.other));
  }

  int parks = 0;
  int retries = 0;
  ApiResult<void>? logoutResult;

  @override
  Future<void> parkLogout() async {
    parks++;
    if (hangOnPark) await Completer<void>().future;
  }

  bool hangOnPark = false;

  /// The order of the calls that matter: `retry` and `login`.
  final List<String> events = <String>[];
  final List<Object?> gatesAtRetry = <Object?>[];
  Object? Function()? gateNow;

  @override
  Future<void> retryParkedLogout() async {
    retries++;
    events.add('retry');
    gatesAtRetry.add(gateNow?.call());
  }

  @override
  Future<bool> hasSession() async {
    if (throwOnHasSession) throw StateError('keystore');
    if (hangOnHasSession) await Completer<void>().future;
    return saved;
  }

  @override
  Future<void> clearSession() async {
    clears++;
    if (hangOnClear) await Completer<void>().future;
    if (throwOnClear) throw StateError('keystore');
    saved = false;
  }
}

ApiFailure failure(FailureKind kind, [String message = 'm']) => ApiFailure(kind, message);

/// One answer of the pretend network.
class Answer {
  const Answer(this.status, [this.body = '', this.headers = const <String, List<String>>{}]);
  final int status;
  final String body;
  final Map<String, List<String>> headers;
}

/// A Dio adapter that answers from a script and remembers every request.
class ScriptedAdapter implements HttpClientAdapter {
  ScriptedAdapter(this.answers);

  final List<Object> answers; // Answer or DioException
  /// When set, the answer never comes (a dead line).
  bool silent = false;

  /// How many requests were told to stop (their `cancelFuture` completed).
  int cancelled = 0;
  final List<RequestOptions> seen = <RequestOptions>[];
  final List<String> bodies = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    seen.add(options);
    if (silent) {
      unawaited(cancelFuture?.then((_) => cancelled++));
      await Completer<void>().future;
    }
    if (requestStream != null) {
      final bytes = <int>[];
      await for (final chunk in requestStream) {
        bytes.addAll(chunk);
      }
      bodies.add(String.fromCharCodes(bytes));
    } else {
      bodies.add('');
    }
    final next = answers.removeAt(0);
    if (next is DioException) throw DioException(requestOptions: options, type: next.type);
    final a = next as Answer;
    return ResponseBody.fromString(a.body, a.status, headers: <String, List<String>>{
      Headers.contentTypeHeader: <String>['application/json; charset=utf-8'],
      ...a.headers,
    });
  }

  @override
  void close({bool force = false}) {}
}

/// A cookie storage in memory; [stall] makes every call wait until [release] (a stuck keystore).
class MemoryStorage implements Storage {
  final Map<String, String> data = <String, String>{};
  Completer<void>? gate;

  /// Every call waits until this is completed (a stuck keystore).
  void stall() => gate = Completer<void>();
  void release() => gate?.complete();

  Future<void> _maybeStall() async {
    final g = gate;
    if (g != null) await g.future;
  }

  @override
  Future<void> init(bool persistSession, bool ignoreExpires) => _maybeStall();

  @override
  Future<String?> read(String key) async {
    await _maybeStall();
    return data[key];
  }

  @override
  Future<void> write(String key, String value) async {
    await _maybeStall();
    data[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    await _maybeStall();
    data.remove(key);
  }

  @override
  Future<void> deleteAll(List<String> keys) async {
    await _maybeStall();
    keys.forEach(data.remove);
  }
}

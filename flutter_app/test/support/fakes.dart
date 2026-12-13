import 'dart:async';
import 'dart:typed_data';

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
    return const Ok<void>(null);
  }

  @override
  Future<bool> hasSession() async {
    if (throwOnHasSession) throw StateError('keystore');
    return saved;
  }

  @override
  Future<void> clearSession() async {
    clears++;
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
  final List<RequestOptions> seen = <RequestOptions>[];
  final List<String> bodies = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    seen.add(options);
    if (silent) await Completer<void>().future;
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

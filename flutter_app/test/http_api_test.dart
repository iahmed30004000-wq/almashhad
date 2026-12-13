import 'dart:convert';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/net/mashhad_api.dart';
import 'package:mashhad/src/net/http_mashhad_api.dart';

import 'support/fakes.dart';

HttpMashhadApi apiOf(ScriptedAdapter adapter, [CookieJar? jar]) =>
    HttpMashhadApi(config: AppConfig.parse('https://mashhad.example.test'), jar: jar ?? CookieJar(), userAgent: 'MashhadApp/test', adapter: adapter);

const String cookieLine = '__Host-mashhad_session=abc.def; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000';

void main() {
  test('every request says it comes from the site itself (the server\'s same-origin guard)', () {
    final headers = appHeaders(AppConfig.parse('https://mashhad.example.test'), 'MashhadApp/1');
    expect(headers['Origin'], 'https://mashhad.example.test');
    expect(headers['Accept-Language'], 'ar');
  });

  test('sign-in posts JSON to /api/login and keeps the session cookie', () async {
    final adapter = ScriptedAdapter([
      Answer(200, '{"ok":true}', {'set-cookie': [cookieLine]}),
    ]);
    final jar = CookieJar();
    final api = apiOf(adapter, jar);
    expect(await api.hasSession(), isFalse);
    final r = await api.login('  owner@example.test ', 'pw');
    expect(r, isA<Ok<void>>());
    final sent = adapter.seen.single;
    expect(sent.method, 'POST');
    expect(sent.uri.toString(), 'https://mashhad.example.test/api/login');
    expect(sent.headers['Origin'], 'https://mashhad.example.test');
    expect(sent.headers['content-type'], contains('application/json'));
    expect(jsonDecode(adapter.bodies.single), {'email': 'owner@example.test', 'password': 'pw'});
    expect(await api.hasSession(), isTrue);
    await api.clearSession();
    expect(await api.hasSession(), isFalse);
  });

  test('sign-in failures come back as the login page\'s sentences', () async {
    Future<ApiFailure> failing(Object answer) async {
      final r = await apiOf(ScriptedAdapter([answer])).login('a@b.test', 'x');
      return (r as Err<void>).failure;
    }

    expect((await failing(const Answer(401, '{"error":"bad"}'))).message, S.loginBad);
    final throttled = await failing(const Answer(429, '{"error":"throttled"}', {'retry-after': ['60']}));
    expect(throttled.message, S.loginThrottled);
    expect(throttled.retryAfterSeconds, 60);
    expect((await failing(const Answer(500, 'boom'))).message, S.loginServer);
    expect((await failing(DioException(requestOptions: RequestOptions(), type: DioExceptionType.connectionError))).message, S.loginNet);
    expect((await failing(DioException(requestOptions: RequestOptions(), type: DioExceptionType.connectionTimeout))).kind, FailureKind.slow);
  });

  test('/api/me reads the email, or the open mode, and 401 means the session is gone', () async {
    final ok = await apiOf(ScriptedAdapter([const Answer(200, '{"email":"owner@example.test"}')])).me();
    expect((ok as Ok<Me>).value.email, 'owner@example.test');
    final open = await apiOf(ScriptedAdapter([const Answer(200, '{"open":true}')])).me();
    expect((open as Ok<Me>).value.open, isTrue);
    expect(open.value.email, isNull);
    final gone = await apiOf(ScriptedAdapter([const Answer(401, '{"error":"unauthorized"}')])).me();
    expect((gone as Err).failure.signedOut, isTrue);
  });

  test('asking who I am on a dead line gives up soon and says it is slow', () async {
    final adapter = ScriptedAdapter([])..silent = true;
    final api = HttpMashhadApi(config: AppConfig.parse('https://mashhad.example.test'), jar: CookieJar(), userAgent: 'x', adapter: adapter, startTimeout: const Duration(milliseconds: 50));
    final r = await api.me();
    expect((r as Err<Me>).failure.kind, FailureKind.slow);
  });

  test('a 200 that is not a session (a captive portal answering {}) is not signed in', () async {
    final r = await apiOf(ScriptedAdapter([const Answer(200, '{}')])).me();
    expect((r as Err<Me>).failure.kind, FailureKind.unreadable);
  });

  test('an unreadable answer is a failure, never a crash', () async {
    final r = await apiOf(ScriptedAdapter([const Answer(200, '<html>not json</html>')])).me();
    expect((r as Err).failure.kind, FailureKind.unreadable);
  });

  test('sign-out posts JSON to /api/logout', () async {
    final adapter = ScriptedAdapter([const Answer(200, '{"ok":true}')]);
    expect(await apiOf(adapter).logout(), isA<Ok<void>>());
    expect(adapter.seen.single.uri.path, '/api/logout');
    expect(adapter.seen.single.headers['content-type'], contains('application/json'));
  });
}

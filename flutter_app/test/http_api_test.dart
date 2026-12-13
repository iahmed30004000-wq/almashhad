import 'dart:convert';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/config/app_config.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';
import 'package:mashhad/src/net/mashhad_api.dart';
import 'package:mashhad/src/net/http_mashhad_api.dart';
import 'package:mashhad/src/net/session_cookie_jar.dart';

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

  test('no call outlives its deadline: reads, writes and sign-in come back as «slow», and the request is told to stop', () async {
    final adapter = ScriptedAdapter([])..silent = true;
    HttpMashhadApi quiet({Duration? start}) => HttpMashhadApi(
        config: AppConfig.parse('https://mashhad.example.test'),
        jar: CookieJar(),
        userAgent: 'x',
        adapter: adapter,
        deadline: const Duration(milliseconds: 50),
        startTimeout: start ?? HttpMashhadApi.defaultStartTimeout);
    expect(((await quiet().getJson('/api/jobs')) as Err<Map<String, dynamic>>).failure.kind, FailureKind.slow);
    expect(((await quiet().postJson('/api/jobs/a/requeue', const <String, Object?>{})) as Err<Map<String, dynamic>>).failure.kind, FailureKind.slow);
    expect(((await quiet().login('a@b.test', 'x')) as Err<void>).failure.kind, FailureKind.slow);
    // a longer own limit (the start-up one) never lifts the whole-call deadline
    expect(((await quiet(start: const Duration(seconds: 30)).me()) as Err<Me>).failure.kind, FailureKind.slow);
    await Future<void>.delayed(Duration.zero);
    expect(adapter.cancelled, 4, reason: 'every abandoned request was cancelled, none left running');
  });

  test('sign-out has its own short limit, shorter than a call\'s', () async {
    // a call's deadline is far longer than the sign-out one: the sign-out one wins (the test would hang until the test timeout otherwise)
    final api = HttpMashhadApi(
        config: AppConfig.parse('https://mashhad.example.test'), jar: CookieJar(), userAgent: 'x', adapter: ScriptedAdapter([])..silent = true, deadline: const Duration(milliseconds: 50));
    expect(((await api.logout()) as Err<void>).failure.kind, FailureKind.slow);
    expect(HttpMashhadApi.logoutDeadline, lessThan(HttpMashhadApi.defaultDeadline));
  });

  group('a sign-out that did not reach the server', () {
    final base = Uri.parse('https://mashhad.example.test');
    Future<(HttpMashhadApi, CookieJar, MemoryStorage, ScriptedAdapter)> withSession(List<Object> answers) async {
      final jar = CookieJar();
      await jar.saveFromResponse(base, [Cookie('__Host-mashhad_session', 'OLD')]);
      final store = MemoryStorage();
      final adapter = ScriptedAdapter(answers);
      final api = HttpMashhadApi(config: AppConfig.parse('https://mashhad.example.test'), jar: jar, userAgent: 'x', adapter: adapter, parked: store);
      return (api, jar, store, adapter);
    }

    test('keeps the old cookie aside, and the jar still forgets it', () async {
      final (api, _, store, _) = await withSession([]);
      await api.parkLogout();
      await api.clearSession();
      expect(store.data[HttpMashhadApi.parkedKey], allOf(contains('__Host-mashhad_session=OLD'), contains('"at"')));
      expect(await api.hasSession(), isFalse);
    });

    test('tells the server once with the OLD cookie, never the jar\'s, and lets go on any answer', () async {
      final (api, jar, store, adapter) = await withSession([const Answer(401, '{"error":"unauthorized"}')]);
      await api.parkLogout();
      await api.clearSession();
      await jar.saveFromResponse(base, [Cookie('__Host-mashhad_session', 'NEW')]); // someone signed in again meanwhile
      await api.retryParkedLogout();
      expect(adapter.seen.single.path, '/api/logout');
      expect(adapter.seen.single.headers['Cookie'], '__Host-mashhad_session=OLD');
      expect(store.data, isEmpty);
    });

    test('no line again: it stays parked for the next time', () async {
      final (api, _, store, _) = await withSession([DioException(requestOptions: RequestOptions(), type: DioExceptionType.connectionError)]);
      await api.parkLogout();
      await api.retryParkedLogout();
      expect(store.data[HttpMashhadApi.parkedKey], isNotNull);
    });

    test('a proxy\'s 502 or a 429 is not the server hearing it: the slot stays', () async {
      for (final status in [502, 429]) {
        final (api, _, store, _) = await withSession([Answer(status, '')]);
        await api.parkLogout();
        await api.retryParkedLogout();
        expect(store.data[HttpMashhadApi.parkedKey], isNotNull, reason: '$status');
      }
    });

    test('a slot too old, or not ours, is dropped without a request', () async {
      final (api, _, store, adapter) = await withSession([]);
      store.data[HttpMashhadApi.parkedKey] = jsonEncode({'cookie': '__Host-mashhad_session=OLD', 'at': DateTime.now().subtract(const Duration(days: 400)).millisecondsSinceEpoch});
      await api.retryParkedLogout();
      expect(store.data, isEmpty);
      store.data[HttpMashhadApi.parkedKey] = jsonEncode({'cookie': 'x=y\r\nHost: evil', 'at': DateTime.now().millisecondsSinceEpoch});
      await api.retryParkedLogout();
      expect(store.data, isEmpty);
      expect(adapter.seen, isEmpty);
    });

    test('two askers at once share one request', () async {
      final (api, _, _, adapter) = await withSession([const Answer(200, '{"ok":true}')]);
      await api.parkLogout();
      await Future.wait([api.retryParkedLogout(), api.retryParkedLogout()]);
      expect(adapter.seen.length, 1);
    });

    test('nothing parked means no request at all', () async {
      final (api, _, _, adapter) = await withSession([]);
      await api.retryParkedLogout();
      expect(adapter.seen, isEmpty);
    });
  });

  test('once forgotten the old session cannot go out again, even when the storage is stuck; a new sign-in waits for the deletion, then lifts it', () async {
    final store = MemoryStorage();
    final jar = SessionCookieJar(storage: store);
    final uri = Uri.parse('https://mashhad.example.test');
    await jar.saveFromResponse(uri, [Cookie('__Host-mashhad_session', 'OLD')]);
    expect((await jar.loadForRequest(uri)).length, 1);
    store.stall();
    final deleting = jar.deleteAll(); // waits on the storage
    expect(await jar.loadForRequest(uri), isEmpty);
    var saved = false;
    final signIn = jar.saveFromResponse(uri, [Cookie('__Host-mashhad_session', 'NEW')]).then((_) => saved = true);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(saved, isFalse, reason: 'the new cookie waits until the old deletion is over, so that deletion can never wipe it');
    store.release();
    await deleting;
    await signIn;
    expect((await jar.loadForRequest(uri)).single.value, 'NEW');
  });

  test('a 200 that is not a session (a captive portal answering {}) is not signed in', () async {
    final r = await apiOf(ScriptedAdapter([const Answer(200, '{}')])).me();
    expect((r as Err<Me>).failure.kind, FailureKind.unreadable);
  });

  test('getJson sends the query, asks for fresh data, and reads the object', () async {
    final adapter = ScriptedAdapter([const Answer(200, '{"jobs":[]}')]);
    final r = await apiOf(adapter).getJson('/api/jobs', query: {'status': 'needs_hand', 'limit': '30'});
    expect((r as Ok<Map<String, dynamic>>).value['jobs'], isEmpty);
    final sent = adapter.seen.single;
    expect(sent.method, 'GET');
    expect(sent.uri.toString(), 'https://mashhad.example.test/api/jobs?status=needs_hand&limit=30');
    expect(sent.headers['Cache-Control'], 'no-cache');
    expect(sent.headers['Origin'], 'https://mashhad.example.test');
  });

  test('postJson sends JSON (an empty object is still JSON) with the site\'s Origin', () async {
    final adapter = ScriptedAdapter([const Answer(200, '{"job":{}}')]);
    await apiOf(adapter).postJson('/api/jobs/abc/requeue', const <String, Object?>{});
    final sent = adapter.seen.single;
    expect(sent.method, 'POST');
    expect(sent.headers['content-type'], contains('application/json'));
    expect(sent.headers['Origin'], 'https://mashhad.example.test');
    expect(jsonDecode(adapter.bodies.single), <String, dynamic>{});
  });

  test('the server\'s error code comes back on the failure; anything odd does not', () async {
    Future<ApiFailure> failing(Answer a) async => ((await apiOf(ScriptedAdapter([a])).getJson('/api/x')) as Err<Map<String, dynamic>>).failure;
    expect((await failing(const Answer(409, '{"error":"bad_state"}'))).code, 'bad_state');
    expect((await failing(const Answer(409, '{"error":"bad_state"}'))).status, 409);
    expect((await failing(const Answer(400, 'not json'))).code, isNull);
    expect((await failing(const Answer(422, '{"error":"Has Spaces!"}'))).code, isNull, reason: 'only snake_case codes are trusted');
    expect((await failing(const Answer(403, '{"error":5}'))).code, isNull);
    expect((await failing(const Answer(401, '{"error":"unauthorized"}'))).signedOut, isTrue);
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

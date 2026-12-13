import 'dart:async';
import 'dart:convert';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';

import '../config/app_config.dart';
import 'api_result.dart';
import 'mashhad_api.dart';

/// The headers every request carries — pure, so a test pins them. `Origin`: the server lets a write through only when it comes from the site itself
/// (server/server.mjs `sameOrigin`); the app says so, like the site's own pages do.
Map<String, String> appHeaders(AppConfig config, String userAgent) => <String, String>{
      'Origin': config.origin,
      'Accept': 'application/json',
      'Accept-Language': 'ar',
      'User-Agent': userAgent,
    };

/// The real network: Dio with the cookie jar (encrypted on the phone in the app). Answers are read as text and decoded here, so what the app does
/// with a malformed answer is ours, not the library's. Never throws: every way to fail is an [ApiFailure].
class HttpMashhadApi implements MashhadApi {
  HttpMashhadApi({required this.config, required this.jar, required String userAgent, HttpClientAdapter? adapter, this.startTimeout = defaultStartTimeout, this.deadline = defaultDeadline, this.parked})
      : _options = BaseOptions(
          baseUrl: config.baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 30),
          sendTimeout: const Duration(seconds: 30),
          responseType: ResponseType.plain,
          validateStatus: (_) => true,
          followRedirects: false,
          headers: appHeaders(config, userAgent),
        ) {
    _dio = Dio(_options);
    // a second client with NO cookie jar: the parked sign-out carries the old cookie by hand and must never mix with the jar's
    _bare = Dio(_options);
    if (adapter != null) {
      _dio.httpClientAdapter = adapter;
      _bare.httpClientAdapter = adapter;
    }
    _dio.interceptors.add(CookieManager(jar));
  }

  final AppConfig config;
  final CookieJar jar;
  final BaseOptions _options;
  /// Where a sign-out that did not reach the server keeps the old cookie (the same encrypted storage as the jar's), or null.
  final Storage? parked;
  late final Dio _dio;
  late final Dio _bare;

  static const String parkedKey = 'parked_logout';

  /// Asking who I am at start must not hold the splash on a dead line: after this the app falls back to its saved session.
  static const Duration defaultStartTimeout = Duration(seconds: 8);
  final Duration startTimeout;
  final Duration deadline;

  /// A whole call's limit, from sending to the last byte. Dio's own limits count the quiet between pieces, so an answer dripping a byte at a time could hold a
  /// screen forever; this one cannot be dodged. Sign-out is only a courtesy to the server, so it is short. (تقني: عدّاد حماية مش رقم تجاري)
  static const Duration defaultDeadline = Duration(seconds: 40);
  static const Duration logoutDeadline = Duration(seconds: 8);

  static final Options _json = Options(contentType: Headers.jsonContentType);

  Future<ApiResult<Map<String, dynamic>>> _call(Future<Response<String>> Function(CancelToken cancel) request, {bool login = false, Duration? within}) async {
    final cancel = CancelToken();
    try {
      // on the deadline the real request is cancelled too: nothing is left running behind the screen
      final res = await request(cancel).timeout(within != null && within < deadline ? within : deadline, onTimeout: () {
        cancel.cancel('deadline');
        throw TimeoutException('deadline');
      });
      final status = res.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        return Err(failureOfStatus(status == 0 ? 599 : status, login: login, retryAfter: res.headers.value('retry-after'), code: _codeOf(res.data)));
      }
      final raw = res.data;
      if (raw == null || raw.isEmpty) return const Ok(<String, dynamic>{});
      final decoded = jsonDecode(raw);
      return Ok(decoded is Map<String, dynamic> ? decoded : <String, dynamic>{});
    } on TimeoutException {
      return Err(failureOfNetwork(FailureKind.slow, login: login));
    } on FormatException {
      return Err(failureOfNetwork(FailureKind.unreadable, login: login));
    } on DioException catch (e) {
      return Err(failureOfNetwork(_kindOf(e), login: login));
    }
  }

  /// The server's `{"error":"code"}`, or null when the body is anything else.
  static String? _codeOf(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final d = jsonDecode(raw);
      final e = d is Map<String, dynamic> ? d['error'] : null;
      return e is String && RegExp(r'^[a-z0-9_]{1,40}$').hasMatch(e) ? e : null;
    } on FormatException {
      return null;
    }
  }

  static FailureKind _kindOf(DioException e) {
    switch (e.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.cancel: // only our own deadline cancels
        return FailureKind.slow;
      case DioExceptionType.connectionError:
        return FailureKind.offline;
      default:
        return FailureKind.noServer;
    }
  }

  @override
  Future<ApiResult<void>> login(String email, String password) async {
    final r = await _call((c) => _dio.post<String>('/api/login', data: jsonEncode({'email': email.trim(), 'password': password}), options: _json, cancelToken: c), login: true);
    return switch (r) { Ok() => const Ok<void>(null), Err(:final failure) => Err<void>(failure) };
  }

  @override
  Future<ApiResult<Me>> me() async {
    final r = await _call((c) => _dio.get<String>('/api/me', options: Options(headers: const <String, String>{'Cache-Control': 'no-cache'}), cancelToken: c), within: startTimeout);
    return switch (r) {
      Ok(:final value) => Me.fromJson(value).valid ? Ok(Me.fromJson(value)) : Err(failureOfNetwork(FailureKind.unreadable)),
      Err(:final failure) => Err(failure),
    };
  }

  @override
  Future<ApiResult<void>> logout() async {
    final r = await _call((c) => _dio.post<String>('/api/logout', data: jsonEncode(<String, String>{}), options: _json, cancelToken: c), within: logoutDeadline);
    return switch (r) { Ok() => const Ok<void>(null), Err(:final failure) => Err<void>(failure) };
  }

  @override
  Future<ApiResult<Map<String, dynamic>>> getJson(String path, {Map<String, String>? query}) =>
      _call((c) => _dio.get<String>(path, queryParameters: query, options: Options(headers: const <String, String>{'Cache-Control': 'no-cache'}), cancelToken: c));

  @override
  Future<ApiResult<Map<String, dynamic>>> postJson(String path, Map<String, Object?> body) =>
      _call((c) => _dio.post<String>(path, data: jsonEncode(body), options: _json, cancelToken: c));

  /// How long a parked cookie is kept at most when the line never comes back. (تقني: سقف حماية؛ مدة الجلسة الحقيقية إعداد بالسيرفر)
  static const Duration parkedMaxAge = Duration(days: 30);
  static final RegExp _cookieShape = RegExp(r'^[A-Za-z0-9_.-]+=[A-Za-z0-9._~+/=-]+$');

  /// One slot: the server's logout ends EVERY session of the owner, so one parked cookie is enough (a second sign-out with no line only refreshes it).
  @override
  Future<void> parkLogout() async {
    final store = parked;
    if (store == null) return;
    try {
      final cookies = await jar.loadForRequest(Uri.parse(config.baseUrl));
      for (final c in cookies) {
        final line = '${c.name}=${c.value}';
        if (c.name.endsWith('mashhad_session') && _cookieShape.hasMatch(line)) {
          await store.write(parkedKey, jsonEncode(<String, Object>{'cookie': line, 'at': DateTime.now().millisecondsSinceEpoch}));
        }
      }
    } catch (_) {
      // nothing to park: the person is signed out on the phone either way
    }
  }

  Future<void>? _retrying;

  /// Only one try runs at a time: the start and a sign-in asking together share it.
  @override
  Future<void> retryParkedLogout() => _retrying ??= _retryParked().whenComplete(() => _retrying = null);

  Future<void> _retryParked() async {
    final store = parked;
    if (store == null) return;
    try {
      final raw = await store.read(parkedKey).timeout(defaultStartTimeout);
      if (raw == null || raw.isEmpty) return;
      final slot = jsonDecode(raw);
      final line = slot is Map<String, dynamic> ? slot['cookie'] : null;
      final at = slot is Map<String, dynamic> ? slot['at'] : null;
      final fresh = at is int && DateTime.now().difference(DateTime.fromMillisecondsSinceEpoch(at)) < parkedMaxAge;
      if (line is! String || !fresh || !_cookieShape.hasMatch(line)) {
        await store.delete(parkedKey); // too old or not ours: it is not worth keeping
        return;
      }
      final cancel = CancelToken();
      final res = await _bare
          .post<String>('/api/logout', data: jsonEncode(<String, String>{}), options: _json.copyWith(headers: <String, String>{'Cookie': line}), cancelToken: cancel)
          .timeout(deadline < logoutDeadline ? deadline : logoutDeadline, onTimeout: () {
        cancel.cancel('deadline');
        throw TimeoutException('deadline');
      });
      final status = res.statusCode ?? 0;
      // the server heard it (done, or already gone): let go. A proxy's 502/503 or a 429 is not the server saying so: keep it for the next time.
      // Only if the slot is still the one we sent: a newer sign-out may have parked a fresh cookie meanwhile.
      if (status >= 200 && status < 500 && status != 429 && await store.read(parkedKey) == raw) await store.delete(parkedKey);
    } catch (_) {
      // no line (or a stalled keystore): the cookie stays parked for the next time
    }
  }

  @override
  Future<bool> hasSession() async => (await jar.loadForRequest(Uri.parse(config.baseUrl))).any((c) => c.name.endsWith('mashhad_session') && c.value.isNotEmpty);

  @override
  Future<void> clearSession() => jar.deleteAll();
}

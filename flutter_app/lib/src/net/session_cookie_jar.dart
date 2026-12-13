import 'package:cookie_jar/cookie_jar.dart';

/// The persistent jar, with one change: once the session is forgotten, nothing of it can be sent again from that very instant, whatever the storage
/// does after. The stock jar first waits for the storage, and reads the cookie back from it on every request, so on a phone whose keystore is slow the
/// old session could still go out, or come back from the files, while «sign out» was waiting. A new sign-in (a cookie with a value arriving) lifts it, once the deletion has finished (a sign-in on a stalled keystore waits, then fails as «slow» at its deadline, never half-works).
class SessionCookieJar extends PersistCookieJar {
  SessionCookieJar({super.storage});

  bool _forgotten = false;
  Future<void>? _pending;

  @override
  Future<void> deleteAll() {
    _forgotten = true;
    domainCookies.clear();
    hostCookies.clear();
    return _pending = super.deleteAll();
  }

  @override
  Future<List<Cookie>> loadForRequest(Uri uri) async => _forgotten ? const <Cookie>[] : super.loadForRequest(uri);

  @override
  Future<void> saveFromResponse(Uri uri, List<Cookie> cookies) async {
    // a real session cookie arriving (a sign-in) lifts the lock, but only after the slow deletion finished, so it can never wipe the new cookie late
    if (cookies.any((c) => c.value.isNotEmpty)) {
      final pending = _pending;
      if (pending != null) {
        try {
          await pending;
        } catch (_) {
          // a failed deletion changes nothing: the memory is already empty
        }
        _pending = null;
      }
      _forgotten = false;
    }
    return super.saveFromResponse(uri, cookies);
  }
}

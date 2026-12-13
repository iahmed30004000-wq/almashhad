import 'package:cookie_jar/cookie_jar.dart';

/// The persistent jar, with one change: once the session is forgotten, nothing of it can be sent again from that very instant, whatever the storage
/// does after. The stock jar first waits for the storage, and reads the cookie back from it on every request, so on a phone whose keystore is slow the
/// old session could still go out, or come back from the files, while «sign out» was waiting. A new sign-in (a cookie arriving) lifts the lock.
class SessionCookieJar extends PersistCookieJar {
  SessionCookieJar({super.storage});

  bool _forgotten = false;

  @override
  Future<void> deleteAll() {
    _forgotten = true;
    domainCookies.clear();
    hostCookies.clear();
    return super.deleteAll();
  }

  @override
  Future<List<Cookie>> loadForRequest(Uri uri) async => _forgotten ? const <Cookie>[] : super.loadForRequest(uri);

  @override
  Future<void> saveFromResponse(Uri uri, List<Cookie> cookies) {
    if (cookies.isNotEmpty) _forgotten = false;
    return super.saveFromResponse(uri, cookies);
  }
}

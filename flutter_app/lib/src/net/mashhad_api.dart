import 'api_result.dart';

/// Who the server says is signed in. Open mode (a server without sign-in, a dev copy): no email.
class Me {
  const Me({this.email, this.open = false});

  factory Me.fromJson(Map<String, dynamic> json) {
    final email = json['email'];
    return Me(email: email is String && email.isNotEmpty ? email : null, open: json['open'] == true);
  }

  /// The server's real answers are `{email}` or `{open:true}`; anything else (a captive portal answering 200 with `{}`) is not a session.
  bool get valid => email != null || open;

  final String? email;
  final bool open;
}

/// The doors of the server the app uses. Phase 1: sign-in, who am I, sign-out. Every door is one that already exists on the site.
abstract class MashhadApi {
  /// POST /api/login. The cookie lands in the jar.
  Future<ApiResult<void>> login(String email, String password);

  /// GET /api/me: 401 means the session is gone.
  Future<ApiResult<Me>> me();

  /// POST /api/logout (best effort: the phone forgets the session either way).
  Future<ApiResult<void>> logout();

  /// GET a JSON door of the site (the same doors the site's own pages use). Never throws; a 401 comes back as a `signedOut` failure.
  Future<ApiResult<Map<String, dynamic>>> getJson(String path, {Map<String, String>? query});

  /// POST a JSON door of the site (session-only writes; the `Origin` header is the site's own).
  Future<ApiResult<Map<String, dynamic>>> postJson(String path, Map<String, Object?> body);

  /// Sign-out did not reach the server (no line): keep the old session cookie, encrypted, aside, only to tell the server once when the line is back.
  Future<void> parkLogout();

  /// One try at telling the server about a parked sign-out, with the OLD cookie (never the jar's). Any answer from the server settles it; no line keeps it
  /// for the next time. Never throws.
  Future<void> retryParkedLogout();

  /// Is there a session cookie on the phone? (offline start: stay in, say so)
  Future<bool> hasSession();

  /// Forget the session on the phone.
  Future<void> clearSession();
}

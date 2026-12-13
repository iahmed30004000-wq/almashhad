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

  /// Is there a session cookie on the phone? (offline start: stay in, say so)
  Future<bool> hasSession();

  /// Forget the session on the phone.
  Future<void> clearSession();
}

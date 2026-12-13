import '../i18n/strings.g.dart';

/// Why a call failed, in the app's own terms. A screen picks its behaviour from this, never from a status number.
enum FailureKind { badCredentials, throttled, signedOut, forbidden, server, offline, slow, noServer, unreadable, other }

/// A failure the screens show as it is: an Arabic sentence and a kind.
class ApiFailure {
  const ApiFailure(this.kind, this.message, {this.status, this.retryAfterSeconds, this.code});

  final FailureKind kind;
  final String message;
  final int? status;
  final int? retryAfterSeconds;

  /// The server's own error code (`{"error":"bad_state"}`), when it sent one: a screen maps it to the site's sentence.
  final String? code;

  /// The session is gone (expired, signed out elsewhere): back to the sign-in screen.
  bool get signedOut => kind == FailureKind.signedOut;

  /// The network, not the server: worth a retry button.
  bool get network => kind == FailureKind.offline || kind == FailureKind.slow || kind == FailureKind.noServer;
}

sealed class ApiResult<T> {
  const ApiResult();
}

class Ok<T> extends ApiResult<T> {
  const Ok(this.value);
  final T value;
}

class Err<T> extends ApiResult<T> {
  const Err(this.failure);
  final ApiFailure failure;
}

/// The failure of an HTTP answer. Pure, so a test pins every row. [login]: the sign-in call, whose 400/401 mean «wrong email or password»
/// (the site's own login page says the same) and whose words come from that page.
ApiFailure failureOfStatus(int status, {bool login = false, String? retryAfter, String? code}) {
  final f = _failureOfStatus(status, login: login, retryAfter: retryAfter);
  return code == null ? f : ApiFailure(f.kind, f.message, status: f.status, retryAfterSeconds: f.retryAfterSeconds, code: code);
}

ApiFailure _failureOfStatus(int status, {required bool login, String? retryAfter}) {
  final wait = int.tryParse((retryAfter ?? '').trim());
  if (status == 429) return ApiFailure(FailureKind.throttled, login ? S.loginThrottled : S.phoneNetServer, status: status, retryAfterSeconds: wait);
  if (status >= 500) return ApiFailure(FailureKind.server, login ? S.loginServer : S.phoneNetServer, status: status);
  if (login) {
    if (status == 401) return ApiFailure(FailureKind.badCredentials, S.loginBad, status: status);
    return ApiFailure(FailureKind.other, S.loginServer, status: status);
  }
  if (status == 401) return ApiFailure(FailureKind.signedOut, S.phoneSessionEnded, status: status);
  if (status == 403) return ApiFailure(FailureKind.forbidden, S.phoneNetForbidden, status: status);
  return ApiFailure(FailureKind.other, S.phoneNetUnreadable, status: status);
}

/// A call that never got an answer. [login]: the sign-in call says it in the site's login words.
ApiFailure failureOfNetwork(FailureKind kind, {bool login = false}) {
  final message = switch (kind) {
    FailureKind.slow => S.phoneNetSlow,
    FailureKind.noServer => S.phoneNetNoServer,
    FailureKind.unreadable => S.phoneNetUnreadable,
    _ => S.phoneNetOffline,
  };
  return ApiFailure(kind, login ? S.loginNet : message);
}

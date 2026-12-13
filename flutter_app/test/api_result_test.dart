import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/net/api_result.dart';

void main() {
  group('sign-in answers use the login page\'s words', () {
    test('wrong email or password', () {
      final f = failureOfStatus(401, login: true);
      expect(f.kind, FailureKind.badCredentials);
      expect(f.message, S.loginBad);
      // a refused guard (400) or a proxy (403) is not «wrong password»
      for (final status in [400, 403]) {
        expect(failureOfStatus(status, login: true).kind, FailureKind.other);
        expect(failureOfStatus(status, login: true).message, S.loginServer);
      }
    });
    test('too many tries (with the wait)', () {
      final f = failureOfStatus(429, login: true, retryAfter: '60');
      expect(f.kind, FailureKind.throttled);
      expect(f.message, S.loginThrottled);
      expect(f.retryAfterSeconds, 60);
    });
    test('the server broke', () {
      expect(failureOfStatus(500, login: true).message, S.loginServer);
      expect(failureOfStatus(503, login: true).kind, FailureKind.server);
    });
    test('no connection', () {
      for (final kind in [FailureKind.offline, FailureKind.slow, FailureKind.noServer]) {
        expect(failureOfNetwork(kind, login: true).message, S.loginNet);
      }
    });
  });

  test('a status keeps the server\'s code', () {
    final f = failureOfStatus(409, code: 'bad_state');
    expect(f.code, 'bad_state');
    expect(f.kind, FailureKind.other);
    expect(failureOfStatus(401, code: 'unauthorized').signedOut, isTrue);
  });

  group('other calls', () {
    test('401 ends the session, 403 is a refusal, 5xx is the server', () {
      expect(failureOfStatus(401).signedOut, isTrue);
      expect(failureOfStatus(401).message, S.phoneSessionEnded);
      expect(failureOfStatus(403).kind, FailureKind.forbidden);
      expect(failureOfStatus(502).kind, FailureKind.server);
      expect(failureOfStatus(404).kind, FailureKind.other);
    });
    test('a network failure says which kind and is retryable', () {
      expect(failureOfNetwork(FailureKind.offline).message, S.phoneNetOffline);
      expect(failureOfNetwork(FailureKind.slow).message, S.phoneNetSlow);
      expect(failureOfNetwork(FailureKind.noServer).message, S.phoneNetNoServer);
      expect(failureOfNetwork(FailureKind.unreadable).message, S.phoneNetUnreadable);
      expect(failureOfNetwork(FailureKind.offline).network, isTrue);
      expect(failureOfStatus(500).network, isFalse);
    });
  });
}

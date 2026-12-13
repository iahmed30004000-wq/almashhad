import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/config/app_config.dart';

void main() {
  test('a bare https address is the origin, without a trailing slash', () {
    expect(AppConfig.parse('https://mashhad.zakiai.io').origin, 'https://mashhad.zakiai.io');
    expect(AppConfig.parse('https://mashhad.zakiai.io/').origin, 'https://mashhad.zakiai.io');
    expect(AppConfig.parse(' https://example.test:8443 ').origin, 'https://example.test:8443');
    expect(AppConfig.parse('https://mashhad.zakiai.io').host, 'mashhad.zakiai.io');
  });

  test('anything else is a build mistake and throws', () {
    for (final bad in ['http://mashhad.zakiai.io', 'mashhad.zakiai.io', 'https://', 'https://user@host', 'https://host/path', 'https://host?x=1', 'ftp://host']) {
      expect(() => AppConfig.parse(bad), throwsFormatException, reason: bad);
    }
  });

  test('the default address builds', () {
    expect(AppConfig.fromEnvironment().origin, startsWith('https://'));
  });
}

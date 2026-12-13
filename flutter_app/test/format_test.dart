import 'package:flutter_test/flutter_test.dart';
import 'package:mashhad/src/i18n/strings.g.dart';
import 'package:mashhad/src/ui/format.dart';

void main() {
  final now = DateTime.utc(2026, 12, 13, 12);
  test('«قبل …» says the step a person thinks in', () {
    expect(agoOf(now, now.subtract(const Duration(seconds: 20))), S.phoneAgoNow);
    expect(agoOf(now, now.subtract(const Duration(minutes: 5))), '${S.phoneAgo} 5 ${S.boardMinutes}');
    expect(agoOf(now, now.subtract(const Duration(hours: 3, minutes: 59))), '${S.phoneAgo} 3 ${S.phoneHourShort}');
    expect(agoOf(now, now.subtract(const Duration(days: 2, hours: 5))), '${S.phoneAgo} 2 ${S.phoneDayShort}');
    expect(agoOf(now, now.add(const Duration(minutes: 3))), S.phoneAgoNow, reason: 'a clock a little ahead is «now», not a crash');
  });

  test('big numbers are grouped like the site\'s, even past the safe integer range', () {
    expect(groupDigits('0'), '0');
    expect(groupDigits('999'), '999');
    expect(groupDigits('1000'), '1,000');
    expect(groupDigits('31363200'), '31,363,200');
    expect(groupDigits('12345678901234567890123'), '12,345,678,901,234,567,890,123');
    expect(groupDigits('-1234'), '-1,234');
    expect(groupDigits('abc'), 'abc');
  });

  test('timeOf reads ISO strings and nothing else', () {
    expect(timeOf('2026-12-13T10:00:00.000Z'), DateTime.utc(2026, 12, 13, 10));
    expect(timeOf(null), isNull);
    expect(timeOf(5), isNull);
    expect(timeOf('no'), isNull);
  });
}

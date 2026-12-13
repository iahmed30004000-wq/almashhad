import '../i18n/strings.g.dart';

/// «قبل 5 د» · «قبل 3 س» · «قبل 2 يوم» · «هلق». Western digits. Pure, so a test pins every step.
String agoOf(DateTime now, DateTime then) {
  final d = now.difference(then);
  if (d.inMinutes < 1) return S.phoneAgoNow;
  if (d.inMinutes < 60) return '${S.phoneAgo} ${d.inMinutes} ${S.boardMinutes}';
  if (d.inHours < 24) return '${S.phoneAgo} ${d.inHours} ${S.phoneHourShort}';
  return '${S.phoneAgo} ${d.inDays} ${S.phoneDayShort}';
}

/// An ISO time from the server, or null.
DateTime? timeOf(Object? v) => v is String ? DateTime.tryParse(v) : null;

/// Thousands separators with commas, the way the site writes big numbers (`nf`): `31363200` → `31,363,200`. Works on the long decimal strings the
/// server sends for counts beyond the safe integer range.
String groupDigits(String digits) {
  final clean = digits.replaceAll(RegExp(r'[^0-9-]'), '');
  if (clean.isEmpty) return digits;
  final negative = clean.startsWith('-');
  final body = negative ? clean.substring(1) : clean;
  final out = body.replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  return negative ? '-$out' : out;
}

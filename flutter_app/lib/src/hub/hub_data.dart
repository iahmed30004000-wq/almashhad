import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../net/doors.dart';

/// The two things the media buyer lets «المشهد» read, through the site's own doors (`/api/hub/*`, session only, read only).
enum HubDoor { videos, results }

String hubPath(HubDoor d) => d == HubDoor.videos ? '/api/hub/videos' : '/api/hub/test-results';

/// Why a door shows no rows, besides «there are none». Each one has its own words; none of them is a failure.
enum HubNote { unlinked, keyUnreadable, notReady, notBuilt }

const int _maxCell = 64; // the longest value a cell shows (the server cleans too; this is the second wall)

/// Control and text-direction characters (RTL/LTR overrides and isolates) that a value from outside must not carry onto a screen.
final RegExp _hidden = RegExp(r'[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]');

/// A text from outside, made safe to show: no hidden characters, cut short, and null when nothing is left.
String? cleanText(Object? v) {
  final s = strOf(v);
  if (s == null) return null;
  final t = s.replaceAll(_hidden, '');
  if (t.isEmpty) return null;
  final runes = t.runes;
  return runes.length > _maxCell ? String.fromCharCodes(runes.take(_maxCell)) : t; // by whole characters, never half of a pair
}

/// One row of the video bank or of the test results, only what the screen shows. A missing value stays null: the screen writes «—», never 0.
class HubRow {
  const HubRow({this.number, this.productCode, this.status, this.createdAt, this.updatedAt, this.country, this.verdict, this.decidedOn, this.basis, this.confirmedOrders});

  factory HubRow.fromJson(Map<String, dynamic> j) => HubRow(
        number: cleanText(j['number']),
        productCode: cleanText(j['productCode']),
        status: cleanText(j['status']),
        createdAt: dayOfIso(j['createdAt']),
        updatedAt: dayOfIso(j['updatedAt']),
        country: cleanText(j['country']),
        verdict: cleanText(j['verdict']),
        decidedOn: cleanText(j['decidedOn']),
        basis: cleanText(j['basis']),
        confirmedOrders: j['confirmedOrders'] is int ? j['confirmedOrders'] as int : null,
      );

  final String? number;
  final String? productCode;
  final String? status;
  final String? createdAt; // the day as the server wrote it (`2026-12-01`), the same one the site shows
  final String? updatedAt;
  final String? country;
  final String? verdict;
  final String? decidedOn;
  final String? basis;
  final int? confirmedOrders;
}

/// What a door answered: either a note (not linked, not built…) or rows (maybe none) with the cursor of the next page.
class HubPage {
  const HubPage({this.note, this.rows = const <HubRow>[], this.nextCursor, this.skipped = 0, this.displayOnly = false});

  /// The answer of the server as it is. Never throws: a body that is not what we expect is an empty page, and the caller turns that into «not understood».
  factory HubPage.fromJson(HubDoor door, Map<String, dynamic> j) {
    if (j['linked'] == false) return HubPage(note: j['reason'] == 'key_unreadable' ? HubNote.keyUnreadable : HubNote.unlinked);
    if (j['available'] == false) return HubPage(note: j['reason'] == 'not_built' ? HubNote.notBuilt : HubNote.notReady);
    return HubPage(
      rows: listOf(j['items']).map(HubRow.fromJson).toList(),
      nextCursor: strOf(j['nextCursor']),
      skipped: intOf(j['skipped']),
      displayOnly: door == HubDoor.results || boolOf(j['displayOnly']),
    );
  }

  final HubNote? note;
  final List<HubRow> rows;
  final String? nextCursor;
  final int skipped;

  /// The verdict is the media buyer's, shown as it is; the screen says so.
  final bool displayOnly;

  bool get isEmpty => note == null && rows.isEmpty;

  HubPage plus(HubPage next) => HubPage(rows: [...rows, ...next.rows], nextCursor: next.nextCursor, skipped: skipped + next.skipped, displayOnly: displayOnly);
}

/// A missing value is «—», never 0 or blank.
String dash(Object? v) => switch (v) {
      null => S.hubNone,
      String() => cleanText(v) ?? S.hubNone,
      num() => '$v',
      _ => S.hubNone,
    };

final RegExp _isoDay = RegExp(r'^\d{4}-\d{2}-\d{2}');

/// The day an ISO time was written with (its first ten characters), or null. Not converted to another zone: the site shows the same day.
String? dayOfIso(Object? v) {
  final s = cleanText(v);
  return s != null && _isoDay.hasMatch(s) ? s.substring(0, 10) : null;
}

/// A day for a cell; «—» when there is none.
String dayText(String? day) => day ?? S.hubNone;

String hubStatusWord(String? v) => switch (v) {
      'bank' => S.hubStatusesBank,
      'requested' => S.hubStatusesRequested,
      'ready' => S.hubStatusesReady,
      'uploaded' => S.hubStatusesUploaded,
      'testing' => S.hubStatusesTesting,
      'winner' => S.hubStatusesWinner,
      'fatigued' => S.hubStatusesFatigued,
      'dropped' => S.hubStatusesDropped,
      _ => dash(v),
    };

String hubVerdictWord(String? v) => switch (v) {
      'new' => S.hubVerdictsNew,
      'running' => S.hubVerdictsRunning,
      'wronged' => S.hubVerdictsWronged,
      'wronged_twice' => S.hubVerdictsWrongedTwice,
      'succeeded' => S.hubVerdictsSucceeded,
      'failed' => S.hubVerdictsFailed,
      _ => dash(v),
    };

String hubCountryWord(String? v) => switch (v) {
      'SY' => S.hubCountriesSY,
      'JO' => S.hubCountriesJO,
      _ => dash(v),
    };

/// The site's sentence for what the media-buyer door said; anything it does not know is the generic one.
String hubFailureWord(ApiFailure f) {
  if (f.signedOut || f.network) return f.message;
  return switch (f.code) {
    'hub_denied' => S.hubErrorsHubDenied,
    'hub_throttled' => S.hubErrorsHubThrottled,
    'hub_error' => S.hubErrorsHubError,
    'hub_unreachable' => S.hubErrorsHubUnreachable,
    'hub_private_address' => S.hubErrorsHubPrivateAddress,
    'hub_too_big' => S.hubErrorsHubTooBig,
    'hub_bad_answer' => S.hubErrorsHubBadAnswer,
    'hub_bad_url' => S.hubErrorsHubBadUrl,
    'bad_request' => S.hubErrorsBadRequest,
    'forbidden' => S.hubErrorsForbidden,
    _ => S.hubErrorsGeneric,
  };
}

String noteWord(HubNote n) => switch (n) {
      HubNote.unlinked => S.hubUnlinked,
      HubNote.keyUnreadable => S.hubKeyUnreadable,
      HubNote.notReady => S.hubNotReady,
      HubNote.notBuilt => S.hubNotBuilt,
    };

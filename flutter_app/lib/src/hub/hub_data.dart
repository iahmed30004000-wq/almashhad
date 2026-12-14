import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../net/doors.dart';

/// The video bank of the media buyer with each country's verdict, read through the site's own doors (`/api/hub/*`, session only, read only; the site pulls
/// from the media buyer and keeps a copy). Why the screen shows no cards, besides «there are none»: each has its own words; none of them is a failure.
enum HubNote { unlinked, keyUnreadable }

const int _maxCell = 64; // the longest value a cell shows (the server cleans too; this is the second wall)

/// Control and text-direction characters (RTL/LTR overrides and isolates) that a value from outside must not carry onto a screen.
final RegExp _hidden = RegExp(r'[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]');

/// A text from outside, made safe to show: no hidden characters, cut short, and null when nothing is left.
String? cleanText(Object? v) {
  final s = strOf(v);
  if (s == null) return null;
  final t = s.replaceAll(_hidden, '');
  if (t.isEmpty) return null;
  final runes = t.runes;
  return runes.length > _maxCell ? String.fromCharCodes(runes.take(_maxCell)) : t; // by whole characters, never half of a pair
}

/// One country's line on a video card. A country with no row is `judged == false`: «not judged in this country», never a guess and never copied from another.
class HubLine {
  const HubLine({this.country, this.name, this.judged = false, this.verdict, this.decidedOn, this.confirmedOrders});

  factory HubLine.fromJson(Map<String, dynamic> j) => HubLine(
        country: cleanText(j['country']),
        name: cleanText(j['name']),
        judged: j['judged'] == true,
        verdict: cleanText(j['verdict']),
        decidedOn: cleanText(j['decidedOn']),
        confirmedOrders: j['confirmedOrders'] is int ? j['confirmedOrders'] as int : null, // a missing count stays null: the screen writes «—», never 0
      );

  final String? country;
  final String? name;
  final bool judged;
  final String? verdict;
  final String? decidedOn;
  final int? confirmedOrders;
}

/// One video: its number, product, the bank status (one for the video, not per country) and a line for each country of the list.
class HubCard {
  const HubCard({this.number, this.productCode, this.bankStatus, this.lines = const <HubLine>[]});

  factory HubCard.fromJson(Map<String, dynamic> j) => HubCard(
        number: cleanText(j['number']),
        productCode: cleanText(j['productCode']),
        bankStatus: cleanText(j['bankStatus']),
        lines: listOf(j['countries']).map(HubLine.fromJson).toList(),
      );

  final String? number;
  final String? productCode;
  final String? bankStatus;
  final List<HubLine> lines;
}

class HubCountry {
  const HubCountry(this.code, this.name);

  final String code;
  final String name;
}

/// The last pull of one door (the video bank, or the results of one country). Nothing pulled yet: `tried == false` and no day.
class HubPull {
  const HubPull({this.kind, this.country, this.tried = false, this.ok, this.error, this.lastOkDay});

  factory HubPull.fromJson(Map<String, dynamic> j) => HubPull(
        kind: cleanText(j['kind']),
        country: cleanText(j['country']),
        tried: j['tried'] == true,
        ok: j['ok'] is bool ? j['ok'] as bool : null,
        error: cleanText(j['error']),
        lastOkDay: dayOfIso(j['lastOkAt']),
      );

  final String? kind;
  final String? country;
  final bool tried;
  final bool? ok;
  final String? error;
  final String? lastOkDay;
}

/// What the site's `/api/hub/bank` answered: either a note (not linked) or cards (maybe none) with the cursor of the next page, the countries, the
/// products and the last pulls.
class HubBank {
  const HubBank({this.note, this.cards = const <HubCard>[], this.nextCursor, this.countries = const <HubCountry>[], this.products = const <String>[], this.pulls = const <HubPull>[], this.linked = true});

  /// The answer of the server as it is. Never throws: a body that is not what we expect is an empty page, and the caller turns that into «not understood».
  factory HubBank.fromJson(Map<String, dynamic> j) {
    final cards = listOf(j['items']).map(HubCard.fromJson).toList();
    final pulls = listOf(j['pulls']).map(HubPull.fromJson).toList();
    // not linked and nothing was ever pulled: the «not linked yet» words (not an empty list)
    if (j['linked'] == false && cards.isEmpty && !pulls.any((p) => p.tried)) return HubBank(note: j['reason'] == 'key_unreadable' ? HubNote.keyUnreadable : HubNote.unlinked, linked: false);
    return HubBank(
      cards: cards,
      nextCursor: strOf(j['nextCursor']),
      countries: listOf(j['countries']).where((c) => strOf(c['code']) != null).map((c) => HubCountry(strOf(c['code'])!, cleanText(c['name']) ?? strOf(c['code'])!)).toList(),
      products: (j['products'] is List ? (j['products'] as List).whereType<String>() : const <String>[]).where((p) => p.isNotEmpty).toList(),
      pulls: pulls,
      linked: j['linked'] != false,
    );
  }

  final HubNote? note;
  final List<HubCard> cards;
  final String? nextCursor;
  final List<HubCountry> countries;
  final List<String> products;
  final List<HubPull> pulls;
  final bool linked;

  bool get isEmpty => note == null && cards.isEmpty;

  HubBank plus(HubBank next) => HubBank(cards: [...cards, ...next.cards], nextCursor: next.nextCursor, countries: countries, products: products, pulls: pulls, linked: linked);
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
    };

/// The words of why a pull of one door did not work; a code it does not know is the generic sentence (never a raw code on the screen).
String hubPullErrorWord(String? code) => switch (code) {
      'not_ready' => S.hubPullErrorsNotReady,
      'not_built' => S.hubPullErrorsNotBuilt,
      'not_linked' => S.hubPullErrorsNotLinked,
      'partial' => S.hubPullErrorsPartial,
      _ => hubFailureWord(ApiFailure(FailureKind.server, S.hubErrorsGeneric, code: code)),
    };

/// «آخر سحبة» for the video bank and for each country of the list. Not pulled yet «—»; a failed last try and a partial pull are said.
List<String> hubPullLines(HubBank b) {
  String one(String label, HubPull? p) {
    final base = '$label: ${dayText(p?.lastOkDay)}';
    if (p == null || !p.tried) return base;
    if (p.ok == false) return '$base · ${S.hubLastTryFailed}: ${hubPullErrorWord(p.error)}';
    return p.error == 'partial' ? '$base · ${S.hubPullErrorsPartial}' : base;
  }

  HubPull? find(String kind, String? country) {
    for (final p in b.pulls) {
      if (p.kind == kind && p.country == country) return p;
    }
    return null;
  }

  return [one(S.hubVideosTitle, find('videos', null)), for (final c in b.countries) one(c.name, find('results', c.code))];
}

/// What «اسحب هلق» answered, in words: not linked · the doors that did not work with their reasons · done.
String hubPulledWord(Map<String, dynamic> j, List<HubCountry> countries) {
  if (j['linked'] == false) return j['reason'] == 'key_unreadable' ? S.hubKeyUnreadable : S.hubUnlinked;
  if (j['running'] == true) return S.hubPullRunning;
  final failed = listOf(j['doors']).where((d) => d['ok'] == false).map((d) {
    final label = d['kind'] == 'videos' ? S.hubVideosTitle : (countries.where((c) => c.code == d['country']).map((c) => c.name).firstOrNull ?? dash(d['country']));
    return '$label: ${hubPullErrorWord(strOf(d['error']))}';
  }).toList();
  if (failed.isNotEmpty) return '${S.hubPulledWith} ${failed.join(' · ')}';
  return listOf(j['doors']).any((d) => d['error'] == 'partial') ? S.hubPulledPartial : S.hubPulled;
}

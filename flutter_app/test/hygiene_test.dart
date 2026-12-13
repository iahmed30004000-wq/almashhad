import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

List<File> dartFiles(String dir) => Directory(dir).listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart')).toList();

String codeOf(String line) {
  final i = line.indexOf('//');
  return i < 0 ? line : line.substring(0, i);
}

void main() {
  final hand = dartFiles('lib').where((f) => !f.path.endsWith('.g.dart')).toList();

  test('no screen writes an Arabic sentence by hand: every Arabic word lives in the generated file', () {
    final arabic = RegExp('[؀-ۿ]');
    final offenders = <String>[];
    for (final f in hand) {
      for (final line in f.readAsLinesSync()) {
        if (arabic.hasMatch(codeOf(line))) offenders.add('${f.path}: ${line.trim()}');
      }
    }
    expect(offenders, isEmpty);
  });

  test('no colour is written by hand outside the site\'s palette and the theme\'s own blends', () {
    final raw = RegExp(r'Color\(0x[0-9A-Fa-f]{8}\)');
    final allowed = <String>['mashhad_theme.dart', 'sign_in_screen.dart'];
    final offenders = <String>[];
    for (final f in hand) {
      if (allowed.any(f.path.endsWith)) continue;
      for (final line in f.readAsLinesSync()) {
        if (raw.hasMatch(codeOf(line))) offenders.add('${f.path}: ${line.trim()}');
      }
    }
    expect(offenders, isEmpty);
  });

  test('the app talks to its own origin only: no address in the code but the default origin', () {
    final url = RegExp(r'https?://');
    final offenders = <String>[];
    for (final f in hand) {
      for (final line in f.readAsLinesSync()) {
        if (url.hasMatch(codeOf(line)) && !f.path.endsWith('app_config.dart')) offenders.add('${f.path}: ${line.trim()}');
      }
    }
    expect(offenders, isEmpty);
  });

  test('every door the code calls is one the site\'s server already has', () {
    // new doors go to docs/STATE.md under «بيستنى», never into the app first
    const known = {'/api/login', '/api/logout', '/api/me'};
    final path = RegExp(r"'(/api/[a-z0-9/_:-]*)'");
    final used = <String>{};
    for (final f in hand) {
      for (final m in path.allMatches(f.readAsStringSync())) {
        used.add(m.group(1)!);
      }
    }
    expect(used.difference(known), isEmpty);
  });

  test('the generated files are the site\'s: the script says they are up to date', () async {
    final result = await Process.run('node', ['--experimental-strip-types', '--no-warnings', '../scripts/build-flutter-generated.mjs', '--check']);
    if (result.exitCode == 127) return; // no node on this machine: CI runs the same check
    expect(result.exitCode, 0, reason: '${result.stdout}${result.stderr}');
  }, skip: Platform.environment['NO_NODE'] == '1');
}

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

  test('no colour is written by hand: every colour is a token of the site (palette.g.dart) or a blend of them', () {
    final raw = RegExp(r'Color\(0x[0-9A-Fa-f]{8}\)');
    final offenders = <String>[];
    for (final f in hand) {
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
    // a `$id` inside a path is written `:id` here
    const known = {
      '/api/login', '/api/logout', '/api/me',
      // phase 2: the work board
      // phase 4: the assembler
      '/api/pieces/combos/counts', '/api/pieces/combos', '/api/pieces/combos/:id', '/api/pieces/combos/:id/watched', '/api/pieces/combos/:id/verdict',
      // phase 5: products, links and how each link downloaded
      '/api/products', '/api/links', '/api/jobs/downloads',
      // phase 3: the bank
      '/api/pieces/summary', '/api/pieces/gap', '/api/pieces',
      // the media buyer's video bank and test results, read only, through the site
      '/api/hub/videos', '/api/hub/test-results',
      '/api/jobs/summary', '/api/jobs', '/api/jobs/:id/requeue', '/api/jobs/:id/done', '/api/jobs/:id/cancel',
    };
    final path = RegExp(r"'(/api/[^']*)'");
    final used = <String>{};
    for (final f in hand) {
      for (final m in path.allMatches(f.readAsStringSync())) {
        used.add(m.group(1)!.replaceAll(RegExp(r'\$\{[^}]*\}|\$\w+'), ':id'));
      }
    }
    expect(used.difference(known), isEmpty);
  });

  test('the generated files are the site\'s: the script says they are up to date', () async {
    final ProcessResult result;
    try {
      result = await Process.run('node', ['--experimental-strip-types', '--no-warnings', '${Directory.current.parent.path}/scripts/build-flutter-generated.mjs', '--check']);
    } on ProcessException {
      // no node on this machine: the CI runs the same check as its own step
      return;
    }
    expect(result.exitCode, 0, reason: '${result.stdout}${result.stderr}');
  });
}

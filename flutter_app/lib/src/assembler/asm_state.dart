import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../auth/session.dart';
import '../bank/bank_state.dart';
import '../data/feed.dart';
import '../net/api_result.dart';
import '../net/doors.dart';
import 'asm_data.dart';

final asmProvider = NotifierProvider.autoDispose.family<AsmNotifier, Feed<AsmData>, String>(AsmNotifier.new);

/// The product the person picked (null: the first one).
class AsmProductNotifier extends Notifier<String?> {
  @override
  String? build() => null;

  void pick(String code) => state = code;
}

/// Kept alive: the universe picks a product before the assembler's place has been opened. Reset when the session ends (the router does it).
final asmProductProvider = NotifierProvider<AsmProductNotifier, String?>(AsmProductNotifier.new);

/// A video with its path, read when its sheet opens.
final comboDetailProvider = FutureProvider.autoDispose.family<ApiResult<ComboDetail>, String>((ref, id) async {
  final r = await askDoor(ref.read, '/api/pieces/combos/${Uri.encodeComponent(id)}');
  return switch (r) { Ok(:final value) => Ok(ComboDetail.fromJson(value)), Err(:final failure) => Err<ComboDetail>(failure) };
});

enum Verdict { worked, failed }

/// Marks a video watched («تم»), or judges it (worked → golden, failed → closed). Session-only doors of the site. Returns null when it worked, or the
/// failure; the video's product is read again either way (except a 401). [read] must outlive the card that asked.
Future<ApiFailure?> markWatched(Reader read, String product, String id) =>
    _act(read, product, '/api/pieces/combos/${Uri.encodeComponent(id)}/watched', const <String, Object?>{});

Future<ApiFailure?> judge(Reader read, String product, String id, Verdict verdict) =>
    _act(read, product, '/api/pieces/combos/${Uri.encodeComponent(id)}/verdict', {'verdict': verdict == Verdict.worked ? 'worked' : 'failed'});

Future<ApiFailure?> _act(Reader read, String product, String path, Map<String, Object?> body) async {
  final r = await sendDoor(read, path, body);
  // not after a sign-out (the providers would be built again for nobody); a 401 on the write is that sign-out
  if (read(sessionProvider).gate == Gate.inside && !(r is Err<Map<String, dynamic>> && r.failure.signedOut)) {
    await Future.wait([read(asmProvider(product).notifier).load(), read(bankProvider.notifier).load()]);
  }
  return switch (r) { Ok() => null, Err(:final failure) => failure };
}

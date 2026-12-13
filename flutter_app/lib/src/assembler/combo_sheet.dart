import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/format.dart';
import '../ui/state_views.dart';
import '../ui/status_chip.dart';
import 'asm_data.dart';
import 'asm_labels.dart';
import 'asm_state.dart';

/// One video with its path: the pieces in the order they are cut together. Read when it opens, with its own loading, error and retry.
Future<void> showComboSheet(BuildContext context, ComboCard card) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: MashhadColors.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.65,
        maxChildSize: 0.92,
        builder: (context, scroll) => _ComboBody(card: card, scroll: scroll),
      ),
    );

class _ComboBody extends ConsumerWidget {
  const _ComboBody({required this.card, required this.scroll});

  final ComboCard card;
  final ScrollController scroll;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(comboDetailProvider(card.id));
    return ListView(
      controller: scroll,
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
      children: [
        Row(children: [
          Expanded(child: Text(card.code, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: MashhadColors.cyan))),
          const SizedBox(width: 8),
            Flexible(child: StatusChip(text: comboStateWord(card.state), color: comboStateColor(card.state))),
        ]),
        Text('${S.phoneAsmSeries} ${card.batch}', style: const TextStyle(color: MashhadColors.dim)),
        const SizedBox(height: 14),
        Text(S.phoneAsmPath, style: const TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        detail.when(
          loading: () => const SizedBox(height: 120, child: LoadingView()),
          error: (_, _) => ErrorView(message: S.phoneNetUnreadable, onRetry: () => ref.invalidate(comboDetailProvider(card.id))),
          data: (r) => switch (r) {
            Err(:final failure) => ErrorView(message: failure.message, onRetry: () => ref.invalidate(comboDetailProvider(card.id))),
            Ok(:final value) => value.pieces.isEmpty
                ? EmptyView(message: S.phoneEmpty)
                : Column(children: [
                    for (final p in value.pieces)
                      Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        decoration: BoxDecoration(color: MashhadSurface.card, border: Border.all(color: MashhadColors.line), borderRadius: BorderRadius.circular(12)),
                        child: Row(children: [
                          ConstrainedBox(constraints: const BoxConstraints(minWidth: 26), child: Text('${p.pos}', style: const TextStyle(color: MashhadColors.dim, fontWeight: FontWeight.w700))),
                          Expanded(
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(p.label, style: const TextStyle(fontWeight: FontWeight.w600)),
                              Text(p.name == null ? p.sourceLabel : '${p.sourceLabel} — ${p.name}', style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
                            ]),
                          ),
                          Text(p.code, textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.cyan, fontWeight: FontWeight.w700)),
                        ]),
                      ),
                    if (value.verdictAt != null)
                      Padding(padding: const EdgeInsets.only(top: 6), child: Text('${S.phoneAsmJudgedAt} ${agoOf(DateTime.now(), value.verdictAt!)}', style: const TextStyle(color: MashhadColors.dim))),
                  ]),
          },
        ),
      ],
    );
  }
}

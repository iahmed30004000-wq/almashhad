import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/format.dart';
import 'bank_data.dart';

/// One piece in full: its number, what it is, how it is described, how many videos used it. Long-press a link to copy it.
Future<void> showPieceSheet(BuildContext context, PieceView p, Map<String, String> sources, String? productName, DateTime now) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: MashhadColors.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.6,
        maxChildSize: 0.92,
        builder: (context, scroll) => ListView(
          controller: scroll,
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
          children: [
            Text(p.label, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            if (p.name != null) Text(p.name!, style: const TextStyle(color: MashhadColors.dim)),
            const SizedBox(height: 12),
            _Line(S.phoneBankPieceCode, p.code, ltr: true),
            _Line(S.product, productName ?? p.product ?? S.general),
            _Line(S.source, sources[p.source] ?? p.source),
            _Line(S.phoneBankPieceState, p.state == 'retired' ? S.phoneBankPieceRetired : S.phoneBankPieceReady),
            _Line(S.phoneBankPieceCleanLabel, p.clean == null ? S.phoneBankPieceCleanUnknown : (p.clean! ? S.phoneBankPieceCleanYes : S.phoneBankPieceCleanNo)),
            _Line(S.phoneBankPieceUses, '${p.uses}'),
            if (p.durationMs != null) _Line(S.phoneBankPieceDuration, '${(p.durationMs! / 1000).toStringAsFixed(1)} ${S.phoneBankPieceSeconds}'),
            if (p.description != null) _Line(S.phoneBankPieceDescription, p.description!),
            if (p.shotDesc != null) _Line(S.phoneBankPieceShot, p.shotDesc!),
            if (p.createdAt != null) _Line(S.phoneBankPieceAdded, agoOf(now, p.createdAt!)),
            if (p.driveUrl != null) _Line(S.phoneBankPieceDrive, p.driveUrl!, ltr: true, copy: true),
          ],
        ),
      ),
    );

class _Line extends StatelessWidget {
  const _Line(this.label, this.value, {this.ltr = false, this.copy = false});

  final String label;
  final String value;
  final bool ltr;
  final bool copy;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 104, child: Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
          Expanded(
            child: GestureDetector(
              onLongPress: copy ? () => Clipboard.setData(ClipboardData(text: value)) : null,
              child: Text(value, textDirection: ltr ? TextDirection.ltr : null, textAlign: ltr ? TextAlign.left : null, style: const TextStyle(fontSize: 14)),
            ),
          ),
        ]),
      );
}

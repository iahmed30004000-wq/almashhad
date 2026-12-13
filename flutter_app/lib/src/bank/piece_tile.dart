import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import 'bank_data.dart';
import 'piece_sheet.dart';

/// One piece in a list: its kind, its name or description, its number; a tap opens its sheet. Used by the bank and by a library of the universe.
class PieceTile extends StatelessWidget {
  const PieceTile({super.key, required this.piece, required this.sources, required this.productName, required this.now});

  final PieceView piece;
  final Map<String, String> sources;
  final String? productName;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final p = piece;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: MashhadSurface.card,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: MashhadColors.line)),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => showPieceSheet(context, p, sources, productName, now),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.label, style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text(p.name ?? p.description ?? p.code, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
                ]),
              ),
              const SizedBox(width: 8),
              Text(p.code, textDirection: TextDirection.ltr, style: const TextStyle(color: MashhadColors.cyan, fontWeight: FontWeight.w700)),
              if (p.clean == false) ...[
                const SizedBox(width: 8),
                Icon(Icons.block, size: 16, color: MashhadColors.red, semanticLabel: S.phoneBankPieceCleanNo),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}

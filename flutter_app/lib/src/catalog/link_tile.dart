import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/mashhad_theme.dart';
import '../theme/palette.g.dart';
import '../ui/status_chip.dart';
import 'catalog_data.dart';
import 'catalog_labels.dart';
import 'catalog_sheets.dart';

/// One reference link in a list: its number, platform and account, its product, how its download went; a tap opens its sheet.
class LinkTile extends StatelessWidget {
  const LinkTile({super.key, required this.link, required this.download, required this.downloadsOk, required this.now});

  final LinkView link;
  final DownloadView? download;
  final bool downloadsOk;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final who = [platformWord(link.platform), if (link.account != null) link.account!].join(' · ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => showLinkSheet(context, link, download, downloadsOk, now),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: MashhadSurface.card,
            border: Border.all(color: download != null && download!.notDownloaded ? MashhadColors.red.withValues(alpha: 0.6) : MashhadColors.line),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(link.code, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: MashhadColors.cyan)),
                Text(who, style: const TextStyle(color: MashhadColors.dim, fontSize: 13)),
                Text(link.productCode ?? S.general, style: const TextStyle(color: MashhadColors.faint, fontSize: 12)),
              ]),
            ),
            if (download != null) Flexible(child: StatusChip(text: downloadWord(download!.state), color: downloadColor(download!.state))),
          ]),
        ),
      ),
    );
  }
}

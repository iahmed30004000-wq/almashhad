import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/format.dart';
import 'catalog_data.dart';
import 'catalog_labels.dart';

Future<void> _sheet(BuildContext context, List<Widget> Function(BuildContext) children) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: MashhadColors.bg,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.6,
        maxChildSize: 0.92,
        builder: (context, scroll) => ListView(controller: scroll, padding: const EdgeInsets.fromLTRB(20, 16, 20, 28), children: children(context)),
      ),
    );

/// One link: where it points, who brought it, and how its download went.
Future<void> showLinkSheet(BuildContext context, LinkView l, DownloadView? d, bool downloadsOk, DateTime now) => _sheet(context, (context) => [
      Text(l.code, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: MashhadColors.cyan)),
      const SizedBox(height: 12),
      _Line(S.phoneCatalogUrl, l.url, ltr: true),
      _Line(S.product, l.productCode ?? S.general),
      if (l.account != null) _Line(S.phoneCatalogAccount, l.account!),
      if (l.foundBy != null) _Line(S.phoneCatalogFoundBy, l.foundBy!),
      if (l.createdAt != null) _Line(S.phoneCatalogAdded, agoOf(now, l.createdAt!)),
      const SizedBox(height: 8),
      if (d != null) ...[
        _Line(S.phoneCatalogDownloadState, downloadWord(d.state)),
        if (d.attempts > 0) _Line(S.phoneCatalogAttempts, '${d.attempts}'),
        if (d.reason != null) _Line(S.phoneCatalogWhy, d.reason!),
        if (d.at != null) _Line(S.phoneCatalogUpdated, agoOf(now, d.at!)),
      ] else
        Text(downloadsOk ? S.phoneCatalogNoDownload : S.phoneCatalogDownloadsMissing, style: const TextStyle(color: MashhadColors.dim)),
    ]);

class _Line extends StatelessWidget {
  const _Line(this.label, this.value, {this.ltr = false});

  final String label;
  final String value;
  final bool ltr;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 12)),
          SelectableText(value, textDirection: ltr ? TextDirection.ltr : null, style: const TextStyle(fontSize: 15)),
        ]),
      );
}

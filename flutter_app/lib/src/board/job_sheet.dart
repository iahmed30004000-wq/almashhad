import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';
import '../ui/format.dart';
import '../ui/status_chip.dart';
import 'board_data.dart';
import 'board_labels.dart';

/// One job in full: what it is, where it stands, who has it, how it went. Read only; the actions are on the board's card.
Future<void> showJobSheet(BuildContext context, JobView job, DateTime now) => showModalBottomSheet<void>(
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
            Row(children: [
              Expanded(child: Text(job.label, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
              StatusChip(text: statusWord(job.status), color: statusColor(job.status)),
            ]),
            const SizedBox(height: 14),
            _Line(S.phoneJobRole, roleWord(job.role)),
            if (job.ref != null) _Line(S.phoneJobRef, job.ref!, ltr: true, copy: true),
            if (job.stuck) _Line(S.phoneJobReason, S.boardReasonsStuck) else if (job.handReason != null) _Line(S.phoneJobReason, job.handReason!),
            if (job.progress != null) _Line(S.phoneJobProgress, job.progress!),
            _Line(S.phoneJobAttempts, '${job.attempts}'),
            if (job.putAt != null) _Line(S.phoneJobPut, agoOf(now, job.putAt!)),
            if (job.takenAt != null) _Line(S.phoneJobStarted, agoOf(now, job.takenAt!)),
            if (job.heartbeatAt != null) _Line(S.phoneJobBeat, agoOf(now, job.heartbeatAt!)),
            if (job.finishedAt != null) _Line(S.phoneJobFinished, agoOf(now, job.finishedAt!)),
            if (job.result != null) _Line(S.phoneJobResult, job.result!),
            if (job.driveUrl != null) _Line(S.phoneJobDrive, job.driveUrl!, ltr: true, copy: true),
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
          SizedBox(width: 96, child: Text(label, style: const TextStyle(color: MashhadColors.dim, fontSize: 13))),
          Expanded(
            child: GestureDetector(
              onLongPress: copy ? () => Clipboard.setData(ClipboardData(text: value)) : null,
              child: Text(value, textDirection: ltr ? TextDirection.ltr : null, textAlign: ltr ? TextAlign.left : null, style: const TextStyle(fontSize: 14)),
            ),
          ),
        ]),
      );
}

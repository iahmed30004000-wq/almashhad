import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../theme/palette.g.dart';

/// The site's word for a job's status (`T.board.statuses`).
String statusWord(String status) => switch (status) {
      'queued' => S.boardStatusesQueued,
      'running' => S.boardStatusesRunning,
      'needs_hand' => S.boardStatusesNeedsHand,
      'done' => S.boardStatusesDone,
      'canceled' => S.boardStatusesCanceled,
      _ => status,
    };

Color statusColor(String status) => switch (status) {
      'running' => MashhadColors.cyan,
      'needs_hand' => MashhadColors.gold,
      'done' => MashhadColors.ink,
      'canceled' => MashhadColors.faint,
      _ => MashhadColors.dim,
    };

/// The site's word for a job's role (`T.board.roles`).
String roleWord(String? role) => switch (role) {
      'hermes' => S.boardRolesHermes,
      'claude' => S.boardRolesClaude,
      _ => role ?? '—',
    };

/// The site's sentence for a failed action on a job (`T.board.errors`); anything else is the generic one.
String jobErrorWord(ApiFailure f) => switch (f.code) {
      'forbidden' => S.boardErrorsForbidden,
      'not_found' => S.boardErrorsNotFound,
      'bad_state' => S.boardErrorsBadState,
      _ => S.connectFailed,
    };

import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../theme/palette.g.dart';

/// The site's word for a video's state (`T.board.assembler.states`).
String comboStateWord(String state) => switch (state) {
      'planned' => S.boardAssemblerStatesPlanned,
      'queued' => S.boardAssemblerStatesQueued,
      'review' => S.boardAssemblerStatesReview,
      'done' => S.boardAssemblerStatesDone,
      'golden' => S.boardAssemblerStatesGolden,
      'closed' => S.boardAssemblerStatesClosed,
      'canceled' => S.phoneAsmStatesCanceled,
      _ => state,
    };

Color comboStateColor(String state) => switch (state) {
      'golden' => MashhadColors.gold,
      'closed' => MashhadColors.red,
      'review' => MashhadColors.cyan,
      'done' => MashhadColors.ink,
      'canceled' => MashhadColors.faint,
      _ => MashhadColors.dim,
    };

/// The site's sentence for a refused watch/verdict (`T.board.assembler.errors`).
String comboErrorWord(ApiFailure f) => switch (f.code) {
      'not_watched' => S.boardAssemblerErrorsNotWatched,
      'already_judged' => S.boardAssemblerErrorsAlreadyJudged,
      'busy' => S.boardAssemblerErrorsBusy,
      'changed' => S.boardAssemblerErrorsChanged,
      'not_found' => S.boardErrorsNotFound,
      'forbidden' => S.boardErrorsForbidden,
      _ => S.boardAssemblerFailed,
    };

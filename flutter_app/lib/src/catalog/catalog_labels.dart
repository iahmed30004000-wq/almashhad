import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../theme/palette.g.dart';

/// The site's word for a download state (`T.board.downloads.states`).
String downloadWord(String state) => switch (state) {
      'queued' => S.boardDownloadsStatesQueued,
      'running' => S.boardDownloadsStatesRunning,
      'done' => S.boardDownloadsStatesDone,
      'failed' => S.boardDownloadsStatesFailed,
      'stuck' => S.boardDownloadsStatesStuck,
      'canceled' => S.boardDownloadsStatesCanceled,
      _ => state,
    };

Color downloadColor(String state) => switch (state) {
      'running' => MashhadColors.cyan,
      'done' => MashhadColors.ink,
      'failed' => MashhadColors.red,
      'stuck' => MashhadColors.gold,
      'canceled' => MashhadColors.faint,
      _ => MashhadColors.dim,
    };

/// The site's name of a platform (`T.ownPages.platforms`); a platform the site does not name shows as the server wrote it.
String platformWord(String platform) => switch (platform) {
      'youtube' => S.ownPagesPlatformsYoutube,
      'tiktok' => S.ownPagesPlatformsTiktok,
      'instagram' => S.ownPagesPlatformsInstagram,
      'facebook' => S.ownPagesPlatformsFacebook,
      'x' => S.ownPagesPlatformsX,
      'snapchat' => S.ownPagesPlatformsSnapchat,
      _ => platform,
    };

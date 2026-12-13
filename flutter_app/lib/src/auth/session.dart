import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../net/api_result.dart';
import '../net/mashhad_api.dart';
import '../providers.dart';

/// Where the person stands: the session not read yet (the splash stays) · not signed in · in.
enum Gate { starting, signedOut, inside }

class SessionState {
  const SessionState({this.gate = Gate.starting, this.email, this.endedBecause, this.offline = false});

  final Gate gate;

  /// Null in open mode (a server without sign-in) and while offline at start.
  final String? email;

  /// Why the last session ended, shown once on the sign-in screen.
  final String? endedBecause;

  /// Started with a saved session but the server was not reachable: the app is open, the screens say so.
  final bool offline;
}

/// WHO IS SIGNED IN. The session is the site's own cookie (kept encrypted by the cookie storage); the profile comes from `/api/me`. A 401 from anywhere
/// comes to [expired] and the app returns to the sign-in screen saying why. Offline at start keeps the person in when a session is saved.
class SessionController extends Notifier<SessionState> {
  @override
  SessionState build() {
    unawaited(Future<void>.microtask(_start));
    return const SessionState();
  }

  Future<void> _start() async {
    final api = ref.read(mashhadApiProvider);
    final r = await api.me();
    if (!ref.mounted || state.gate != Gate.starting) return;
    switch (r) {
      case Ok(:final value):
        state = SessionState(gate: Gate.inside, email: value.email);
      case Err(:final failure):
        final saved = !failure.signedOut && await api.hasSession();
        if (!ref.mounted || state.gate != Gate.starting) return;
        state = saved ? const SessionState(gate: Gate.inside, offline: true) : const SessionState(gate: Gate.signedOut);
    }
  }

  /// Reads who the person is again (after a retry from the offline banner).
  Future<ApiResult<void>> refresh() async {
    final r = await ref.read(mashhadApiProvider).me();
    if (!ref.mounted) return const Ok<void>(null);
    switch (r) {
      case Ok(:final value):
        state = SessionState(gate: Gate.inside, email: value.email);
        return const Ok<void>(null);
      case Err(:final failure):
        if (failure.signedOut) await expired(failure);
        return Err<void>(failure);
    }
  }

  Future<ApiResult<void>> signIn(String email, String password) async {
    final api = ref.read(mashhadApiProvider);
    final r = await api.login(email, password);
    if (r is Err<void>) return r;
    final me = await api.me();
    if (!ref.mounted) return const Ok<void>(null);
    state = SessionState(gate: Gate.inside, email: me is Ok<Me> ? me.value.email : null);
    return const Ok<void>(null);
  }

  /// Signing out on purpose: the server is told (best effort), then nothing of this person stays on the phone.
  Future<void> signOut() async {
    final api = ref.read(mashhadApiProvider);
    await api.logout();
    await api.clearSession();
    if (!ref.mounted) return;
    state = const SessionState(gate: Gate.signedOut);
  }

  /// The server no longer honours the session.
  Future<void> expired(ApiFailure failure) async {
    if (state.gate == Gate.signedOut) return;
    await ref.read(mashhadApiProvider).clearSession();
    if (!ref.mounted) return;
    state = SessionState(gate: Gate.signedOut, endedBecause: failure.message);
  }

  /// The reason is said once.
  void consumeEndedReason() {
    if (state.endedBecause != null) state = SessionState(gate: state.gate, email: state.email, offline: state.offline);
  }
}

final sessionProvider = NotifierProvider<SessionController, SessionState>(SessionController.new);

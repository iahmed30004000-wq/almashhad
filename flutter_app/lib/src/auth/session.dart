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

  /// Each sign-in starts a new generation: an answer from a call that began before it (a late 401, a late `me`) must not undo it.
  int _generation = 0;

  /// The phone's secure storage can stall on some devices; the splash must not wait on it for ever. (تقني: عدّاد حماية مش رقم تجاري)
  static const Duration storageDeadline = Duration(seconds: 5);

  /// Forgetting the saved session never waits on a stalled keystore, and never throws: the gate is decided by the caller.
  Future<void> _forget(MashhadApi api) async {
    try {
      await api.clearSession().timeout(storageDeadline);
    } catch (_) {
      // the gate closes anyway
    }
  }

  Future<void> _start() async {
    await _decide();
    // only with no session on the phone: the server's sign-out ends every session of the owner, a live one included
    if (ref.mounted && state.gate == Gate.signedOut) unawaited(_tellServerOfParkedLogout());
  }

  Future<void> _decide() async {
    final api = ref.read(mashhadApiProvider);
    try {
      final r = await api.me();
      if (!ref.mounted || state.gate != Gate.starting) return;
      switch (r) {
        case Ok(:final value):
          state = SessionState(gate: Gate.inside, email: value.email);
        case Err(:final failure):
          if (failure.signedOut) {
            // a dead cookie must not let the next offline start in
            await _forget(api);
            if (!ref.mounted || state.gate != Gate.starting) return;
            state = const SessionState(gate: Gate.signedOut);
            return;
          }
          final saved = await api.hasSession().timeout(storageDeadline);
          if (!ref.mounted || state.gate != Gate.starting) return;
          state = saved ? const SessionState(gate: Gate.inside, offline: true) : const SessionState(gate: Gate.signedOut);
      }
    } catch (_) {
      // the phone's secure storage failed: never leave the splash up
      if (ref.mounted && state.gate == Gate.starting) state = const SessionState(gate: Gate.signedOut);
    }
  }

  /// One try each time the app starts, and before every sign-in (the moments the line is surely there; the sign-in waits for it, a few seconds at most): the server hears about a sign-out that never reached it.
  Future<void> _tellServerOfParkedLogout() async {
    try {
      await ref.read(mashhadApiProvider).retryParkedLogout();
    } catch (_) {
      // never throws, but a fake might
    }
  }

  /// Reads who the person is again (after a retry from the offline banner).
  Future<ApiResult<void>> refresh() async {
    final generation = _generation;
    final r = await ref.read(mashhadApiProvider).me();
    if (!ref.mounted || generation != _generation || state.gate != Gate.inside) return const Ok<void>(null);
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
    // the server's sign-out ends every session of the owner: a parked one must reach it BEFORE the new session exists, never after
    await _tellServerOfParkedLogout();
    final r = await api.login(email, password);
    if (r is Err<void>) {
      // a late answer that was cancelled at the deadline may still have left a cookie behind: a failed sign-in leaves nothing
      await _forget(api);
      return r;
    }
    _generation++;
    final me = await api.me();
    if (!ref.mounted) return const Ok<void>(null);
    switch (me) {
      case Ok(:final value):
        state = SessionState(gate: Gate.inside, email: value.email);
      case Err(:final failure):
        // the cookie did not stick (or the server says no): stay out and say so; a network error after a good login lets the person in
        if (failure.signedOut) {
          await _forget(api);
          return Err<void>(failure);
        }
        state = const SessionState(gate: Gate.inside, offline: true);
    }
    return const Ok<void>(null);
  }

  /// The server did not hear the sign-out: no line, or a proxy's 5xx / 429 in front of it. (An answer from the server itself, even a refusal, is heard.)
  static bool _unreached(ApiFailure f) => f.network || (f.status ?? 0) >= 500 || f.status == 429;

  /// Signing out on purpose: the server is told (best effort), then nothing of this person stays on the phone. The gate closes whatever fails.
  Future<void> signOut() async {
    final api = ref.read(mashhadApiProvider);
    _generation++;
    try {
      final r = await api.logout();
      // no line: keep the old cookie aside (encrypted) to tell the server once when the line is back; the phone itself forgets it right away
      if (r is Err<void> && _unreached(r.failure)) await api.parkLogout().timeout(storageDeadline);
    } catch (_) {
      // best effort
    }
    try {
      await _forget(api);
    } finally {
      if (ref.mounted) state = const SessionState(gate: Gate.signedOut);
    }
  }

  /// The server no longer honours the session.
  Future<void> expired(ApiFailure failure) async {
    if (state.gate == Gate.signedOut) return;
    await _forget(ref.read(mashhadApiProvider));
    if (!ref.mounted) return;
    state = SessionState(gate: Gate.signedOut, endedBecause: failure.message);
  }

  /// The reason is said once.
  void consumeEndedReason() {
    if (state.endedBecause != null) state = SessionState(gate: state.gate, email: state.email, offline: state.offline);
  }
}

final sessionProvider = NotifierProvider<SessionController, SessionState>(SessionController.new);

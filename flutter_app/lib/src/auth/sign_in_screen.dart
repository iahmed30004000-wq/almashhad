import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';
import '../net/api_result.dart';
import '../theme/palette.g.dart';
import '../ui/state_views.dart';
import 'session.dart';

/// The site's login page, on the phone: email, password, one button. The words are the site's own; the answers are the site's own (wrong / too many /
/// server / no connection). Empty fields are said before any call. While the call runs the button shows it and everything else holds still.
class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  bool _busy = false;
  bool _show = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final email = _email.text.trim();
    if (email.isEmpty || _password.text.isEmpty) {
      setState(() => _error = S.loginEmpty);
      return;
    }
    ref.read(sessionProvider.notifier).consumeEndedReason();
    setState(() {
      _busy = true;
      _error = null;
    });
    final r = await ref.read(sessionProvider.notifier).signIn(email, _password.text);
    if (!mounted) return;
    switch (r) {
      case Ok():
        // the router moves on by itself when the gate opens; only a good password is offered to the system's saver
        TextInput.finishAutofillContext();
        setState(() => _busy = false);
      case Err(:final failure):
        setState(() {
          _busy = false;
          _error = failure.message;
          if (failure.kind == FailureKind.badCredentials) _password.clear();
        });
    }
  }

  @override
  Widget build(BuildContext context) {
    final ended = ref.watch(sessionProvider.select((s) => s.endedBecause));
    final message = _error ?? ended;
    return Scaffold(
      body: Container(
        decoration: BoxDecoration(
          gradient: RadialGradient(center: const Alignment(0, -0.9), radius: 1.2, colors: [Color.alphaBlend(MashhadColors.cyan.withValues(alpha: 0.07), MashhadColors.bg), MashhadColors.bg]),
        ),
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: AutofillGroup(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Text(S.appName, textAlign: TextAlign.center, style: const TextStyle(fontSize: 52, fontWeight: FontWeight.w700, color: MashhadColors.cyan, height: 1.2)),
                    const SizedBox(height: 32),
                    TextField(
                      controller: _email,
                      enabled: !_busy,
                      keyboardType: TextInputType.emailAddress,
                      autocorrect: false,
                      enableSuggestions: false,
                      textDirection: TextDirection.ltr,
                      autofillHints: const [AutofillHints.email],
                      textInputAction: TextInputAction.next,
                      onSubmitted: (_) => _passwordFocus.requestFocus(),
                      decoration: InputDecoration(labelText: S.loginEmail, prefixIcon: const Icon(Icons.alternate_email)),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _password,
                      focusNode: _passwordFocus,
                      enabled: !_busy,
                      obscureText: !_show,
                      textDirection: TextDirection.ltr,
                      autofillHints: const [AutofillHints.password],
                      textInputAction: TextInputAction.done,
                      onSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        labelText: S.loginPassword,
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          tooltip: _show ? S.phoneHidePassword : S.phoneShowPassword,
                          icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                          onPressed: () => setState(() => _show = !_show),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    AnimatedSize(
                      duration: const Duration(milliseconds: 180),
                      child: message == null
                          ? const SizedBox(width: double.infinity)
                          : Padding(
                              padding: const EdgeInsets.only(bottom: 14),
                              child: Semantics(
                                liveRegion: true,
                                child: Container(
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(
                                    color: MashhadColors.red.withValues(alpha: 0.1),
                                    border: Border.all(color: MashhadColors.red.withValues(alpha: 0.5)),
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Row(children: [
                                    const Icon(Icons.error_outline, color: MashhadColors.red, size: 20),
                                    const SizedBox(width: 10),
                                    Expanded(child: Text(message, style: const TextStyle(color: MashhadColors.ink, fontSize: 14))),
                                  ]),
                                ),
                              ),
                            ),
                    ),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: _busy
                          ? Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                              const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: MashhadColors.bg)),
                              const SizedBox(width: 12),
                              Text(S.phoneSigningIn),
                            ])
                          : Text(S.loginSubmit),
                    ),
                    const SizedBox(height: 28),
                    const Center(child: UntestedBadge()),
                  ]),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

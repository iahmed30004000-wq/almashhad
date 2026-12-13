/// Where the app talks to: the site's own address. One compile-time value (`--dart-define=MASHHAD_ORIGIN=https://…`), https only.
class AppConfig {
  const AppConfig._(this.origin);

  /// The address without a trailing slash: `https://host` (the server's guard compares this to its own host).
  final String origin;

  static const String _defined = String.fromEnvironment('MASHHAD_ORIGIN', defaultValue: 'https://mashhad.zakiai.io');

  static AppConfig fromEnvironment() => AppConfig.parse(_defined);

  /// A bare address: scheme https, a host, nothing else but an optional port. Anything else is a build mistake, so it throws.
  factory AppConfig.parse(String raw) {
    final uri = Uri.tryParse(raw.trim());
    final ok = uri != null && uri.scheme == 'https' && uri.host.isNotEmpty && uri.userInfo.isEmpty && (uri.path.isEmpty || uri.path == '/') && !uri.hasQuery && !uri.hasFragment;
    if (!ok) throw FormatException('MASHHAD_ORIGIN must be https://host[:port], got: $raw');
    return AppConfig._('https://${uri.host}${uri.hasPort ? ':${uri.port}' : ''}');
  }

  String get baseUrl => origin;
  String get host => Uri.parse(origin).host;
}

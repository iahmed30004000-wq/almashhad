import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n/strings.g.dart';

/// The places of the site on the phone, in the order of a person's day. Each one is a branch of the router; its words are the site's.
class Place {
  const Place(this.path, this.label, this.icon, this.selectedIcon);
  final String path;
  final String label;
  final IconData icon;
  final IconData selectedIcon;
}

const List<Place> places = <Place>[
      Place('/universe', S.phoneTabsUniverse, Icons.hub_outlined, Icons.hub),
      Place('/board', S.phoneTabsBoard, Icons.checklist_outlined, Icons.checklist),
      Place('/bank', S.phoneTabsBank, Icons.inventory_2_outlined, Icons.inventory_2),
      Place('/assembler', S.phoneTabsAssembler, Icons.movie_filter_outlined, Icons.movie_filter),
      Place('/me', S.phoneTabsMe, Icons.person_outline, Icons.person),
    ];

/// The bar at the bottom; each place keeps where the person was in it.
class NavShell extends StatelessWidget {
  const NavShell({super.key, required this.shell});

  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context) {
    final all = places;
    return Scaffold(
      body: shell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: shell.currentIndex,
        onDestinationSelected: (i) => shell.goBranch(i, initialLocation: i == shell.currentIndex),
        destinations: [for (final p in all) NavigationDestination(icon: Icon(p.icon), selectedIcon: Icon(p.selectedIcon), label: p.label)],
      ),
    );
  }
}

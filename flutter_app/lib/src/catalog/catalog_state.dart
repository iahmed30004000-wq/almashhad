import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed.dart';
import 'catalog_data.dart';

final catalogProvider = NotifierProvider.autoDispose<CatalogNotifier, Feed<CatalogData>>(CatalogNotifier.new);

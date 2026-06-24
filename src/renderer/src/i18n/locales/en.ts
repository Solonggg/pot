/**
 * English copy (PoE-conventional terms). Keys mirror cn.ts.
 * author: wangjie
 */
const en: Record<string, string> = {
  // —— Search results ——
  'results.empty': 'No search yet — build conditions in Market Search first.',
  'results.noMatch': 'No matching listings. Try loosening the filters.',
  'results.summary': '{total} total · {fetched} fetched',
  'results.cached': ' (cached)',
  'results.retryAfter': ' (retry in ~{sec}s)',

  // —— Item card / row ——
  'item.online': 'Online',
  'item.afk': 'AFK',
  'item.offline': 'Offline',
  'item.ilvl': 'Item Level',
  'item.unpriced': 'Unpriced',
  'item.requirements': 'Requires',
  'item.copyWhisper': 'Copy Whisper',
  'item.copied': 'Copied',
  'item.buy': 'Buy In-Game',
  'item.buyLocked': 'Purchase handoff arrives in G8',
  'item.fav': 'Favorite',
  'item.unfav': 'Unfavorite',
  'item.listedAt': 'listed {time}',
  'mod.prefixTier': 'Prefix T{n}',
  'mod.suffixTier': 'Suffix T{n}',

  // —— Relative time ——
  'time.justNow': 'just now',
  'time.minutesAgo': '{n}m ago',
  'time.hoursAgo': '{n}h ago',
  'time.daysAgo': '{n}d ago',

  // —— App frame ——
  'app.workspace': 'Workspace',
  'app.serviceOk': 'Official market service OK',
  'app.league': 'League',
  'app.appName': 'Path of Exile 2 Tool',
  'app.langSwitch': 'Display language',
  'app.min': 'Minimize',
  'app.max': 'Maximize',
  'app.close': 'Close',
  'app.devBuild': 'Dev Build',

  // —— View titles / subtitles ——
  'view.market.title': 'Market Search',
  'view.market.subtitle': 'All official filters; search in Simplified / Traditional Chinese & English',
  'view.results.title': 'Search Results',
  'view.results.subtitle': '',
  'view.results.subtitleDynamic': '{league} ({total} results)',
  'view.prices.title': 'Live Prices',
  'view.prices.subtitle': 'Currency & unique prices — current + 7-day trend (via poe2scout)',
  'view.history.title': 'Search History',
  'view.history.subtitle': 'Last 50 searches, one click back to Market Search',
  'view.favorites.title': 'My Favorites',
  'view.favorites.subtitle': 'Item snapshots saved locally; price & availability may have changed',
  'view.regex.title': 'Regex Tool',
  'view.regex.subtitle': 'Shortest highlight regex for in-game shop / market / stash search',
  'view.patches.title': 'Official Patches',
  'view.patches.subtitle': 'Official announcements & source links',
  'view.lexicon.title': 'Lexicon Workbench',
  'view.lexicon.subtitle': 'Local multilingual affix lexicon; your calibrations survive app updates',
  'view.l10n.title': 'Localization Patch',
  'view.l10n.subtitle': 'Game client Simplified-Chinese localization (planned)',
  'view.fx.title': 'Effect Filtering',
  'view.fx.subtitle': 'Skill & ambient effect trimming (planned)',
  'view.settings.title': 'Account & Settings',
  'view.settings.subtitle': 'Login, default preferences & local data boundary',

  // —— Market view ——
  'market.group.type_filters': 'Type & Rarity',
  'market.group.equipment_filters': 'Equipment Stats',
  'market.group.req_filters': 'Level & Attribute Reqs',
  'market.group.map_filters': 'Waystones & Maps',
  'market.group.misc_filters': 'Misc',
  'market.group.trade_filters': 'Trade Filters',
  'market.searchConditions': 'Search Conditions',
  'market.enabledCount': '{n} enabled',
  'market.emptyHint': 'No conditions yet — build below, then hit Search Market.',
  'market.removeCondition': 'Remove condition',
  'market.reset': 'Reset',
  'market.searching': 'Searching…',
  'market.search': 'Search Market',
  'market.itemName': 'Item Name',
  'market.sellerStatus': 'Seller Status',
  'market.itemNamePlaceholder': 'Unique item name (Chinese supported)',
  'market.any': 'Any',
  'market.min': 'Min',
  'market.max': 'Max',
  'market.noCondition': 'No conditions',
  'market.summaryExclude': 'Exclude: ',
  'market.summaryCount': 'Hits ≥{n}: ',

  // —— Affix conditions ——
  'affix.title': 'Affix Conditions',
  'affix.subtitle': 'Search in Simplified / Traditional Chinese & English',
  'affix.logicAnd': 'AND all',
  'affix.logicNot': 'NOT exclude',
  'affix.logicCount': 'COUNT',
  'affix.countMin': 'Hits ≥',
  'affix.countMinAria': 'Minimum hit count',
  'affix.placeholder': 'Enter an affix, e.g. increased physical damage',
  'affix.remove': 'Remove affix',
  'affix.add': '+ Add affix',
  'affix.logicAria': 'Condition logic'
}

export default en

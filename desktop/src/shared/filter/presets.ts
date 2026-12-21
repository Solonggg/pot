/**
 * 过滤器预设物品清单（PoE2 1.0.0「瓦尔克拉斯的征服者」按价值分档）。
 * 基准：NeverSink PoE2 过滤器分档 + PoE2 1.0.0 全量新增物品（game.db 校验）；物品名为游戏英文名。
 * 可在过滤器页点击「按实时物价重排」按 poe.ninja 当前赛季市价动态刷新全部可交易分档组。
 * author: wangjie
 */

export const P = {
  curS: [
    'Albino Rhoa Feather', 'Altered Collarbone', 'Ancient Collarbone', 'Ancient Infuser', 'Ancient Jawbone', 'Ancient Rib',
    "Architect's Orb", 'Bloodstone of Sevira', 'Bloodvial of Eldra', 'Bloodvial of Komaki', 'Bloodvial of Rithva', 'Bloodvial of Sevira',
    'Core Destabiliser', 'Cryptic Key', 'Crystallised Corruption', 'Divine Orb', 'Exceptional Verisium', 'Fracturing Orb',
    'Greater Chaos Orb', "Hinekora's Lock", "Kopec's Orb of Sacrifice", 'Liquid Verisium', 'Mark of Silas', 'Mirror of Kalandra',
    'Orb of Annulment', 'Orb of Extraction', 'Perfect Chaos Orb', 'Perfect Exalted Orb', "Perfect Jeweller's Orb",
    'Preserved Cranium', 'Preserved Vertebrae', 'Shattered Triskelion', "Vaal Armourer's Infuser", "Vaal Blacksmith's Infuser",
    'Vaal Catalysing Infuser', 'Vaal Cultivation Orb', "Yaomac's Orb of Sacrifice"
  ],
  curA: [
    "Gemcutter's Prism", "Kamasa's Orb of Sacrifice", "Medved's Crest of the Circle", "Olroth's Crest of the Sun",
    'Perfect Orb of Augmentation', 'Perfect Regal Orb', 'Raw Bloodstone', "Uhtred's Crest of the Chalice", 'Vaal Orb',
    "Vorana's Crest of the Scythe", "Yugul's Orb of Sacrifice"
  ],
  curB: [
    'Chaos Orb', "Glassblower's Bauble", 'Gnawed Collarbone', 'Greater Exalted Orb', 'Orb of Chance',
    'Perfect Orb of Transmutation', 'Preserved Collarbone', "Vaal Arcanist's Infuser"
  ],
  curC: [
    "Arcanist's Etcher", "Armourer's Scrap", "Blacksmith's Whetstone", 'Exalted Orb', 'Gnawed Jawbone', 'Gnawed Rib',
    "Greater Jeweller's Orb", 'Greater Orb of Augmentation', 'Greater Orb of Transmutation'
  ],
  curD: [
    "Artificer's Orb", 'Chance Shard', 'Greater Regal Orb', 'Orb of Alchemy', 'Preserved Jawbone', 'Preserved Rib',
    'Regal Orb', 'Vaal Siphoner'
  ],
  alloyS: [
    'Celestial Alloy', 'Sovereign Alloy', "The Runebinder's Alloy", "The Runefather's Alloy", 'Transcendent Alloy'
  ],
  alloyA: [
    'Adaptive Alloy', 'Cyclonic Alloy', 'Expansive Alloy', 'Mystic Alloy', 'Prismatic Alloy', 'Protective Alloy',
    'Runic Alloy', 'Swift Alloy'
  ],
  fluxA: ['Perfect Flux', 'Void Flux'],
  fluxB: ['Blazing Flux', 'Chilling Flux', 'Crackling Flux'],
  fluxC: [
    'Thaumaturgic Flux (Level 16)', 'Thaumaturgic Flux (Level 17)', 'Thaumaturgic Flux (Level 18)',
    'Thaumaturgic Flux (Level 19)', 'Thaumaturgic Flux (Level 20)'
  ],
  fluxD: [
    'Thaumaturgic Flux (Level 5)', 'Thaumaturgic Flux (Level 6)', 'Thaumaturgic Flux (Level 7)', 'Thaumaturgic Flux (Level 8)',
    'Thaumaturgic Flux (Level 9)', 'Thaumaturgic Flux (Level 10)', 'Thaumaturgic Flux (Level 11)', 'Thaumaturgic Flux (Level 12)',
    'Thaumaturgic Flux (Level 13)', 'Thaumaturgic Flux (Level 14)', 'Thaumaturgic Flux (Level 15)'
  ],
  conqMatA: [
    'Eternal Gold', 'Revered Starlit Ore', 'Sovereign Iron', 'Undying Hide', 'Venerable Starlit Ore',
    'Veridical Starlit Ore', 'Warding Starlit Ore'
  ],
  conqMatB: ['Auric Gold', 'Incurable Hide', 'Sanguine Iron', 'Starlit Ore'],
  conqMatC: ['Crimson Copper', 'Crimson Iron', 'Crimson Leather', 'Crimson Silver', 'Scarlet Hide', 'Vermilion Gold'],
  emoS: [
    'Ancient Concentrated Liquid Fear', 'Ancient Potent Liquid Contempt', 'Concentrated Liquid Isolation',
    'Potent Liquid Contempt', 'Potent Liquid Ferocity'
  ],
  emoA: ['Ancient Concentrated Liquid Suffering', 'Concentrated Liquid Suffering'],
  emoB: [
    'Ancient Concentrated Liquid Isolation', 'Ancient Diluted Liquid Guilt', 'Ancient Liquid Despair', 'Ancient Potent Liquid Ferocity',
    'Ancient Potent Liquid Melancholy', 'Concentrated Liquid Fear', 'Liquid Despair', 'Liquid Disgust', 'Liquid Paranoia',
    'Potent Liquid Melancholy'
  ],
  emoC: ['Ancient Diluted Liquid Greed', 'Liquid Envy'],
  emoD: ['Ancient Diluted Liquid Ire', 'Ancient Liquid Disgust', 'Ancient Liquid Envy', 'Ancient Liquid Paranoia', 'Diluted Liquid Greed'],
  emoE: ['Diluted Liquid Guilt', 'Diluted Liquid Ire'],
  catS: ['Refined Necrotic Catalyst', 'Refined Reaver Catalyst', 'Refined Sibilant Catalyst'],
  catA: [
    "Chayula's Catalyst", "Esh's Catalyst", 'Necrotic Catalyst', 'Neural Catalyst', 'Reaver Catalyst', 'Refined Carapace Catalyst',
    "Refined Esh's Catalyst", 'Refined Neural Catalyst', 'Refined Skittering Catalyst', "Refined Tul's Catalyst",
    "Refined Uul-Netol's Catalyst", "Refined Xoph's Catalyst", 'Sibilant Catalyst', 'Skittering Catalyst'
  ],
  catB: [
    'Adaptive Catalyst', 'Flesh Catalyst', 'Refined Adaptive Catalyst', "Refined Chayula's Catalyst", 'Refined Flesh Catalyst',
    "Tul's Catalyst", "Uul-Netol's Catalyst", "Xoph's Catalyst"
  ],
  catC: ['Carapace Catalyst'],
  essS: ['Essence of Delirium'],
  essB: [
    'Essence of Abrasion', 'Essence of Horror', 'Essence of Hysteria', 'Essence of Insanity', 'Essence of the Abyss', 'Essence of the Breach',
    'Greater Essence of Alacrity', 'Greater Essence of Haste', 'Greater Essence of Insulation', 'Greater Essence of Opulence',
    'Greater Essence of Ruin', 'Greater Essence of Seeking', 'Perfect Essence of Abrasion', 'Perfect Essence of Battle',
    'Perfect Essence of Electricity', 'Perfect Essence of Enhancement', 'Perfect Essence of Flames', 'Perfect Essence of Haste',
    'Perfect Essence of Opulence', 'Perfect Essence of Ruin', 'Perfect Essence of Seeking', 'Perfect Essence of Sorcery'
  ],
  essC: [
    'Greater Essence of Abrasion', 'Greater Essence of Command', 'Greater Essence of Enhancement', 'Greater Essence of Thawing',
    'Greater Essence of the Infinite', 'Perfect Essence of Alacrity', 'Perfect Essence of Command', 'Perfect Essence of Ice',
    'Perfect Essence of Insulation', 'Perfect Essence of the Mind'
  ],
  essD: [
    'Essence of Alacrity', 'Essence of Battle', 'Essence of Command', 'Essence of Electricity', 'Essence of Enhancement', 'Essence of Flames',
    'Essence of Grounding', 'Essence of Haste', 'Essence of Ice', 'Essence of Insulation', 'Essence of Opulence', 'Essence of Ruin',
    'Essence of Seeking', 'Essence of Sorcery', 'Essence of Thawing', 'Essence of the Body', 'Essence of the Infinite', 'Essence of the Mind',
    'Greater Essence of Electricity', 'Greater Essence of Flames', 'Greater Essence of Grounding', 'Greater Essence of Ice',
    'Greater Essence of Sorcery', 'Greater Essence of the Body', 'Lesser Essence of Abrasion', 'Lesser Essence of Alacrity',
    'Lesser Essence of Battle', 'Lesser Essence of Command', 'Lesser Essence of Electricity', 'Lesser Essence of Enhancement',
    'Lesser Essence of Flames', 'Lesser Essence of Grounding', 'Lesser Essence of Haste', 'Lesser Essence of Ice',
    'Lesser Essence of Insulation', 'Lesser Essence of Opulence', 'Lesser Essence of Ruin', 'Lesser Essence of Seeking',
    'Lesser Essence of Sorcery', 'Lesser Essence of Thawing', 'Lesser Essence of the Body', 'Lesser Essence of the Infinite',
    'Lesser Essence of the Mind', 'Perfect Essence of Grounding', 'Perfect Essence of Thawing', 'Perfect Essence of the Body',
    'Perfect Essence of the Infinite'
  ],
  essE: ['Greater Essence of Battle', 'Greater Essence of the Mind'],
  omenS: [
    'Omen of Chance', 'Omen of Dextral Annulment', 'Omen of Dextral Erasure', 'Omen of Greater Annulment',
    'Omen of Homogenising Coronation', 'Omen of Homogenising Exaltation', 'Omen of Light', 'Omen of Recombination',
    'Omen of Sanctification', 'Omen of Sinistral Annulment', 'Omen of Sinistral Erasure', 'Omen of Whittling'
  ],
  omenA: [
    "Aldur's Saga", "Medved's Saga", "Olroth's Saga", 'Omen of Abyssal Echoes', 'Omen of Amelioration', 'Omen of Bartering',
    'Omen of Chaotic Effectiveness', 'Omen of Chaotic Monsters', 'Omen of Chaotic Quantity', 'Omen of Chaotic Rarity',
    'Omen of Corruption', 'Omen of Dextral Exaltation', 'Omen of Reinforcements', 'Omen of Secret Compartments',
    'Omen of the Blessed', 'Omen of the Hunt', "Uhtred's Saga", "Vorana's Saga"
  ],
  omenB: [
    'Omen of Dextral Coronation', 'Omen of Dextral Crystallisation', 'Omen of Dextral Necromancy', 'Omen of Greater Exaltation',
    'Omen of Resurgence', 'Omen of Sinistral Coronation', 'Omen of Sinistral Crystallisation', 'Omen of Sinistral Exaltation',
    'Omen of the Ancients'
  ],
  omenC: [
    'Omen of Answered Prayers', 'Omen of Catalysing Exaltation', 'Omen of Dextral Alchemy', 'Omen of Refreshment',
    'Omen of Sinistral Alchemy', 'Omen of Sinistral Necromancy', 'Omen of the Blackblooded'
  ],
  omenD: ['Omen of Gambling', 'Omen of the Sovereign'],
  omenE: ['Omen of Putrefaction', 'Omen of the Liege'],
  augS: [
    "Aldur's Legacy", 'Ancient Rune of Blades', 'Ancient Rune of Extraction', 'Ancient Rune of Mechanism', 'Carved Majesty',
    'Carved Mischief', "Citaqualotl's Thesis", 'Emergent Possibility', 'Emergent Vigour', "Farrul's Rune of the Chase",
    "Jiquani's Thesis", "Kurgal's Gaze", 'Masterwork Rune', 'Perfect Mind Rune', 'Perfect Vision Rune', "Quipolatl's Thesis",
    'Raven-Touched Shard', 'Soul Core of Vizoma', "Tecrod's Gaze"
  ],
  augA: [
    "Astrid's Creativity", "Atziri's Soul Core of Devotion", "Cadigan's Epiphany", 'Emergent Instinct', 'Emergent Protection', 'Fox Idol',
    'Greater Rune of Alacrity', 'Greater Rune of Leadership', 'Greater Rune of Tithing', "Guatelitzi's Thesis", 'Idol of Egrin',
    'Idol of Eramir', 'Idol of Sirrius', "Jiquani's Soul Core of Automation", "Jiquani's Soul Core of Malediction",
    "Jiquani's Soul Core of Radiance", "Jiquani's Soul Core of Rallying", "Jiquani's Soul Core of Snares",
    "Jiquani's Soul Core of Squalls", "Jiquani's Soul Core of Targeting", "Katla's Gloom", "Medved's Tending",
    'Perfect Adept Rune', 'Perfect Body Rune', 'Perfect Charging Rune', 'Perfect Desert Rune', 'Perfect Glacial Rune',
    'Perfect Inspiration Rune', 'Perfect Iron Rune', 'Perfect Rebirth Rune', 'Perfect Resolve Rune', 'Perfect Robust Rune',
    'Perfect Stone Rune', 'Perfect Storm Rune', 'Perfect Ward Rune', "Quipolatl's Soul Core of Flow", 'Rabbit Idol',
    'Soul Core of Azcapa', 'Soul Core of Cholotl', 'Soul Core of Quipolatl', "Thane Grannell's Rune of Mastery",
    "The Greatwolf's Rune of Willpower", "Thrud's Might", 'Warding Rune of Reinforcement'
  ],
  augB: [
    "Amanamu's Gaze", 'Ancient Rune of Decay', 'Ancient Rune of Detonation', 'Ancient Rune of Discovery', 'Ancient Rune of Retaliation',
    'Ancient Rune of Shattering', 'Ancient Rune of Splinters', 'Ancient Rune of the Horde', 'Ancient Rune of Witchcraft',
    "Atmohua's Soul Core of Retreat", "Atziri's Soul Core of Alacrity", "Atziri's Soul Core of Inoculation", "Atziri's Soul Core of Vitality",
    'Bear Idol', 'Betrayal of Aldur', 'Boar Idol', 'Carved Cunning', 'Carved Tenacity', "Countess Seske's Rune of Archery",
    "Courtesan Mannan's Rune of Cruelty", "Craiceann's Rune of Recovery", "Craiceann's Rune of Warding", "Farrul's Rune of Grace",
    "Farrul's Rune of the Hunt", "Fenumus' Rune of Agony", "Fenumus' Rune of Draining", "Fenumus' Rune of Spinning",
    'Greater Ward Rune', "Guatelitzi's Soul Core of Endurance", 'Hawk Idol', "Hedgewitch Assandra's Rune of Wisdom",
    'Idol of Alira', 'Idol of Eeshta', 'Idol of Greust', 'Idol of Grold', 'Idol of Kraityn', 'Idol of Maxarius', 'Idol of Oak',
    'Idol of Ralakesh', 'Idol of Silk', 'Idol of the Martyr', 'Idol of the Pharisee', 'Idol of Thruldana', 'Idol of Yeena',
    'Ire of Aldur', "Jiquani's Soul Core of Abundance", "Jiquani's Soul Core of Munitions", "Jiquani's Soul Core of Quaking",
    "Jiquani's Soul Core of Rippling", "Jiquani's Soul Core of Severing", "Jiquani's Soul Core of Thundering", "Kolr's Hunt",
    "Lady Hestra's Rune of Winter", "Legacy of Adonia's Ego", 'Legacy of Aegis Aurora', 'Legacy of Alkem Eira',
    'Legacy of Amor Mandragora', 'Legacy of Ashrend', 'Legacy of Blackbraid', 'Legacy of Bluetongue', 'Legacy of Brain Rattler',
    'Legacy of Bramblejack', 'Legacy of Briarpatch', 'Legacy of Briskwrap', 'Legacy of Bristleboar', "Legacy of Brynhand's Mark",
    'Legacy of Bushwhack', 'Legacy of Candlemaker', "Legacy of Chernobog's Pillar", 'Legacy of Crown of Thorns', 'Legacy of Cursecarver',
    'Legacy of Deathblow', 'Legacy of Deidbell', 'Legacy of Dionadair', 'Legacy of Duality', 'Legacy of Dunkelhalt',
    'Legacy of Dusk Vigil', "Legacy of Edyrn's Tusks", 'Legacy of Elevore', "Legacy of Erian's Cobble", "Legacy of Ervig's Cane",
    'Legacy of Eyes of the Runefather', 'Legacy of Ezomyte Peak', 'Legacy of Facebreaker', 'Legacy of Foxshade', 'Legacy of Gatecrasher',
    'Legacy of Greentusk', 'Legacy of Greymake', 'Legacy of Hoghunt', 'Legacy of Horns of Brynden', "Legacy of Hrimnor's Hymn",
    'Legacy of Ironbound', 'Legacy of Keeper of the Arc', 'Legacy of Kingsguard', 'Legacy of Legionstride', 'Legacy of Lifesprig',
    'Legacy of Mjölner', 'Legacy of Northpaw', 'Legacy of Oaksworn', "Legacy of Obern's Bastion", 'Legacy of Olrovasara',
    'Legacy of Quill Rain', 'Legacy of Redbeak', 'Legacy of Rondel de Ezo', "Legacy of Runeseeker's Call", "Legacy of Serle's Grit",
    "Legacy of Seske's Spoon", 'Legacy of Shiversting', 'Legacy of Spiteful Floret', "Legacy of Starkonja's Head", 'Legacy of Svalinn',
    'Legacy of The Blood Thorn', 'Legacy of The Fallen Formation', 'Legacy of The Knight-errant', 'Legacy of The Sentry',
    'Legacy of The Smiling Knight', 'Legacy of The Unleashed', 'Legacy of The Vile Knight', 'Legacy of Trampletoe',
    'Legacy of Trenchtimbre', 'Legacy of Twisted Empyrean', "Legacy of Tyranny's Grip", 'Legacy of Wanderlust',
    'Legacy of Wings of Caelyn', "Legacy of Winter's Bite", 'Legacy of Wulfsbane', "Opiloti's Soul Core of Assault", 'Owl Idol',
    'Panther Idol', 'Passion of Aldur', 'Primate Idol', 'Rune of Accumulation', 'Rune of Consistency', 'Rune of Culmination',
    'Rune of Foundations', 'Rune of Liberation', 'Rune of Renown', 'Rune of the Blossom', 'Rune of the Hunt', 'Rune of the Prism',
    'Rune of Vitality', "Saqawal's Rune of Memory", "Saqawal's Rune of the Sky", "Serle's Triumph", 'Soul Core of Atmohua',
    'Soul Core of Citaqualotl', 'Soul Core of Jiquani', 'Soul Core of Opiloti', 'Soul Core of Puhuarte', 'Soul Core of Tacati',
    'Soul Core of Ticaba', 'Soul Core of Xopec', 'Soul Core of Zalatl', 'Soul Core of Zantipi', "Thane Girt's Rune of Wildness",
    "Thane Leld's Rune of Spring", "The Greatwolf's Rune of Claws", "Topotante's Soul Core of Dampening", "Tzamoto's Soul Core of Ferocity",
    "Uhtred's Sidereus", "Ulaman's Gaze", "Vorana's Carnage", 'Warding Rune of Armature', 'Warding Rune of Equinox',
    'Warding Rune of Heart', 'Warding Rune of Hollowing', 'Warding Rune of Nourishment', 'Warding Rune of Protection',
    'Warding Rune of Stability', "Xipocado's Soul Core of Dominion", "Xopec's Soul Core of Power"
  ],
  augC: [
    'Ancient Rune of Animosity', 'Ancient Rune of Dueling', 'Ancient Rune of Prowess', 'Ancient Rune of the Titan', 'Breath of Aldur',
    'Cat Idol', "Cholotl's Soul Core of War", "Citaqualotl's Soul Core of Foulness", "Estazunti's Soul Core of Convalescence",
    'Greater Rune of Nobility', 'Greater Tempered Rune', "Hayoxi's Soul Core of Heatproofing", 'Idol of the Sycophant', 'Ox Idol',
    'Rune of Reach', "Saqawal's Rune of Erosion", 'Snake Idol', 'Soul Core of Topotante', 'Soul Core of Tzamoto', 'Stag Idol',
    'Stoat Idol', "Tacati's Soul Core of Affliction", 'Tempered Rune', "Thane Myrk's Rune of Summer",
    "Uromoti's Soul Core of Attenuation", 'Warding Rune of Annihilation', 'Warding Rune of Bodyguards', 'Warding Rune of Disintegration',
    'Warding Rune of Glancing', 'Warding Rune of Salvaging', 'Wolf Idol', "Zalatl's Soul Core of Insulation"
  ],
  augD: [
    'Ancient Rune of Control', 'Greater Adept Rune', 'Greater Charging Rune', 'Greater Desert Rune', 'Greater Glacial Rune',
    'Greater Iron Rune', 'Greater Resolve Rune', 'Greater Robust Rune', 'Greater Storm Rune', 'Lesser Tempered Rune',
    'Rune of Confrontation', 'Rune of Vital Flame', 'Warding Rune of Courage', 'Warding Rune of Desperation',
    'Warding Rune of Obsession', 'Warding Rune of Symbiosis'
  ],
  augE: [
    'Adept Rune', 'Body Rune', 'Charging Rune', 'Desert Rune', 'Glacial Rune', 'Greater Body Rune', 'Greater Inspiration Rune',
    'Greater Mind Rune', 'Greater Rebirth Rune', 'Greater Stone Rune', 'Greater Vision Rune', 'Inspiration Rune', 'Iron Rune',
    'Lesser Adept Rune', 'Lesser Body Rune', 'Lesser Charging Rune', 'Lesser Desert Rune', 'Lesser Glacial Rune',
    'Lesser Inspiration Rune', 'Lesser Iron Rune', 'Lesser Mind Rune', 'Lesser Rebirth Rune', 'Lesser Resolve Rune',
    'Lesser Robust Rune', 'Lesser Stone Rune', 'Lesser Storm Rune', 'Lesser Vision Rune', 'Lesser Ward Rune', 'Mind Rune',
    'Rebirth Rune', 'Resolve Rune', 'Robust Rune', 'Stone Rune', 'Storm Rune', 'Vision Rune', 'Ward Rune'
  ],
  linS: [
    "Atziri's Communion", "Breachlord's Amalgam", "Breachlord's Rift", "Dialla's Desire", "Esh's Radiance", "Garukhan's Resolve",
    'Her Declaration', "Khatal's Rejuvenation", "Olroth's Conviction", "Rakiata's Flow", "Rigwald's Ferocity", "Seraph's Heart",
    "Tul's Stillness", "Uhtred's Augury", "Uhtred's Exodus", "Uhtred's Omen", "Uul-Netol's Embrace", "Vorana's Siege", "Xoph's Pyre"
  ],
  linA: [
    "Ailith's Chimes", "Amanamu's Tithe", "Atalui's Bloodletting", "Atziri's Call", "Darktongue's Reproach", "Dreamer's Knell",
    "Esh's Prowess", "Greatwolf's Bane", "Hyrri's Draw", "Innocence's Ambition", "Lundara's Gale", "Meginord's Pride",
    "Ngamahu's Fire", "Sevira's Devotion", "Sevira's Malice", "Silas' Hunger", "Sin's Lament", "Solerai's Spite", "Viridi's Lead"
  ],
  linB: [
    "Ahn's Citadel", "Arbiter's Ignition", "Arbiter's Reach", "Atziri's Allure", "Atziri's Impatience", "Bhatair's Vengeance",
    "Brutus' Brain", "Catha's Brilliance", "Doedre's Undoing", "Dominus' Grasp", "Einhar's Beastrite", "Eonyr's Thunder",
    "Hayoxi's Fulmination", "Ixchel's Torment", "Kaom's Madness", "Kulemak's Dominion", "Kurgal's Leash", "Medved's Felling",
    "Mórrigan's Insight", "Oisín's Oath", "Olroth's Hubris", "Paquate's Pact", 'Prototype Seventeen', "Romira's Requital",
    "Sione's Temper", "Styrn's Ferocity", "Styrn's Mountain", "Tangmazu's Thurible", "Tecrod's Revenge", "Trickster's Shard",
    "Tul's Avalanche", "Uhtred's Constellation", "Uhtred's Rite", "Uruk's Smelting", "Xibaqua's Rending", "Zarokh's Refrain",
    "Zarokh's Revolt", "Zerphi's Infamy"
  ],
  linC: [
    "Arakaali's Lust", "Arjun's Medal", "Cirel's Cultivation", "Daresso's Passion", "Guatelitzi's Ablation", "Helbrym's Hide",
    "Kalisa's Crescendo", "Morgana's Tempest", "Ratha's Assault", "Tacati's Ire", "Tasalio's Rhythm", "Tawhoa's Tending",
    "Varashta's Blessing", "Vilenta's Propulsion", "Vruun's Aftermath", "Vruun's Inevitability"
  ],
  fragS: ['Breachlord Sac', 'Cowardly Fate', 'Deadly Fate', 'Head of the King', "Kulemak's Invitation", 'Simulacrum', 'Victorious Fate'],
  fragA: ['An Audience with the King', 'Breachstone', 'Idol of Estazunti', "Raven's Reflection", 'The Triskelion Reforged'],
  fragB: ['Sacred Bloom'],
  tabletA: ['Abyss Tablet', 'Breach Tablet', 'Ritual Tablet', 'Temple Tablet'],
  tabletB: ['Expedition Tablet', 'Irradiated Tablet', 'Overseer Tablet'],
  tabletD: ['Delirium Tablet'],
  uniqS: [
    'Aberrant Sledge', 'Abyss Tablet', 'Chain Tiara', 'Crucible Tower Shield', 'Emerald', 'Garment', 'Golden Charm',
    'Grand Manchettes', 'Grand Spear', 'Incense Relic', 'Ornate Gauntlets', 'Plumed Cap', 'Ring', 'Ritual Tablet', 'Ruby',
    'Runic Fork', 'Sacred Focus', 'Sapphire', 'Shrine Sceptre', 'Silver Charm', 'Spiral Wraps', 'Stoic Sceptre',
    'Time-Lost Diamond', 'Timeless Jewel', 'Unset Ring', 'Vase Relic'
  ],
  uniqA: [
    'Altar Robe', 'Ancient Leggings', 'Anemic Flask', 'Array Buckler', 'Ashbark Talisman', 'Brimmed Helm', 'Champion Cuirass',
    'Conqueror Plate', 'Decorated Helm', 'Deified Crest Shield', 'Diamond', 'Expedition Tablet', 'Featherweight Boots',
    'Fine Bracers', 'Gargantuan Mana Flask', 'Giant Maul', 'Glacial Fortress', 'Grand Regalia', 'Greatbow', 'Heartwood Shortbow',
    'Ironclad Vestments', 'Monument Greaves', 'Morning Star', 'Ornate Ringmail', 'Primal Markings', 'Primed Quiver',
    'Reflecting Staff', 'Runemastered Runic Fork', 'Siphoning Wand', 'Stone Charm', 'Temple Tablet', 'Thawing Charm',
    'Twilight Longsword', 'Twisted Wand', 'Two-Stone Ring', 'Veridical Chain'
  ],
  uniqB: [
    'Amethyst Ring', 'Arcane Raiment', 'Arced Blade', 'Ascetic Garb', 'Barrier Quarterstaff', 'Bloodletting Dagger',
    'Bloodstone Amulet', 'Chieftain Cuirass', 'Chronal Sceptre', 'Clasped Sceptre', 'Commander Sword', 'Conscripted Instrument',
    'Covetous Blade', 'Cursed Blade', 'Destroyer Mitts', 'Druidic Staff', 'Gladiator Armour', 'Gold Ring', 'Golden Visage',
    'Goliath Greathelm', 'Heavy Belt', 'Irradiated Tablet', 'Lavish Crown', 'Lazuli Ring', 'Loaded Belt', 'Maji Platemail',
    'Pearl Ring', 'Piercing Crossbow', 'Reckoner Jacket', 'Roaring Staff', 'Rotwood Oar', 'Sanctuary Sword', 'Sapphire Ring',
    'Scarlet Pendant', 'Scimitar', 'Seaglass Spear', 'Shaded Mask', 'Sickle Sword', 'Stellar Amulet', 'Tethering Bands',
    'Torment Club', 'Tribal Mask', 'Utility Belt', 'Vampiric Longsword', 'Volant Quiver', 'Winged Dagger'
  ],
  uniqC: [
    'Abyssal Signet', 'Adorned Coat', 'Aeonic Quarterstaff', 'Amethyst Charm', 'Amphora Relic', 'Ancestral Mail', 'Anchorite Garb',
    'Antidote Charm', 'Antler Focus', 'Azure Amulet', 'Barbed Spear', 'Bastard Sword', 'Blacksteel Tower Shield', 'Bold Sabatons',
    'Bolstered Mitts', 'Breach Tablet', 'Buckled Wraps', 'Burnished Gauntlets', 'Cinched Boots', 'Closed Helm', 'Coffer Relic',
    'Corsair Cap', 'Corvus Mantle', 'Covert Hood', 'Crimson Amulet', 'Crone Knife', 'Crude Bow', 'Death Mask', 'Delirium Tablet',
    'Desolate Crossbow', 'Double Belt', 'Dousing Charm', 'Elementalist Robe', 'Embroidered Gloves', 'Engraved Bracers',
    'Enlightened Robe', 'Explorer Armour', 'Face Mask', 'Fanatic Bow', 'Felt Cap', 'Fine Belt', 'Forked Spear', 'Frayed Shoes',
    'Frigid Wand', 'Furtive Wraps', 'Galvanic Wand', 'Gargantuan Life Flask', 'Gilded Vestments', 'Glass Shank', 'Gold Circlet',
    'Grand Cuisses', 'Grand Visage', 'Grounding Charm', 'Heavy Bow', 'Heavy Crown', 'Helix Spear', 'Heraldric Tower Shield',
    'Heroic Armour', 'Intricate Crest Shield', 'Iron Crown', 'Iron Greaves', 'Jade Amulet', 'Jewelled Gloves', 'Laminate Buckler',
    'Lapis Amulet', 'Lattice Sandals', 'Leaden Greathammer', 'Linen Belt', 'Long Belt', 'Lunar Amulet', 'Magus Tiara', 'Mail Belt',
    'Marching Mace', 'Martyr Crown', 'Moulded Mitts', 'Omen Crest Shield', 'Ornate Belt', 'Overseer Tablet', 'Pauascale Gloves',
    'Pelage Targe', 'Penetrating Quiver', 'Perching Staff', 'Permafrost Staff', 'Plate Belt', 'Plated Mace', 'Plated Vestments',
    'Prismatic Ring', 'Pronged Spear', 'Ravenous Staff', 'Reefsteel Greaves', 'Revered Vestments', 'Rope Cuffs', 'Ruby Charm',
    'Sacral Quiver', 'Sacrificial Mantle', 'Sacrificial Regalia', 'Sapphire Charm', 'Seal Relic', 'Searing Wand', 'Secured Leggings',
    'Shaman Mantle', 'Shortbow', 'Shortsword', 'Silk Robe', 'Smuggler Coat', 'Solar Amulet', 'Solid Mask', 'Spiked Club',
    'Spined Bracers', 'Spiritbone Crown', 'Staunching Charm', 'Stocky Mitts', 'Stone Greaves', 'Stone Tower Shield',
    'Tapestry Relic', 'Tempered Mitts', 'Topaz Charm', 'Torn Gloves', 'Totemic Greatclub', 'Transcendent Mana Flask',
    'Trarthan Cannon', 'Tribal Bow', 'Trimmed Greaves', 'Ultimate Life Flask', 'Ultimate Mana Flask', 'Utility Wraps',
    'Vaal Cuirass', 'Velvet Cap', 'Venerable Defender', 'Viper Cap', 'Visceral Quiver', 'Voodoo Focus', 'Warding Quarterstaff',
    'Wide Belt', 'Winged Spear', 'Wrapped Greathelm'
  ],
  uniqE: [
    'Acrid Wand', 'Aged Cuffs', 'Amber Amulet', 'Ancient Mail', 'Ancient Visor', 'Artillery Bow', 'Ashen Staff', 'Assassin Garb',
    'Attuned Wand', 'Barricade Tower Shield', 'Beaded Circlet', 'Blazon Crest Shield', 'Blunt Quiver', 'Bone Raiment', 'Bone Wand',
    'Braced Sabatons', 'Braced Tower Shield', 'Broadhead Quiver', 'Bronze Greaves', 'Chain Mail', 'Changeling Talisman',
    'Chiming Staff', 'Cleric Vestments', 'Cloaked Mail', 'Composite Bow', 'Covered Sabatons', 'Cowled Helm', 'Crescent Quarterstaff',
    'Crescent Targe', 'Crumbling Maul', 'Crystal Focus', 'Cultist Crown', 'Cultist Greathammer', 'Doubled Gauntlets', 'Dualstring Bow',
    'Dyad Crossbow', 'Effigial Tower Shield', 'Elite Greathelm', 'Emblem Crest Shield', 'Embossed Boots', 'Emerald Ring',
    'Engraved Focus', 'Execratus Hammer', 'Exquisite Vest', 'Familial Talisman', 'Feathered Robe', 'Feathered Sandals',
    'Feathered Tiara', 'Felled Greatclub', 'Fierce Greathelm', 'Fire Quiver', 'Firm Bracers', 'Flanged Mace', 'Forge Maul',
    'Full Plate', 'Fur Plate', 'Gauze Wraps', 'Gelid Staff', 'Gold Amulet', 'Goldcast Cuffs', 'Gothic Quarterstaff', 'Guarded Helm',
    'Hardwood Spear', 'Hardwood Targe', 'Havoc Raiment', 'Hermit Garb', 'Hewn Mask', "Hexer's Robe", 'Hooded Mask', 'Horned Crown',
    'Hunter Hood', 'Hunting Shoes', 'Hunting Spear', 'Intricate Gloves', 'Iron Buckler', 'Iron Cuirass', 'Iron Ring', 'Ironhead Spear',
    'Jade Tiara', 'Jingling Crest Shield', 'Kalguuran Cuffs', 'Kalguuran Forgehammer', 'Keth Raiment', 'Knight Armour', 'Lace Hood',
    'Laced Boots', 'Lamellar Mail', 'Layered Gauntlets', 'Leather Buckler', 'Leather Vest', 'Leatherbound Hood', 'Linen Wraps',
    'Lizardscale Boots', 'Long Quarterstaff', 'Lumbering Talisman', 'Mail Sabatons', 'Mail Vestments', 'Makeshift Crossbow',
    'Marabout Garb', 'Maraketh Cuirass', 'Nettle Talisman', 'Oak Greathammer', 'Omen Sceptre', 'Ornate Buckler', 'Painted Tower Shield',
    'Pathfinder Coat', 'Pilgrim Vestments', 'Plate Gauntlets', 'Plated Buckler', 'Pointed Maul', 'Pyrophyte Staff', 'Quilted Vest',
    'Raider Plate', 'Rampart Tower Shield', 'Rattling Sceptre', 'Rawhide Belt', 'Recurve Bow', 'Rhoahide Coat', 'Ridged Buckler',
    'Ringmail Gauntlets', 'Riveted Mitts', 'Rogue Armour', 'Rough Greaves', 'Ruby Ring', 'Rusted Cuirass', 'Rusted Greathelm',
    'Scale Mail', "Scalper's Jacket", "Scholar's Raiment", "Scout's Vest", 'Sectioned Bracers', 'Serpentscale Coat', 'Shabby Hood',
    'Shielded Helm', 'Shrouded Vest', 'Sigil Crest Shield', 'Silk Slippers', 'Slim Mace', 'Smithing Hammer', 'Soldier Greathelm',
    'Sombre Gloves', 'Spiked Buckler', 'Spired Greathelm', 'Splintered Tower Shield', 'Stacked Sabatons', 'Steel Plate',
    'Steelpoint Quarterstaff', 'Stitched Gloves', 'Straw Sandals', 'Strider Vest', 'Studded Boots', 'Studded Greatclub',
    'Studded Vest', 'Suede Bracers', 'Tattered Robe', 'Temple Maul', 'Tenebrous Crown', 'Tense Crossbow', 'Threaded Shoes',
    'Tideseer Mantle', 'Titan Mitts', 'Tonal Focus', 'Topaz Ring', 'Toxic Quiver', 'Twig Circlet', 'Twig Focus', 'Vaal Tower Shield',
    'Vagabond Armour', 'Veiled Mask', 'Velour Shoes', 'Vermeil Circlet', 'Vicious Talisman', 'Visored Helm', 'Volatile Wand',
    'Voltaic Staff', 'Votive Raiment', 'War Spear', 'Warden Bow', 'Warpick', 'Warrior Greathelm', 'Waxed Jacket', 'Wayfarer Jacket',
    'Wicker Tiara', 'Withered Wand', 'Wooden Buckler', 'Wooden Club', 'Woven Focus', 'Wrapped Quarterstaff', 'Wrapped Sandals',
    'Zealot Bow'
  ],
  ecoA: [
    'Ancestral Tiara', 'Blacksteel Crest Shield', 'Crescent Dagger', 'Dousing Charm', 'Gold Amulet', 'Gold Ring', 'Mechanised Trap',
    'Molten Shortsword', 'Primordial Blade', 'Prismatic Ring', 'Sekhema Sandals', 'Sinister Quarterstaff', 'Sirenscale Gloves',
    'Solar Amulet', 'Staunching Charm', 'Stone Charm', 'Tawhoan Tower Shield', 'Unset Ring', 'Vile Robe', 'Visceral Quiver'
  ],
  ecoB: [
    'Abyssal Flail', 'Akoyan Spear', 'Antidote Charm', 'Balanced Longsword', 'Crescent Targe', 'Daggerfoot Shoes', 'Dread Hatchet',
    'Dueling Wand', 'Flowing Raiment', 'Flying Spear', 'Gemini Crossbow', 'Golden Charm', 'Imperial Sword', 'Lapis Amulet',
    'Masterwork Trap', 'Obliterator Bow', 'Paralysing Staff', 'Plate Belt', 'Polished Bracers', 'Ritual Dagger', 'Sacred Focus',
    'Sleek Jacket', 'Soaring Spear', 'Stellar Amulet', 'Thawing Charm', 'Topaz Ring', 'Vile Greataxe', 'Voltaic Trap', 'Warmonger Bow'
  ],
  exotic: [
    'Aberrant Sledge', 'Absent Amulet', 'Abyssal Signet', 'Ancient Gauntlets', 'Ancient Leggings', 'Ancient Mail', 'Ancient Visor',
    'Biostatic Ring', 'Corona Amulet', 'Diamond', 'Distorted Amulet', 'Dusk Amulet', 'Dusk Ring', 'Forking Belt', 'Glacial Fortress',
    'Gloam Amulet', 'Gloam Ring', 'Grasping Mail', 'Grasping Ring', 'Heartwood Shortbow', 'Invoking Belt', 'Kinetic Ring',
    'Lament Amulet', 'Mnemonic Ring', 'Oneiric Ring', 'Ornate Ringmail', 'Pearlescent Amulet', 'Penumbra Amulet', 'Penumbra Ring',
    'Perching Staff', 'Portent Amulet', 'Primal Markings', 'Refined Breach Ring', 'Reflecting Staff', 'Runic Fork', 'Sacrificial Regalia',
    'Sinew Belt', 'Stalking Belt', 'Tenebrous Amulet', 'Tenebrous Crown', 'Tenebrous Ring', 'Time-Lost Diamond', 'Twisted Amulet',
    'Twisted Wand', 'Two-Stone Ring', 'Venerable Defender', 'Veridical Chain', 'Vitalic Ring', 'Warding Quarterstaff'
  ],
  jewelT1: ['Amethyst Ring', 'Breach Ring', 'Prismatic Ring', 'Solar Amulet'],
  jewelT2: [
    'Amber Amulet', 'Azure Amulet', 'Bloodstone Amulet', 'Gold Amulet', 'Gold Ring', 'Jade Amulet', 'Lapis Amulet', 'Lunar Amulet',
    'Pearl Ring', 'Plate Belt', 'Ruby Ring', 'Sapphire Ring', 'Stellar Amulet', 'Topaz Ring', 'Unset Ring', 'Utility Belt'
  ]
}

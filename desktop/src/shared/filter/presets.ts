/**
 * 过滤器预设物品清单（PoE2 1.0「瓦尔克拉斯的征服者」按实盘价值分档）。
 * 基准：NeverSink 1.0.1a + poe.ninja 实时物价 + 真实 1.0 BaseItemTypes 校验（含 Sanguar 热修新名与 1.0 全部高价值通货/暗金底材）。
 * 可在过滤器页点击「按实时物价重排」按 poe.ninja 当前赛季市价动态刷新全部可交易分档组。
 * author: wangjie
 */

export const P = {
  curS: [
    'Albino Rhoa Feather', 'Ancient Collarbone', 'Ancient Jawbone', 'Ancient Rib', "Architect's Orb", 'Divine Orb',
    'Fracturing Orb', "Hinekora's Lock", 'Mirror of Kalandra', 'Orb of Annulment', 'Orb of Extraction', 'Perfect Chaos Orb',
    'Perfect Exalted Orb', "Perfect Jeweller's Orb", 'Preserved Vertebrae', 'Vaal Catalysing Infuser'
  ],
  curA: [
    'Altered Collarbone', 'Core Destabiliser', 'Crystallised Corruption', 'Perfect Orb of Augmentation', 'Preserved Collarbone',
    "Vaal Blacksmith's Infuser", 'Vaal Cultivation Orb'
  ],
  curB: [
    'Ancient Infuser', 'Chaos Orb', 'Cryptic Key', "Gemcutter's Prism", 'Gnawed Collarbone', 'Greater Chaos Orb',
    "Kamasa's Orb of Sacrifice", "Kopec's Orb of Sacrifice", 'Liquid Verisium', "Olroth's Crest of the Sun", 'Orb of Chance',
    'Perfect Orb of Transmutation', 'Perfect Regal Orb', 'Preserved Cranium', "Vaal Armourer's Infuser", 'Vaal Orb'
  ],
  curC: [
    'Chance Shard', 'Exalted Orb', 'Exceptional Verisium',
    'Gnawed Jawbone', 'Gnawed Rib', 'Greater Exalted Orb', "Greater Jeweller's Orb", 'Greater Regal Orb',
    'Preserved Jawbone', 'Preserved Rib', "Uhtred's Crest of the Chalice", "Yaomac's Orb of Sacrifice", "Yugul's Orb of Sacrifice"
  ],
  curQuality: [
    "Arcanist's Etcher", "Armourer's Scrap", "Artificer's Orb", "Blacksmith's Whetstone", "Glassblower's Bauble"
  ],
  curD: [
    'Greater Orb of Augmentation', 'Greater Orb of Transmutation', "Medved's Crest of the Circle",
    'Orb of Alchemy', 'Regal Orb', "Vaal Arcanist's Infuser", 'Vaal Siphoner', "Vorana's Crest of the Scythe"
  ],
  alloyS: [
    'Celestial Alloy', 'Sovereign Alloy', "The Runebinder's Alloy", "The Runefather's Alloy", 'Transcendent Alloy'
  ],
  alloyA: [
    'Adaptive Alloy', 'Cyclonic Alloy', 'Expansive Alloy', 'Mystic Alloy', 'Prismatic Alloy', 'Protective Alloy', 'Runic Alloy',
    'Swift Alloy'
  ],
  fluxA: [
    'Perfect Flux', 'Void Flux'
  ],
  fluxB: [
    'Blazing Flux', 'Chilling Flux', 'Crackling Flux'
  ],
  fluxC: [
    'Thaumaturgic Flux (Level 16)', 'Thaumaturgic Flux (Level 17)', 'Thaumaturgic Flux (Level 18)',
    'Thaumaturgic Flux (Level 19)', 'Thaumaturgic Flux (Level 20)'
  ],
  fluxD: [
    'Thaumaturgic Flux (Level 1)', 'Thaumaturgic Flux (Level 10)', 'Thaumaturgic Flux (Level 11)',
    'Thaumaturgic Flux (Level 12)', 'Thaumaturgic Flux (Level 13)', 'Thaumaturgic Flux (Level 14)',
    'Thaumaturgic Flux (Level 15)', 'Thaumaturgic Flux (Level 2)', 'Thaumaturgic Flux (Level 3)', 'Thaumaturgic Flux (Level 4)',
    'Thaumaturgic Flux (Level 5)', 'Thaumaturgic Flux (Level 6)', 'Thaumaturgic Flux (Level 7)', 'Thaumaturgic Flux (Level 8)',
    'Thaumaturgic Flux (Level 9)'
  ],
  conqMatS: [
    'Auric Gold', 'Bloodstone of Sevira', 'Eternal Gold', 'Mark of Silas', 'Sovereign Iron', 'Undying Hide'
  ],
  conqMatA: [
    'Bloodvial of Eldra', 'Bloodvial of Komaki', 'Bloodvial of Sevira', 'Incurable Hide', 'Raw Bloodstone', 'Sanguine Iron'
  ],
  conqMatB: [
    'Bloodvial of Rithva', 'Sanguar Oil'
  ],
  conqMatC: [
    'Crimson Iron', 'Sanguar Resin', 'Sanguar Thread', 'Scarlet Hide', 'Vermilion Gold'
  ],
  starlitB: [
    'Starlit Ore'
  ],
  starlitC: [
    'Revered Starlit Ore', 'Venerable Starlit Ore', 'Veridical Starlit Ore', 'Warding Starlit Ore'
  ],
  wombS: [
    'Revelatory Wombgift'
  ],
  wombA: [
    'Banded Wombgift', 'Lavish Wombgift', 'Ornate Wombgift', 'Signet Wombgift'
  ],
  emoS: [
    'Concentrated Liquid Isolation', 'Concentrated Liquid Suffering', 'Potent Liquid Ferocity'
  ],
  emoA: [
    'Ancient Concentrated Liquid Isolation', 'Concentrated Liquid Fear', 'Liquid Despair'
  ],
  emoB: [
    'Ancient Concentrated Liquid Fear', 'Ancient Concentrated Liquid Suffering', 'Ancient Potent Liquid Contempt',
    'Ancient Potent Liquid Ferocity', 'Liquid Disgust', 'Potent Liquid Contempt', 'Potent Liquid Melancholy'
  ],
  emoC: [
    'Ancient Diluted Liquid Greed', 'Ancient Diluted Liquid Guilt', 'Ancient Liquid Despair', 'Ancient Liquid Disgust',
    'Ancient Liquid Envy', 'Ancient Liquid Paranoia', 'Ancient Potent Liquid Melancholy', 'Diluted Liquid Greed',
    'Diluted Liquid Guilt', 'Liquid Envy', 'Liquid Paranoia'
  ],
  emoD: [
    'Ancient Diluted Liquid Ire', 'Diluted Liquid Ire'
  ],
  emoE: [

  ],
  catS: [

  ],
  catA: [
    'Reaver Catalyst'
  ],
  catB: [
    "Esh's Catalyst", 'Refined Carapace Catalyst', "Refined Chayula's Catalyst", "Refined Esh's Catalyst",
    'Refined Necrotic Catalyst', 'Refined Reaver Catalyst', 'Refined Sibilant Catalyst', 'Refined Skittering Catalyst',
    "Refined Tul's Catalyst", "Refined Xoph's Catalyst", 'Sibilant Catalyst', "Tul's Catalyst", "Xoph's Catalyst"
  ],
  catC: [
    'Adaptive Catalyst', 'Carapace Catalyst', "Chayula's Catalyst", 'Flesh Catalyst', 'Necrotic Catalyst', 'Neural Catalyst',
    'Refined Adaptive Catalyst', 'Refined Flesh Catalyst', 'Refined Neural Catalyst', "Refined Uul-Netol's Catalyst",
    'Skittering Catalyst', "Uul-Netol's Catalyst"
  ],
  essS: [
    'Essence of Delirium'
  ],
  essA: [
    'Essence of Horror', 'Essence of Hysteria'
  ],
  essB: [
    'Essence of Abrasion', 'Essence of Insanity', 'Essence of Opulence', 'Essence of the Breach', 'Greater Essence of Opulence',
    'Perfect Essence of Battle'
  ],
  essC: [
    'Essence of Alacrity', 'Essence of Command', 'Essence of Electricity', 'Essence of Enhancement', 'Essence of Flames',
    'Essence of Grounding', 'Essence of Haste', 'Essence of Ice', 'Essence of Insulation', 'Essence of Ruin',
    'Essence of Seeking', 'Essence of Sorcery', 'Essence of Thawing', 'Essence of the Abyss', 'Essence of the Body',
    'Essence of the Infinite', 'Greater Essence of Abrasion', 'Greater Essence of Command', 'Greater Essence of Grounding',
    'Greater Essence of Haste', 'Greater Essence of Insulation', 'Greater Essence of Ruin', 'Greater Essence of Seeking',
    'Greater Essence of Thawing', 'Greater Essence of the Infinite', 'Lesser Essence of Abrasion', 'Lesser Essence of Alacrity',
    'Lesser Essence of Command', 'Lesser Essence of Electricity', 'Lesser Essence of Flames', 'Lesser Essence of Haste',
    'Lesser Essence of Ice', 'Lesser Essence of Opulence', 'Lesser Essence of Ruin', 'Lesser Essence of Seeking',
    'Lesser Essence of Sorcery', 'Lesser Essence of Thawing', 'Lesser Essence of the Body', 'Lesser Essence of the Infinite',
    'Perfect Essence of Abrasion', 'Perfect Essence of Command', 'Perfect Essence of Electricity',
    'Perfect Essence of Enhancement', 'Perfect Essence of Flames', 'Perfect Essence of Grounding', 'Perfect Essence of Haste',
    'Perfect Essence of Ice', 'Perfect Essence of Opulence', 'Perfect Essence of Ruin', 'Perfect Essence of Seeking',
    'Perfect Essence of Sorcery', 'Perfect Essence of Thawing', 'Perfect Essence of the Infinite', 'Perfect Essence of the Mind'
  ],
  essD: [
    'Essence of Battle', 'Essence of the Mind', 'Greater Essence of Alacrity', 'Greater Essence of Battle',
    'Greater Essence of Electricity', 'Greater Essence of Enhancement', 'Greater Essence of Flames', 'Greater Essence of Ice',
    'Greater Essence of Sorcery', 'Greater Essence of the Body', 'Greater Essence of the Mind', 'Lesser Essence of Battle',
    'Lesser Essence of Enhancement', 'Lesser Essence of Grounding', 'Lesser Essence of Insulation', 'Lesser Essence of the Mind',
    'Perfect Essence of Alacrity', 'Perfect Essence of Insulation', 'Perfect Essence of the Body'
  ],
  essE: [

  ],
  omenS: [
    'Omen of Abyssal Echoes', 'Omen of Chance', 'Omen of Chaotic Effectiveness', 'Omen of Chaotic Monsters',
    'Omen of Chaotic Quantity', 'Omen of Chaotic Rarity', 'Omen of Dextral Annulment', 'Omen of Dextral Erasure',
    'Omen of Greater Annulment', 'Omen of Homogenising Coronation', 'Omen of Homogenising Exaltation', 'Omen of Light',
    'Omen of Recombination', 'Omen of Sinistral Annulment', 'Omen of Sinistral Erasure', 'Omen of Whittling'
  ],
  omenA: [
    "Aldur's Saga", "Medved's Saga", "Olroth's Saga", 'Omen of Corruption', 'Omen of Dextral Crystallisation',
    'Omen of Reinforcements', 'Omen of Sanctification', 'Omen of Secret Compartments', 'Omen of Sinistral Necromancy',
    'Omen of the Hunt', "Uhtred's Saga"
  ],
  omenB: [
    'Omen of Amelioration', 'Omen of Catalysing Exaltation', 'Omen of Dextral Coronation', 'Omen of Dextral Necromancy',
    'Omen of Putrefaction', 'Omen of Sinistral Coronation', 'Omen of Sinistral Crystallisation', 'Omen of the Ancients',
    'Omen of the Blessed', "Vorana's Saga"
  ],
  omenC: [
    'Omen of Answered Prayers', 'Omen of Bartering', 'Omen of Dextral Alchemy', 'Omen of Dextral Exaltation',
    'Omen of Greater Exaltation', 'Omen of Resurgence', 'Omen of Sinistral Alchemy', 'Omen of Sinistral Exaltation',
    'Omen of the Blackblooded', 'Omen of the Liege'
  ],
  omenD: [
    'Omen of Gambling', 'Omen of Refreshment', 'Omen of the Sovereign'
  ],
  omenE: [

  ],
  augS: [
    "Aldur's Legacy", "Amanamu's Gaze", "Astrid's Creativity", 'Carved Cunning', 'Carved Majesty', 'Carved Tenacity',
    'Emergent Possibility', 'Emergent Protection', 'Emergent Vigour', 'Greater Rune of Alacrity', "Guatelitzi's Thesis",
    'Idol of Sirrius', "Jiquani's Soul Core of Malediction", "Jiquani's Soul Core of Quaking", "Jiquani's Soul Core of Radiance",
    "Jiquani's Soul Core of Severing", "Jiquani's Thesis", "Kurgal's Gaze", "Opiloti's Soul Core of Assault",
    'Perfect Adept Rune', 'Perfect Body Rune', 'Perfect Charging Rune', 'Perfect Desert Rune', 'Perfect Glacial Rune',
    'Perfect Iron Rune', 'Perfect Mind Rune', 'Perfect Rebirth Rune', 'Perfect Resolve Rune', 'Perfect Robust Rune',
    'Perfect Stone Rune', 'Perfect Storm Rune', 'Perfect Vision Rune', 'Perfect Ward Rune', "Quipolatl's Thesis",
    'Raven-Touched Shard', 'Soul Core of Azcapa', 'Soul Core of Vizoma', "Tecrod's Gaze", "Tzamoto's Soul Core of Ferocity",
    "Ulaman's Gaze"
  ],
  augA: [
    'Ancient Rune of Mechanism', "Atziri's Soul Core of Devotion", "Atziri's Soul Core of Vitality", "Cadigan's Epiphany",
    "Citaqualotl's Thesis", 'Fox Idol', 'Greater Rune of Leadership', 'Greater Rune of Nobility', 'Idol of Eeshta',
    'Idol of Eramir', 'Idol of Maxarius', 'Idol of Ralakesh', "Jiquani's Soul Core of Abundance", "Katla's Gloom", "Kolr's Hunt",
    'Masterwork Rune', 'Perfect Inspiration Rune', "Quipolatl's Soul Core of Flow", 'Rabbit Idol', "Serle's Triumph",
    'Soul Core of Jiquani', 'Soul Core of Quipolatl', 'Soul Core of Tacati'
  ],
  augB: [
    "Atziri's Soul Core of Alacrity", "Atziri's Soul Core of Inoculation", 'Carved Mischief', "Countess Seske's Rune of Archery",
    'Emergent Instinct', "Estazunti's Soul Core of Convalescence", "Farrul's Rune of the Chase", "Farrul's Rune of the Hunt",
    "Fenumus' Rune of Agony", 'Greater Rune of Tithing', "Guatelitzi's Soul Core of Endurance", 'Hawk Idol',
    "Hedgewitch Assandra's Rune of Wisdom", 'Idol of Alira', 'Idol of Egrin', 'Idol of Thruldana', 'Iron Rune',
    "Jiquani's Soul Core of Munitions", "Jiquani's Soul Core of Rippling", "Jiquani's Soul Core of Squalls", "Medved's Tending",
    'Ox Idol', 'Primate Idol', 'Rune of Foundations', 'Rune of Liberation', 'Rune of Reach', 'Rune of Renown',
    "Saqawal's Rune of the Sky", 'Soul Core of Atmohua', 'Soul Core of Cholotl', 'Soul Core of Citaqualotl',
    'Soul Core of Puhuarte', 'Soul Core of Ticaba', 'Soul Core of Xopec', 'Soul Core of Zalatl', 'Soul Core of Zantipi',
    "Uhtred's Sidereus", "Vorana's Carnage", "Xopec's Soul Core of Power"
  ],
  augC: [
    'Adept Rune', 'Ancient Rune of Blades', 'Ancient Rune of Decay', 'Ancient Rune of Discovery', 'Ancient Rune of Dueling',
    'Ancient Rune of Extraction', 'Ancient Rune of Retaliation', 'Ancient Rune of Shattering', 'Ancient Rune of Splinters',
    'Ancient Rune of Witchcraft', 'Ancient Rune of the Horde', 'Ancient Rune of the Titan', "Atmohua's Soul Core of Retreat",
    'Bear Idol', 'Betrayal of Aldur', 'Boar Idol', 'Body Rune', 'Breath of Aldur', "Cholotl's Soul Core of War",
    "Citaqualotl's Soul Core of Foulness", "Courtesan Mannan's Rune of Cruelty", "Craiceann's Rune of Recovery",
    "Craiceann's Rune of Warding", 'Desert Rune', "Farrul's Rune of Grace", "Fenumus' Rune of Draining",
    "Fenumus' Rune of Spinning", 'Glacial Rune', 'Greater Adept Rune', 'Greater Body Rune', 'Greater Charging Rune',
    'Greater Desert Rune', 'Greater Iron Rune', 'Greater Resolve Rune', 'Greater Robust Rune', 'Greater Storm Rune',
    'Greater Tempered Rune', 'Greater Ward Rune', "Hayoxi's Soul Core of Heatproofing", 'Idol of Greust', 'Idol of Grold',
    'Idol of Kraityn', 'Idol of Oak', 'Idol of Silk', 'Idol of Yeena', 'Idol of the Martyr', 'Idol of the Pharisee',
    'Idol of the Sycophant', 'Inspiration Rune', 'Ire of Aldur', "Jiquani's Soul Core of Automation",
    "Jiquani's Soul Core of Rallying", "Jiquani's Soul Core of Snares", "Jiquani's Soul Core of Targeting",
    "Jiquani's Soul Core of Thundering", "Lady Hestra's Rune of Winter", 'Lesser Adept Rune', 'Lesser Body Rune',
    'Lesser Desert Rune', 'Lesser Glacial Rune', 'Lesser Iron Rune', 'Lesser Resolve Rune', 'Lesser Robust Rune',
    'Lesser Storm Rune', 'Lesser Ward Rune', 'Mind Rune', 'Owl Idol', 'Panther Idol', 'Passion of Aldur', 'Rebirth Rune',
    'Resolve Rune', 'Robust Rune', 'Rune of Accumulation', 'Rune of Consistency', 'Rune of Culmination', 'Rune of Vitality',
    'Rune of the Blossom', 'Rune of the Hunt', 'Rune of the Prism', "Saqawal's Rune of Erosion", "Saqawal's Rune of Memory",
    'Snake Idol', 'Soul Core of Opiloti', 'Soul Core of Topotante', 'Soul Core of Tzamoto', 'Stoat Idol', 'Storm Rune',
    "Tacati's Soul Core of Affliction", 'Tempered Rune', "Thane Girt's Rune of Wildness", "Thane Grannell's Rune of Mastery",
    "Thane Leld's Rune of Spring", "Thane Myrk's Rune of Summer", "The Greatwolf's Rune of Claws",
    "The Greatwolf's Rune of Willpower", "Thrud's Might", "Topotante's Soul Core of Dampening",
    "Uromoti's Soul Core of Attenuation", 'Ward Rune', 'Warding Rune of Annihilation', 'Warding Rune of Armature',
    'Warding Rune of Bodyguards', 'Warding Rune of Disintegration', 'Warding Rune of Equinox', 'Warding Rune of Heart',
    'Warding Rune of Hollowing', 'Warding Rune of Nourishment', 'Warding Rune of Reinforcement', 'Warding Rune of Salvaging',
    'Wolf Idol', "Xipocado's Soul Core of Dominion", "Zalatl's Soul Core of Insulation"
  ],
  augD: [
    'Ancient Rune of Animosity', 'Ancient Rune of Control', 'Ancient Rune of Detonation', 'Ancient Rune of Prowess', 'Cat Idol',
    'Charging Rune', 'Greater Glacial Rune', 'Greater Inspiration Rune', 'Greater Mind Rune', 'Greater Rebirth Rune',
    'Greater Stone Rune', 'Lesser Inspiration Rune', 'Lesser Mind Rune', 'Lesser Rebirth Rune', 'Lesser Stone Rune',
    'Lesser Tempered Rune', 'Rune of Confrontation', 'Rune of Vital Flame', 'Stag Idol', 'Stone Rune', 'Warding Rune of Courage',
    'Warding Rune of Desperation', 'Warding Rune of Glancing', 'Warding Rune of Obsession', 'Warding Rune of Protection',
    'Warding Rune of Stability', 'Warding Rune of Symbiosis'
  ],
  augE: [
    'Greater Vision Rune', 'Lesser Charging Rune', 'Lesser Vision Rune', 'Vision Rune'
  ],
  linS: [
    "Atalui's Bloodletting", "Atziri's Communion", "Breachlord's Amalgam", "Breachlord's Rift", "Dialla's Desire",
    "Esh's Prowess", "Esh's Radiance", "Garukhan's Resolve", 'Her Declaration', "Hyrri's Draw", "Khatal's Rejuvenation",
    "Medved's Felling", "Mórrigan's Insight", "Rakiata's Flow", "Rigwald's Ferocity", "Seraph's Heart", "Sevira's Devotion",
    "Silas' Hunger", "Tul's Stillness", "Uhtred's Augury", "Uhtred's Exodus", "Uhtred's Omen", "Uul-Netol's Embrace",
    "Vorana's Siege", "Xoph's Pyre", "Zerphi's Infamy"
  ],
  linA: [
    "Amanamu's Tithe", "Arbiter's Ignition", "Atziri's Call", "Doedre's Undoing", "Dreamer's Knell", "Greatwolf's Bane",
    "Hayoxi's Fulmination", "Innocence's Ambition", "Ixchel's Torment", "Lundara's Gale", "Sin's Lament", "Xibaqua's Rending"
  ],
  linB: [
    "Ahn's Citadel", "Arbiter's Reach", "Atziri's Allure", "Brutus' Brain", "Catha's Brilliance", "Dominus' Grasp",
    "Kaom's Madness", "Meginord's Pride", 'Prototype Seventeen', "Sione's Temper", "Styrn's Ferocity", "Tangmazu's Thurible",
    "Tecrod's Revenge", "Trickster's Shard", "Uhtred's Constellation", "Uhtred's Rite", "Uruk's Smelting", "Zarokh's Refrain"
  ],
  linC: [
    "Ailith's Chimes", "Arakaali's Lust", "Arjun's Medal", "Atziri's Impatience", "Bhatair's Vengeance", "Cirel's Cultivation",
    "Daresso's Passion", "Darktongue's Reproach", "Einhar's Beastrite", "Eonyr's Thunder", "Guatelitzi's Ablation",
    "Helbrym's Hide", "Kalisa's Crescendo", "Kulemak's Dominion", "Kurgal's Leash", "Morgana's Tempest", "Ngamahu's Fire",
    "Oisín's Oath", "Olroth's Conviction", "Olroth's Hubris", "Paquate's Pact", "Ratha's Assault", "Romira's Requital",
    "Sevira's Malice", "Solerai's Spite", "Styrn's Mountain", "Tacati's Ire", "Tasalio's Rhythm", "Tawhoa's Tending",
    "Tul's Avalanche", "Varashta's Blessing", "Vilenta's Propulsion", "Viridi's Lead", "Vruun's Aftermath",
    "Vruun's Inevitability", "Zarokh's Revolt"
  ],
  vaultKeyS: [
    'Azmeri Reliquary Key', "Olroth's Reliquary Key", 'Ritualistic Reliquary Key', "Tangmazu's Reliquary Key",
    "The Arbiter's Reliquary Key", "The Trialmaster's Reliquary Key", "Xesht's Reliquary Key",
    "Zarokh's Reliquary Key: Against the Darkness", "Zarokh's Reliquary Key: Blessed Bonds",
    "Zarokh's Reliquary Key: Sandstorm Visage", "Zarokh's Reliquary Key: Sekhema's Resolve",
    "Zarokh's Reliquary Key: Temporalis"
  ],
  vaultKeyA: [
    'Twilight Reliquary Key'
  ],
  fragS: [
    'An Audience with the King', 'Ancient Crisis Fragment', 'Breachlord Sac', 'Cowardly Fate', 'Deadly Fate',
    'Faded Crisis Fragment', 'Head of the King', "Kulemak's Invitation", 'Origin Core', 'Origin Spark',
    'Primary Calamity Fragment', "Raven's Reflection", 'Secondary Calamity Fragment', "Sevira's First Signet",
    "Sevira's Second Signet", "Sevira's Third Signet", 'Simulacrum', 'Tertiary Calamity Fragment', 'Victorious Fate',
    'Weathered Crisis Fragment'
  ],
  fragA: [
    'Breachstone', 'Idol of Estazunti', 'Origin Cradle'
  ],
  fragB: [
    'Call of the Shadows', 'Sacred Bloom', 'Shattered Triskelion', 'The Triskelion Reforged'
  ],
  tabletA: [
    'Abyss Tablet', 'Breach Tablet', 'Ritual Tablet', 'Temple Tablet'
  ],
  tabletB: [
    'Expedition Tablet', 'Irradiated Tablet', 'Overseer Tablet'
  ],
  tabletD: [
    'Delirium Tablet'
  ],
  uniqS: [
    'Abyss Tablet', 'Anemic Flask', 'Chain Tiara', 'Commander Sword', 'Cursed Blade', 'Diamond', 'Emerald', 'Expedition Tablet',
    'Gargantuan Mana Flask', 'Golden Charm', 'Grand Manchettes', 'Grand Regalia', 'Heartwood Shortbow', 'Heavy Belt',
    'Incense Relic', 'Irradiated Tablet', 'Lamellar Mail', 'Leather Vest', 'Maji Platemail', 'Ornate Gauntlets',
    'Prismatic Ring', 'Ring', 'Ritual Tablet', 'Ruby', 'Runic Fork', 'Sapphire', 'Silk Robe', 'Silver Charm', 'Stellar Amulet',
    'Temple Tablet', 'Tethering Bands', 'Time-Lost Diamond', 'Timeless Jewel', 'Tribal Mask', 'Unset Ring', 'Utility Belt',
    'Vampiric Longsword', 'Vase Relic', 'Votive Raiment', 'Wide Belt', 'Winged Dagger'
  ],
  uniqA: [
    'Aberrant Sledge', 'Amber Amulet', 'Amethyst Ring', 'Blacksteel Tower Shield', 'Bloodstone Amulet', 'Brimmed Helm',
    'Covetous Blade', 'Crucible Tower Shield', 'Decorated Helm', 'Deified Crest Shield', 'Embroidered Gloves',
    'Engraved Bracers', 'Featherweight Boots', 'Garment', 'Giant Maul', 'Intricate Crest Shield', 'Ironclad Vestments',
    'Jade Amulet', 'Knight Armour', 'Lavish Crown', 'Mail Belt', 'Morning Star', 'Ornate Ringmail', 'Plate Belt', 'Plumed Cap',
    'Primed Quiver', 'Pyrophyte Staff', 'Searing Wand', 'Shrine Sceptre', 'Solar Amulet', 'Sombre Gloves', 'Stone Charm',
    'Transcendent Mana Flask', 'Two-Stone Ring'
  ],
  uniqB: [
    'Aeonic Quarterstaff', 'Amethyst Charm', 'Array Buckler', 'Ashbark Talisman', 'Composite Bow', 'Conqueror Plate', 'Felt Cap',
    'Fierce Greathelm', 'Fur Plate', 'Furtive Wraps', 'Glass Shank', 'Gold Ring', 'Golden Visage', 'Heavy Crown',
    'Lattice Sandals', 'Moulded Mitts', 'Ornate Belt', 'Reckoner Jacket', 'Riveted Mitts', 'Sanctuary Sword', 'Sapphire Ring',
    'Scimitar', 'Spiral Wraps', 'Stoic Sceptre', 'Thawing Charm', 'Torment Club', 'Trarthan Cannon', 'Tribal Bow',
    'Trimmed Greaves', 'Twilight Longsword', 'Ultimate Life Flask', 'Ultimate Mana Flask', 'Vermeil Circlet', 'Viper Cap'
  ],
  uniqC: [
    'Adorned Coat', 'Altar Robe', 'Amphora Relic', 'Ancient Leggings', 'Ancient Mail', 'Ancient Visor', 'Arcane Raiment',
    'Arced Blade', 'Ascetic Garb', 'Assassin Garb', 'Barbed Spear', 'Beaded Circlet', 'Bloodletting Dagger', 'Braced Sabatons',
    'Breach Tablet', 'Broadhead Quiver', 'Burnished Gauntlets', 'Champion Cuirass', 'Chronal Sceptre', 'Cinched Boots',
    'Closed Helm', 'Coffer Relic', 'Conscripted Instrument', 'Corvus Mantle', 'Covert Hood', 'Crone Knife', 'Death Mask',
    'Delirium Tablet', 'Desolate Crossbow', 'Destroyer Mitts', 'Double Belt', 'Doubled Gauntlets', 'Dousing Charm',
    'Emerald Ring', 'Engraved Focus', 'Enlightened Robe', 'Explorer Armour', 'Exquisite Vest', 'Familial Talisman',
    'Fanatic Bow', 'Feathered Sandals', 'Fine Belt', 'Fine Bracers', 'Flanged Mace', 'Gargantuan Life Flask', 'Gauze Wraps',
    'Gelid Staff', 'Glacial Fortress', 'Gold Amulet', 'Goldcast Cuffs', 'Goliath Greathelm', 'Grand Cuisses', 'Grand Spear',
    'Grand Visage', 'Greatbow', 'Grounding Charm', 'Hardwood Spear', 'Hardwood Targe', 'Havoc Raiment', 'Heavy Bow',
    'Helix Spear', 'Heraldric Tower Shield', 'Hermit Garb', 'Heroic Armour', 'Hooded Mask', 'Hunter Hood', 'Hunting Shoes',
    'Iron Crown', 'Iron Ring', 'Jade Tiara', 'Jingling Crest Shield', 'Lace Hood', 'Lapis Amulet', 'Lazuli Ring',
    'Leaden Greathammer', 'Leatherbound Hood', 'Loaded Belt', 'Lumbering Talisman', 'Lunar Amulet', 'Mail Vestments',
    'Martyr Crown', 'Monument Greaves', 'Oak Greathammer', 'Overseer Tablet', 'Pearl Ring', 'Pelage Targe', 'Penetrating Quiver',
    'Perching Staff', 'Permafrost Staff', 'Piercing Crossbow', 'Pilgrim Vestments', 'Plated Mace', 'Pointed Maul',
    'Primal Markings', 'Pronged Spear', 'Revered Vestments', 'Roaring Staff', 'Rope Cuffs', 'Rotwood Oar', 'Rough Greaves',
    'Ruby Charm', 'Ruby Ring', 'Rusted Greathelm', 'Sacral Quiver', 'Sacred Focus', 'Sacrificial Regalia', 'Sapphire Charm',
    'Scale Mail', 'Scarlet Pendant', "Scholar's Raiment", 'Seaglass Spear', 'Seal Relic', 'Secured Leggings', 'Shaded Mask',
    'Shaman Mantle', 'Shortbow', 'Siphoning Wand', 'Smuggler Coat', 'Spiked Club', 'Spined Bracers', 'Spired Greathelm',
    'Spiritbone Crown', 'Staunching Charm', 'Stocky Mitts', 'Stone Greaves', 'Stone Tower Shield', 'Studded Boots',
    'Suede Bracers', 'Tapestry Relic', 'Tattered Robe', 'Tenebrous Crown', 'Threaded Shoes', 'Topaz Ring', 'Torn Gloves',
    'Totemic Greatclub', 'Toxic Quiver', 'Twisted Wand', 'Utility Wraps', 'Vaal Tower Shield', 'Velvet Cap', 'Veridical Chain',
    'Warding Quarterstaff', 'Winged Spear', 'Wrapped Sandals', 'Zealot Bow'
  ],
  uniqE: [
    'Abyssal Signet', 'Acrid Wand', 'Aged Cuffs', 'Ancestral Mail', 'Anchorite Garb', 'Antidote Charm', 'Antler Focus',
    'Artillery Bow', 'Ashen Staff', 'Attuned Wand', 'Azure Amulet', 'Barricade Tower Shield', 'Barrier Quarterstaff',
    'Bastard Sword', 'Blazon Crest Shield', 'Blunt Quiver', 'Bold Sabatons', 'Bolstered Mitts', 'Bone Raiment', 'Bone Wand',
    'Braced Tower Shield', 'Bronze Greaves', 'Buckled Wraps', 'Chain Mail', 'Changeling Talisman', 'Chieftain Cuirass',
    'Chiming Staff', 'Clasped Sceptre', 'Cleric Vestments', 'Cloaked Mail', 'Corsair Cap', 'Covered Sabatons', 'Cowled Helm',
    'Crescent Quarterstaff', 'Crescent Targe', 'Crimson Amulet', 'Crude Bow', 'Crumbling Maul', 'Crystal Focus', 'Cultist Crown',
    'Cultist Greathammer', 'Druidic Staff', 'Dualstring Bow', 'Dyad Crossbow', 'Effigial Tower Shield', 'Elementalist Robe',
    'Elite Greathelm', 'Emblem Crest Shield', 'Embossed Boots', 'Execratus Hammer', 'Face Mask', 'Feathered Robe',
    'Feathered Tiara', 'Felled Greatclub', 'Fire Quiver', 'Firm Bracers', 'Forge Maul', 'Forked Spear', 'Frayed Shoes',
    'Frigid Wand', 'Full Plate', 'Galvanic Wand', 'Gilded Vestments', 'Gladiator Armour', 'Gold Circlet', 'Gothic Quarterstaff',
    'Guarded Helm', 'Hewn Mask', "Hexer's Robe", 'Horned Crown', 'Hunting Spear', 'Intricate Gloves', 'Iron Buckler',
    'Iron Cuirass', 'Iron Greaves', 'Ironhead Spear', 'Jewelled Gloves', 'Kalguuran Cuffs', 'Kalguuran Forgehammer',
    'Keth Raiment', 'Laced Boots', 'Laminate Buckler', 'Layered Gauntlets', 'Leather Buckler', 'Linen Belt', 'Linen Wraps',
    'Lizardscale Boots', 'Long Belt', 'Long Quarterstaff', 'Magus Tiara', 'Mail Sabatons', 'Makeshift Crossbow', 'Marabout Garb',
    'Maraketh Cuirass', 'Marching Mace', 'Nettle Talisman', 'Omen Crest Shield', 'Omen Sceptre', 'Ornate Buckler',
    'Painted Tower Shield', 'Pathfinder Coat', 'Pauascale Gloves', 'Plate Gauntlets', 'Plated Buckler', 'Plated Vestments',
    'Quilted Vest', 'Raider Plate', 'Rampart Tower Shield', 'Rattling Sceptre', 'Ravenous Staff', 'Rawhide Belt', 'Recurve Bow',
    'Reefsteel Greaves', 'Reflecting Staff', 'Rhoahide Coat', 'Ridged Buckler', 'Ringmail Gauntlets', 'Rogue Armour',
    'Rusted Cuirass', 'Sacrificial Mantle', "Scalper's Jacket", "Scout's Vest", 'Sectioned Bracers', 'Serpentscale Coat',
    'Shabby Hood', 'Shielded Helm', 'Shortsword', 'Shrouded Vest', 'Sickle Sword', 'Sigil Crest Shield', 'Silk Slippers',
    'Slim Mace', 'Smithing Hammer', 'Soldier Greathelm', 'Solid Mask', 'Spiked Buckler', 'Splintered Tower Shield',
    'Stacked Sabatons', 'Steel Plate', 'Steelpoint Quarterstaff', 'Stitched Gloves', 'Straw Sandals', 'Strider Vest',
    'Studded Greatclub', 'Studded Vest', 'Tempered Mitts', 'Temple Maul', 'Tense Crossbow', 'Tideseer Mantle', 'Titan Mitts',
    'Tonal Focus', 'Topaz Charm', 'Twig Circlet', 'Twig Focus', 'Vaal Cuirass', 'Vagabond Armour', 'Veiled Mask', 'Velour Shoes',
    'Venerable Defender', 'Vicious Talisman', 'Visceral Quiver', 'Visored Helm', 'Volant Quiver', 'Volatile Wand',
    'Voltaic Staff', 'Voodoo Focus', 'War Spear', 'Warden Bow', 'Warpick', 'Warrior Greathelm', 'Waxed Jacket',
    'Wayfarer Jacket', 'Wicker Tiara', 'Withered Wand', 'Wooden Buckler', 'Wooden Club', 'Woven Focus', 'Wrapped Greathelm',
    'Wrapped Quarterstaff'
  ],
  ecoA: [
    'Ancestral Tiara', 'Blacksteel Crest Shield', 'Crescent Dagger', 'Dousing Charm', 'Gold Amulet', 'Gold Ring',
    'Mechanised Trap', 'Molten Shortsword', 'Primordial Blade', 'Prismatic Ring', 'Sekhema Sandals', 'Sinister Quarterstaff',
    'Sirenscale Gloves', 'Solar Amulet', 'Staunching Charm', 'Stone Charm', 'Tawhoan Tower Shield', 'Unset Ring', 'Vile Robe',
    'Visceral Quiver'
  ],
  ecoB: [
    'Abyssal Flail', 'Akoyan Spear', 'Antidote Charm', 'Balanced Longsword', 'Crescent Targe', 'Daggerfoot Shoes',
    'Dread Hatchet', 'Dueling Wand', 'Flowing Raiment', 'Flying Spear', 'Gemini Crossbow', 'Golden Charm', 'Imperial Sword',
    'Lapis Amulet', 'Masterwork Trap', 'Obliterator Bow', 'Paralysing Staff', 'Plate Belt', 'Polished Bracers', 'Ritual Dagger',
    'Sacred Focus', 'Sleek Jacket', 'Soaring Spear', 'Stellar Amulet', 'Thawing Charm', 'Topaz Ring', 'Vile Greataxe',
    'Voltaic Trap', 'Warmonger Bow'
  ],
  exotic: [
    'Aberrant Sledge', 'Absent Amulet', 'Abyssal Signet', 'Ancient Gauntlets', 'Ancient Leggings', 'Ancient Mail',
    'Ancient Visor', 'Biostatic Ring', 'Corona Amulet', 'Diamond', 'Distorted Amulet', 'Dusk Amulet', 'Dusk Ring',
    'Forking Belt', 'Glacial Fortress', 'Gloam Amulet', 'Gloam Ring', 'Grasping Mail', 'Grasping Ring', 'Heartwood Shortbow',
    'Invoking Belt', 'Kinetic Ring', 'Lament Amulet', 'Mnemonic Ring', 'Oneiric Ring', 'Ornate Ringmail', 'Pearlescent Amulet',
    'Penumbra Amulet', 'Penumbra Ring', 'Perching Staff', 'Portent Amulet', 'Primal Markings', 'Refined Breach Ring',
    'Reflecting Staff', 'Runic Fork', 'Sacrificial Regalia', 'Sinew Belt', 'Stalking Belt', 'Tenebrous Amulet',
    'Tenebrous Crown', 'Tenebrous Ring', 'Time-Lost Diamond', 'Twisted Amulet', 'Twisted Wand', 'Two-Stone Ring',
    'Venerable Defender', 'Veridical Chain', 'Vitalic Ring', 'Warding Quarterstaff'
  ],
  jewelT1: [
    'Amethyst Ring', 'Breach Ring', 'Prismatic Ring', 'Solar Amulet'
  ],
  jewelT2: [
    'Amber Amulet', 'Azure Amulet', 'Bloodstone Amulet', 'Gold Amulet', 'Gold Ring', 'Jade Amulet', 'Lapis Amulet',
    'Lunar Amulet', 'Pearl Ring', 'Plate Belt', 'Ruby Ring', 'Sapphire Ring', 'Stellar Amulet', 'Topaz Ring', 'Unset Ring',
    'Utility Belt'
  ]
}

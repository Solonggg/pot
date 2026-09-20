// Pot 壳：改自基座 shell-side-nav，导航清单取自 src/renderer/src/App.tsx 的 NAV_GROUPS（作者 wangjie）
'use client'

import { useState, type ReactNode } from 'react'
import { AppShell } from '@astryxdesign/core/AppShell'
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import {
  ChartBarIcon, BeakerIcon, MapIcon, CommandLineIcon, WrenchScrewdriverIcon,
  BookOpenIcon, SparklesIcon, ListBulletIcon, BoltIcon, CubeIcon,
  DocumentTextIcon, Cog6ToothIcon
} from '@heroicons/react/24/outline'
import { VStack } from '@astryxdesign/core/VStack'
import TitleBar from './titlebar'
import StatusBar from './statusbar'
import PricesPage from './pages/prices'
import CraftSimPage from './pages/craftsim'
import AtlasPage from './pages/atlas'
import RegexPage from './pages/regex'
import L10nPage from './pages/l10n'
import LangWorkshopPage from './pages/langworkshop'
import FxPage from './pages/fx'
import SkillsPage from './pages/skills'
import ItemsPage from './pages/items'
import ModsPage from './pages/mods'
import PatchesPage from './pages/patches'
import SettingsPage from './pages/settings'

const GROUPS = [
  { label: '交易', pages: [
    { name: 'prices', label: '实时物价', icon: ChartBarIcon, status: { variant: 'success' as const, label: '3 分钟前同步' } }
  ] },
  { label: '终局', pages: [
    { name: 'craftsim', label: '模拟做装', icon: BeakerIcon },
    { name: 'atlas', label: '异界策略', icon: MapIcon },
    { name: 'regex', label: '正则工具', icon: CommandLineIcon }
  ] },
  { label: '工具', pages: [
    { name: 'l10n', label: '补丁工具', icon: WrenchScrewdriverIcon },
    { name: 'langworkshop', label: '语言工坊', icon: BookOpenIcon },
    { name: 'fx', label: '特效屏蔽', icon: SparklesIcon }
  ] },
  { label: '数据库', pages: [
    { name: 'mods', label: '词缀', icon: ListBulletIcon },
    { name: 'skills', label: '技能', icon: BoltIcon },
    { name: 'items', label: '物品', icon: CubeIcon },
    { name: 'patches', label: '补丁', icon: DocumentTextIcon }
  ] }
]

const href = (page: string) => `?page=${page}`

const PAGES: Record<string, ReactNode> = {
  prices: <PricesPage />,
  craftsim: <CraftSimPage />,
  atlas: <AtlasPage />,
  regex: <RegexPage />,
  l10n: <L10nPage />,
  langworkshop: <LangWorkshopPage />,
  fx: <FxPage />,
  skills: <SkillsPage />,
  items: <ItemsPage />,
  mods: <ModsPage />,
  patches: <PatchesPage />,
  settings: <SettingsPage />
}

export default function Shell({ page }: { page: string }) {
  const [league, setLeague] = useState('aldur')
  const [lang, setLang] = useState('cn')

  return (
    <AppShell
      contentPadding={0}
      topNav={<TitleBar league={league} lang={lang} onLeagueChange={setLeague} onLangChange={setLang} />}
      sideNav={
        <SideNav
          collapsible
          resizable={{ defaultWidth: 208, minWidth: 180, maxWidth: 320 }}
          footer={
            <SideNavSection title="账户" isHeaderHidden>
              <SideNavItem label="设置" icon={Cog6ToothIcon} href={href('settings')} isSelected={page === 'settings'} />
            </SideNavSection>
          }
        >
          {GROUPS.map(group => (
            <SideNavSection key={group.label} title={group.label}>
              {group.pages.map(p => (
                <SideNavItem
                  key={p.name}
                  label={p.label}
                  icon={p.icon}
                  href={href(p.name)}
                  isSelected={page === p.name}
                  endContent={p.status ? <StatusDot variant={p.status.variant} label={p.status.label} /> : undefined}
                />
              ))}
            </SideNavSection>
          ))}
        </SideNav>
      }
    >
      <VStack height="100%" gap={0}>
        <VStack height="100%" gap={0}>{PAGES[page] ?? <PricesPage />}</VStack>
        <StatusBar />
      </VStack>
    </AppShell>
  )
}

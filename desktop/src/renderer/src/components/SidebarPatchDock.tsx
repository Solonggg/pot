/**
 * 侧栏全局补丁入口：统一汇总「异界 / 补丁工具 / 特效屏蔽」三页的已套用数据、上次应用时间、
 * 未应用改动计数、一键全量应用、四阶段进度条、还原与按需展开的状态/日志弹层。
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  conquerorsPatchEnabled,
  keywordAreas,
  countPendingChanges,
  expeditionMarksEnabled,
  normalizeAtlasMarks,
  resolveMarks,
  resolveMechanicFilters,
  rumourEnabled,
  type AtlasMarksConfig
} from '@shared/atlas-marks'
import {
  countFxPendingChanges,
  countL10nPendingChanges,
  normalizeL10nOptions,
  type GamePatchOpEntry,
  type GamePatchResult,
  type L10nOptions,
  type ProgressStage
} from '@shared/gamefiles'
import type { AppSettings } from '@shared/auth'
import { atlasMarksData } from '../modifier/atlas-marks'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const STAGES: readonly ProgressStage[] = ['extract', 'transform', 'pack', 'write']
const DOCK_VISIBLE_TAGS = 4

export interface PatchPendingCounts {
  atlas: number
  l10n: number
  fx: number
  total: number
  /** 侧栏导航项是否显示未应用圆点（首次未接触异界时不给默认预设亮红点） */
  navDot: { atlas: boolean; l10n: boolean; fx: boolean }
}

export interface PatchModuleTag {
  domain: 'atlas' | 'l10n' | 'fx'
  id: string
  i18nKey: string
  vars?: Record<string, string | number>
}

export interface PatchModulesSummary {
  /** 'applied' = 当前已在游戏中生效的数据；'queued' = 尚未应用、待写入的已选数据 */
  mode: 'applied' | 'queued'
  byDomain: Record<'atlas' | 'l10n' | 'fx', PatchModuleTag[]>
  all: PatchModuleTag[]
}

/** 计算三个客户端补丁页的未应用改动数。 */
export function computePatchPending(settings: AppSettings, patched: boolean): PatchPendingCounts {
  const atlasCfg = normalizeAtlasMarks(settings.atlasMarks)
  const appliedAtlas = settings.appliedAtlasMarks ?? null
  const atlasRaw =
    atlasMarksData.affixes.length > 0
      ? countPendingChanges(atlasMarksData, atlasCfg, appliedAtlas, settings.appliedAtlasSnapshot)
      : 0
  const l10n = countL10nPendingChanges(settings.l10nOptions, settings.appliedL10n)
  const fx = countFxPendingChanges(
    settings.fxSkills,
    settings.fxDims,
    settings.fxSkillDims,
    settings.appliedFxSkills,
    settings.appliedFxSkillDims
  )
  // 历史老用户从未应用过异界且未改过异界设置时，不计入惊人预设总数；首次应用后即精确按项计数
  const atlas = settings.appliedAtlasMarks != null || settings.atlasMarks != null ? atlasRaw : 0
  const total = atlas + l10n + fx
  return {
    atlas,
    l10n,
    fx,
    total,
    navDot: {
      atlas: patched ? atlas > 0 : settings.atlasMarks != null && atlas > 0,
      l10n: l10n > 0,
      fx: fx > 0
    }
  }
}

function collectAtlasTags(cfg: AtlasMarksConfig | null): PatchModuleTag[] {
  if (!cfg) return []
  const tags: PatchModuleTag[] = []
  const marks = atlasMarksData.affixes.length > 0 ? resolveMarks(atlasMarksData.affixes, cfg) : []
  const waystoneCount = marks.filter((m) => m.target === 'waystone').length
  const tabletCount = marks.filter((m) => m.target === 'tablet').length
  if (waystoneCount > 0) {
    tags.push({ domain: 'atlas', id: 'waystone', i18nKey: 'gamefiles.dock.mod.waystone' })
  }
  if (tabletCount > 0) {
    tags.push({ domain: 'atlas', id: 'tablet', i18nKey: 'gamefiles.dock.mod.tablet' })
  }
  const mapCount =
    keywordAreas(atlasMarksData.maps, cfg.mapKeywords).size +
    resolveMechanicFilters(cfg.mapKeywords, cfg.mapKeywordLabels).size
  if (mapCount > 0) {
    tags.push({ domain: 'atlas', id: 'maps', i18nKey: 'gamefiles.dock.mod.maps', vars: { n: mapCount } })
  }
  if (rumourEnabled(cfg) || (cfg.expedition && expeditionMarksEnabled(cfg.expedition))) {
    tags.push({ domain: 'atlas', id: 'expedition', i18nKey: 'gamefiles.dock.mod.expedition' })
  }
  if (conquerorsPatchEnabled(cfg.conquerors)) {
    tags.push({ domain: 'atlas', id: 'conquerors', i18nKey: 'gamefiles.dock.mod.conquerors' })
  }
  return tags
}

function collectL10nTags(raw: Partial<L10nOptions> | null | undefined): PatchModuleTag[] {
  if (!raw) return []
  const opt = normalizeL10nOptions(raw)
  const tags: PatchModuleTag[] = []
  if (opt.priceInject) tags.push({ domain: 'l10n', id: 'priceInject', i18nKey: 'gamefiles.dock.mod.priceInject' })
  if (opt.minimapReveal) tags.push({ domain: 'l10n', id: 'minimapReveal', i18nKey: 'gamefiles.dock.mod.minimapReveal' })
  if (opt.atlasReveal) tags.push({ domain: 'l10n', id: 'atlasReveal', i18nKey: 'gamefiles.dock.mod.atlasReveal' })
  if (opt.viewDistance && opt.viewDistance !== 1) {
    tags.push({
      domain: 'l10n',
      id: 'viewDistance',
      i18nKey: 'gamefiles.dock.mod.viewDistance',
      vars: { v: opt.viewDistance }
    })
  }
  if (opt.cxTabIcons) tags.push({ domain: 'l10n', id: 'cxTabIcons', i18nKey: 'gamefiles.dock.mod.cxTabIcons' })
  if (opt.campaignRewards) {
    tags.push({ domain: 'l10n', id: 'campaignRewards', i18nKey: 'gamefiles.dock.mod.campaignRewards' })
  }
  if (opt.minimapIconsBoost) {
    tags.push({ domain: 'l10n', id: 'minimapIconsBoost', i18nKey: 'gamefiles.dock.mod.minimapIconsBoost' })
  }
  const fontOn =
    opt.fontReplace?.preset === 'semibold' ||
    (opt.fontReplace?.preset === 'custom' && !!opt.fontReplace.customPath?.trim())
  if (fontOn) tags.push({ domain: 'l10n', id: 'fontReplace', i18nKey: 'gamefiles.dock.mod.fontReplace' })
  return tags
}

function collectFxTags(
  skillDirs: readonly string[] | undefined,
  categories: readonly string[] | undefined
): PatchModuleTag[] {
  const tags: PatchModuleTag[] = []
  if (skillDirs && skillDirs.length > 0) {
    tags.push({ domain: 'fx', id: 'fxSkills', i18nKey: 'gamefiles.dock.mod.fxSkills', vars: { n: skillDirs.length } })
  }
  if (categories && categories.length > 0) {
    tags.push({ domain: 'fx', id: 'fxCats', i18nKey: 'gamefiles.dock.mod.fxCats', vars: { n: categories.length } })
  }
  return tags
}

/** 汇总已套用（patched=true）或待套用（patched=false）的各模块数据明细。 */
export function summarizePatchModules(settings: AppSettings, patched: boolean): PatchModulesSummary {
  const mode = patched ? 'applied' : 'queued'
  const atlasCfg = patched
    ? settings.appliedAtlasMarks
      ? normalizeAtlasMarks(settings.appliedAtlasMarks)
      : null
    : settings.atlasMarks
      ? normalizeAtlasMarks(settings.atlasMarks)
      : null
  const l10nOpt = patched ? settings.appliedL10n : settings.l10nOptions
  const fxSkills = patched ? settings.appliedFxSkills : settings.fxSkills
  const fxCats = patched ? settings.appliedFx?.categories : settings.fxOptions?.categories

  const byDomain: Record<'atlas' | 'l10n' | 'fx', PatchModuleTag[]> = {
    atlas: collectAtlasTags(atlasCfg),
    l10n: collectL10nTags(l10nOpt),
    fx: collectFxTags(fxSkills, fxCats)
  }
  return {
    mode,
    byDomain,
    all: [...byDomain.l10n, ...byDomain.atlas, ...byDomain.fx]
  }
}

function errorKey(code: GamePatchResult['errorCode']): string {
  switch (code) {
    case 'game-running':
      return 'gamefiles.error.gameRunning'
    case 'no-game-path':
      return 'gamefiles.error.noGamePath'
    case 'nothing-to-apply':
      return 'gamefiles.error.nothingToApply'
    case 'op-in-flight':
      return 'gamefiles.error.opInFlight'
    default:
      return 'gamefiles.error.failed'
  }
}

function fmtTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

function fmtTimeShort(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function opText(e: GamePatchOpEntry, t: ReturnType<typeof useT>): string {
  const action =
    e.op === 'restore' || e.restored
      ? t('gamefiles.oplog.restore')
      : e.domain && e.domain !== 'all'
        ? `${t('gamefiles.oplog.apply')}·${t(`gamefiles.oplog.domain.${e.domain}`)}`
        : t('gamefiles.oplog.apply')
  const outcome = !e.ok
    ? `${t('gamefiles.oplog.failed')}${e.error ? `（${e.error}）` : ''}`
    : e.replaced && e.replaced > 0
      ? t('gamefiles.oplog.files', { n: e.replaced })
      : t('gamefiles.oplog.done')
  return `${action} · ${outcome}`
}

export function SidebarPatchDock({ pending }: { pending: PatchPendingCounts }): JSX.Element {
  const t = useT()
  const settings = useAppStore((s) => s.settings)
  const status = useAppStore((s) => s.patchStatus)
  const statusError = useAppStore((s) => s.patchStatusError)
  const busy = useAppStore((s) => s.patchBusy)
  const progress = useAppStore((s) => s.patchProgress)
  const result = useAppStore((s) => s.patchResult)
  const refresh = useAppStore((s) => s.refreshPatchStatus)
  const applyAll = useAppStore((s) => s.applyAllPatches)
  const restoreAll = useAppStore((s) => s.restoreAllPatches)
  const setView = useAppStore((s) => s.setView)

  const [popOpen, setPopOpen] = useState(false)
  const dockRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!popOpen) return
    const onDown = (e: MouseEvent): void => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) setPopOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPopOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [popOpen])

  const patched = status?.state === 'patched'
  const running = status?.gameRunning ?? false
  const hasPath = status?.hasGamePath ?? false
  const disabled = busy || !status || !hasPath || running
  const highlightApply = !!status && hasPath && !running && (!patched || pending.total > 0)

  const modules = useMemo(() => summarizePatchModules(settings, patched), [settings, patched])

  const lastAppliedAt = useMemo(() => {
    if (status?.appliedAt) return status.appliedAt
    if (status?.lastAppliedAt) return status.lastAppliedAt
    const fromLog = status?.opLog.find((e) => e.ok && e.op === 'apply' && !e.restored)?.ts
    return fromLog ?? settings.appliedPatchAt ?? null
  }, [status, settings.appliedPatchAt])

  const stateInfo = useMemo((): { tone: 'on' | 'warn' | 'idle'; label: string } => {
    if (!status) {
      return statusError
        ? { tone: 'warn', label: t('gamefiles.dock.loadFailed') }
        : { tone: 'idle', label: t('gamefiles.dock.loading') }
    }
    if (!hasPath) return { tone: 'warn', label: t('gamefiles.dock.noGamePath') }
    if (running) return { tone: 'warn', label: t('gamefiles.dock.gameRunning') }
    if (patched && pending.total > 0) {
      return { tone: 'warn', label: t('gamefiles.dock.pending', { n: pending.total }) }
    }
    if (patched) return { tone: 'on', label: t('gamefiles.state.patched') }
    return { tone: 'idle', label: t('gamefiles.state.unpatched') }
  }, [status, statusError, hasPath, running, patched, pending.total, t])

  const busyLabel = useMemo(() => {
    if (!progress) return t('gamefiles.applying')
    const stage = t(`gamefiles.stage.${progress.stage}`)
    return progress.total > 1 ? `${stage} ${progress.done}/${progress.total}` : `${stage}…`
  }, [progress, t])

  const activeIdx = progress ? STAGES.indexOf(progress.stage) : -1

  const onStatusClick = (): void => {
    if (!status && statusError) {
      void refresh()
      return
    }
    if (status && !hasPath) {
      setView('settings')
      return
    }
    if (status) setPopOpen((v) => !v)
  }

  const tagLabel = (tag: PatchModuleTag): string => t(tag.i18nKey, tag.vars)
  const visibleTags = modules.all.slice(0, DOCK_VISIBLE_TAGS)
  const extraTagCount = Math.max(0, modules.all.length - visibleTags.length)
  const allTagTitle = modules.all.map(tagLabel).join(' · ')

  return (
    <div className="sidebar-patch" ref={dockRef}>
      <div className="sp-head">
        <button
          type="button"
          className={`sp-status ${stateInfo.tone}`}
          onClick={onStatusClick}
          aria-expanded={status && hasPath ? popOpen : undefined}
          title={lastAppliedAt ? t('gamefiles.status.appliedAt', { time: fmtTime(lastAppliedAt) }) : undefined}
        >
          <i className="state-dot" />
          <span className="sp-status-text">{stateInfo.label}</span>
        </button>
        {patched && (
          <button
            type="button"
            className="sp-restore"
            disabled={busy || running || !hasPath}
            onClick={() => void restoreAll()}
          >
            {t('gamefiles.dock.restore')}
          </button>
        )}
      </div>

      {modules.all.length > 0 && (
        <button
          type="button"
          className={`sp-tags ${modules.mode}`}
          onClick={onStatusClick}
          title={allTagTitle}
          aria-label={t('gamefiles.dock.appliedModulesAria')}
        >
          {visibleTags.map((tag) => (
            <span key={`${tag.domain}:${tag.id}`} className="sp-tag">
              {tagLabel(tag)}
            </span>
          ))}
          {extraTagCount > 0 && <span className="sp-tag more">+{extraTagCount}</span>}
        </button>
      )}

      {lastAppliedAt && (
        <div className="sp-time" title={t('gamefiles.status.appliedAt', { time: fmtTime(lastAppliedAt) })}>
          {t('gamefiles.dock.lastApplied', { time: fmtTimeShort(lastAppliedAt) })}
        </div>
      )}

      <button
        type="button"
        className={`btn small sp-apply-btn${highlightApply ? ' primary' : ''}`}
        disabled={disabled}
        onClick={() => void applyAll()}
      >
        {busy ? busyLabel : t('gamefiles.dock.apply')}
      </button>

      {busy && progress && (
        <div className="sp-progress" role="progressbar" aria-label={t('gamefiles.progress.label')}>
          {STAGES.map((st, i) => (
            <span
              key={st}
              className={`sp-progress-seg${i < activeIdx ? ' done' : i === activeIdx ? ' active' : ''}`}
            />
          ))}
        </div>
      )}

      {!busy && result && !result.ok && (
        <div className="sp-msg warn" title={result.errorMessage}>
          {t(errorKey(result.errorCode))}
        </div>
      )}
      {!busy && result && result.ok && (
        <div className={`sp-msg ${result.warnings?.length ? 'warn' : 'ok'}`} title={result.warnings?.join('\n')}>
          {result.restored
            ? t('gamefiles.dock.restored')
            : result.replaced && result.replaced > 0
              ? t('gamefiles.dock.applied', { n: result.replaced })
              : t('gamefiles.dock.done')}
        </div>
      )}

      {popOpen && status && (
        <div className="sp-popover" role="dialog" aria-label={t('gamefiles.dock.detailsTitle')}>
          <div className="sp-pop-head">
            <span className={`gp-badge${patched ? ' on' : ''}`}>
              <i className="state-dot" />
              {patched ? t('gamefiles.state.patched') : t('gamefiles.state.unpatched')}
            </span>
            <span className="sp-pop-time" title={lastAppliedAt ? fmtTime(lastAppliedAt) : undefined}>
              {lastAppliedAt
                ? t('gamefiles.dock.lastApplied', { time: fmtTimeShort(lastAppliedAt) })
                : t('gamefiles.dock.neverApplied')}
            </span>
          </div>

          <div className="sp-pop-domains">
            {(
              [
                ['atlas', pending.atlas],
                ['l10n', pending.l10n],
                ['fx', pending.fx]
              ] as const
            ).map(([k, n]) => {
              const domainTags = modules.byDomain[k]
              return (
                <button
                  key={k}
                  type="button"
                  className="sp-pop-domain"
                  onClick={() => {
                    setView(k)
                    setPopOpen(false)
                  }}
                >
                  <div className="sp-pop-domain-top">
                    <span>{t(`view.${k}.title`)}</span>
                    <span className={`sp-pop-count${n > 0 ? ' warn' : ''}`}>
                      {n > 0
                        ? t('gamefiles.dock.pendingShort', { n })
                        : domainTags.length > 0
                          ? t('gamefiles.dock.synced')
                          : t('gamefiles.dock.inactive')}
                    </span>
                  </div>
                  {domainTags.length > 0 && (
                    <div className="sp-pop-tags">
                      {domainTags.map((tag) => (
                        <span key={tag.id} className={`sp-pop-tag ${modules.mode}`}>
                          {tagLabel(tag)}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              )
            })}
          </div>

          <div className="sp-pop-path" title={status.gamePath}>
            <span>{status.gamePath}</span>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                setView('settings')
                setPopOpen(false)
              }}
            >
              {t('view.settings.title')}
            </button>
          </div>

          {status.opLog.length > 0 && (
            <div className="gp-oplog">
              <div className="gp-oplog-title">{t('gamefiles.oplog.title')}</div>
              <ul>
                {status.opLog.slice(0, 5).map((e) => (
                  <li key={e.ts} className={e.ok ? '' : 'warn'} title={e.error}>
                    <span className="gp-oplog-time">{fmtTimeShort(e.ts)}</span>
                    <span className="gp-oplog-text">{opText(e, t)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

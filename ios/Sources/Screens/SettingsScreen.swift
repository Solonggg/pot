// 设置。分组行（组间 8 间隔带）：显示语言 / 联盟 / 物价同步 / 数据版本 / 说明，页脚应用版本；改动即时保存。
// 联盟只在这里选，选中后写回设置，其他页随之刷新。DEBUG 下启动参数 -pot.sheet league 直接打开联盟弹层。
// author: wangjie
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var autoSync = true
    @State private var hours = 3
    @State private var meta: [String: String] = [:]
    @State private var leagues = LeagueList()
    @State private var lastSync: (syncedAt: String?, league: String?) = (nil, nil)
    @State private var syncFailed = false
    @State private var position = ScrollPosition(edge: .top)

    var body: some View {
        let syncing = store.pricesSync.isSyncing
        VStack(spacing: 0) {
            NavBar(title: store.t("view.settings.title"))
            ScrollView {
                VStack(spacing: 0) {
                    group {
                        row(store.t("ios.settings.displayLang")) {
                            PotSegment(options: [(Lang.cn, "简中"), (Lang.tw, "繁中"), (Lang.en, "English")],
                                       selection: Binding(get: { store.lang }, set: { store.setLang($0) }))
                        }
                    }
                    group {
                        Button { showLeagues() } label: {
                            row(store.t("app.league")) {
                                Text(store.league).font(.system(size: 15).monospacedDigit()).foregroundStyle(Palette.fg2)
                                if leagues.items.first(where: { $0.value == store.league })?.isCurrent == true {
                                    Text(store.t("ios.settings.leagueCurrent")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                                }
                                chevron
                            }
                        }
                        .buttonStyle(RowPressStyle())
                    }
                    group {
                        row(store.t("settings.prices.autoSync")) { PotToggle(isOn: $autoSync, label: store.t("settings.prices.autoSync")) }
                        Hairline(indent: 16)
                        row(store.t("ios.settings.syncInterval")) {
                            PotStepper(value: $hours, range: 1...24, format: { store.t("ios.settings.hours", ["n": "\($0)"]) },
                                       disabled: !autoSync)
                        }
                        Hairline(indent: 16)
                        row(store.t("settings.sync.lastLabel")) {
                            Text(lastSyncText).font(.system(size: 15)).foregroundStyle(syncFailed ? Palette.warn : Palette.muted)
                        }
                        Hairline(indent: 16)
                        Button { sync() } label: {
                            Text(syncLabel(syncing))
                                .font(.system(size: 15, weight: .medium).monospacedDigit())
                                .foregroundStyle(Palette.gold)
                                .frame(maxWidth: .infinity)
                                .frame(height: 48)
                                .background(Palette.surface)
                        }
                        .buttonStyle(RowPressStyle())
                        .disabled(syncing)
                    }
                    group {
                        infoRow(store.t("ios.settings.data.modifier"), version("modifier"))
                        Hairline(indent: 16)
                        infoRow(store.t("ios.settings.data.craft"), version("craft"))
                        Hairline(indent: 16)
                        infoRow(store.t("ios.settings.data.schema"), "v\(meta["user_version"] ?? "-")")
                    }
                    group {
                        textRow(store.t("settings.system.sourcesTitle"), store.t("settings.system.sourcesDesc"))
                        Hairline(indent: 16)
                        textRow(store.t("settings.system.disclaimerTitle"), store.t("settings.system.disclaimerDesc"))
                    }
                    FootNote(lines: ["Pot \(appVersion)"])
                }
            }
            .scrollPosition($position)
        }
        .background(Palette.bgDeep)
        .onChange(of: store.topTick["settings"]) { withAnimation(.easeOut(duration: 0.25)) { position.scrollTo(edge: .top) } }
        .task {
            let s = store.settingsApi.get()
            autoSync = s.autoSyncPrices
            hours = s.priceSyncHours
            meta = (try? store.gameData?.meta()) ?? [:]
            lastSync = store.pricesSync.syncStatus()
            #if DEBUG
            if UserDefaults.standard.string(forKey: "pot.sheet") == "league" { store.present { LeaguePicker(list: leagues) } }
            #endif
            await leagues.load(store)
        }
        .onChange(of: autoSync) { save() }
        .onChange(of: hours) { save() }
        // 同步文件不会主动通知，同步结束时重读上次同步
        .onChange(of: syncing) { _, now in if !now { lastSync = store.pricesSync.syncStatus() } }
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.system(size: 12, weight: .light)).foregroundStyle(Palette.faint)
    }

    /// 相对时间 · 联盟；从未同步显示「尚未同步」，本次手动同步失败显示「同步失败」
    private var lastSyncText: String {
        if syncFailed { return store.t("settings.sync.failed") }
        guard let at = lastSync.syncedAt else { return store.t("settings.sync.never") }
        let r = relativeTime(at)
        return [store.t(r.key, ["n": "\(r.n ?? 0)"]), lastSync.league ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func syncLabel(_ syncing: Bool) -> String {
        guard syncing else { return store.t("prices.sync.now") }
        guard let p = store.pricesSync.progress else { return store.t("prices.sync.syncing") }
        return store.t("ios.prices.syncProgress", ["done": "\(p.done)", "total": "\(p.total)"])
    }

    private var appVersion: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "-") (\(info?["CFBundleVersion"] as? String ?? "-"))"
    }

    private func save() {
        var s = store.settingsApi.get()
        s.autoSyncPrices = autoSync
        s.priceSyncHours = hours
        store.settingsApi.save(s)
    }

    private func sync() {
        syncFailed = false
        Task {
            do { _ = try await store.pricesSync.syncAll(store.league).value } catch { syncFailed = true }
            lastSync = store.pricesSync.syncStatus()
        }
    }

    /// 设置分组：上方 8 间隔带，上下 0.5 分隔线。
    private func group<V: View>(@ViewBuilder _ content: () -> V) -> some View {
        VStack(spacing: 0) { content() }
            .background(Palette.surface)
            .overlay(alignment: .top) { Hairline() }
            .overlay(alignment: .bottom) { Hairline() }
            .padding(.top, 8)
    }

    /// 设置行 48：左标题 15，右侧控件。
    private func row<V: View>(_ title: String, @ViewBuilder trailing: () -> V) -> some View {
        HStack(spacing: 12) {
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            trailing()
        }
        .padding(.horizontal, 16)
        .frame(height: 48)
        .background(Palette.surface)
    }

    /// 信息行 44：右侧 13 灰值。
    private func infoRow(_ title: String, _ value: String) -> some View {
        HStack(spacing: 12) {
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            Text(value).font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.muted).lineLimit(1)
        }
        .padding(.horizontal, 16)
        .frame(height: 44)
        .background(Palette.surface)
    }

    /// 说明行 44：点开弹层看全文。
    private func textRow(_ title: String, _ text: String) -> some View {
        Button {
            store.present {
                VStack(alignment: .leading, spacing: 12) {
                    Text(title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                    Text(text).font(.system(size: 14)).foregroundStyle(Palette.fg2).lineSpacing(4)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } label: {
            HStack(spacing: 12) {
                Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg)
                Spacer(minLength: 8)
                chevron
            }
            .padding(.horizontal, 16)
            .frame(height: 44)
            .background(Palette.surface)
        }
        .buttonStyle(RowPressStyle())
    }

    /// 打开联盟弹层，同时刷新联盟列表（弹层随列表更新）
    private func showLeagues() {
        let list = leagues
        store.present { LeaguePicker(list: list) }
        Task { await list.load(store) }
    }

    /// 数据版本：版本号 · 构建日期
    private func version(_ domain: String) -> String {
        let v = meta["\(domain)_version"] ?? "-"
        let built = String((meta["\(domain)_built_at"] ?? "").prefix(10))
        return built.isEmpty ? v : "\(v) · \(store.t("ios.settings.data.builtAt", ["date": built]))"
    }
}

/// 联盟列表：先用物价缓存里的，再联网刷新；联网失败且没有缓存时退回库内联盟表并标记过期。
@MainActor
@Observable
private final class LeagueList {
    var items: [PriceLeague] = []
    var stale = false

    func load(_ store: AppStore) async {
        let hasCache = store.pricesSync.syncStatus().syncedAt != nil
        if hasCache, let meta = try? await store.pricesSync.meta() { items = meta.leagues }
        do {
            items = try await store.pricesApi.meta(preferLeague: store.league).leagues
            stale = false
        } catch {
            guard !hasCache else { return }
            items = ((try? store.gameData?.leagues()) ?? []).map { PriceLeague(value: $0.id, isCurrent: false, divinePrice: 0) }
            stale = true
        }
    }
}

/// 联盟选择弹层：48 高单选行，当前项金色勾；选中即写回设置并关闭。
private struct LeaguePicker: View {
    @Environment(AppStore.self) private var store
    let list: LeagueList

    var body: some View {
        VStack(spacing: 0) {
            Text(store.t("app.league")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                .frame(height: 32)
            Text(store.t("ios.settings.leagueHint")).font(.system(size: 12)).foregroundStyle(Palette.muted).padding(.bottom, 8)
            if list.stale {
                Text(store.t("ios.settings.leagueListStale")).font(.system(size: 12)).foregroundStyle(Palette.warn).padding(.bottom, 8)
            }
            VStack(spacing: 0) {
                ForEach(Array(list.items.enumerated()), id: \.offset) { i, l in
                    if i > 0 { Hairline(indent: 16) }
                    Button {
                        store.setLeague(l.value)
                        store.dismissSheet()
                    } label: {
                        HStack(spacing: 8) {
                            Text(l.value).font(.system(size: 15)).foregroundStyle(l.value == store.league ? Palette.gold : Palette.fg)
                            if l.isCurrent {
                                Text(store.t("ios.settings.leagueCurrent")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                            }
                            Spacer()
                            if l.value == store.league {
                                Image(systemName: "checkmark").font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.gold)
                            }
                        }
                        .padding(.horizontal, 16)
                        .frame(height: 48)
                    }
                    .buttonStyle(RowPressStyle())
                }
            }
            .background(Palette.surface2)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border, lineWidth: 0.5))
        }
    }
}

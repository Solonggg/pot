// 设置（物价页左上角齿轮推入，左上角返回）。卡片分组，组上有小标题：通用（显示语言、联盟）/ 市集（官网账号、防御偏好）/ 数据（数据版本）/ 说明，页脚应用版本；改动即时保存。物价同步与上次同步时间在物价页。
// 联盟只在这里选，选中后写回设置，其他页随之刷新。DEBUG 下启动参数 -pot.sheet league 直接打开联盟弹层。
// author: wangjie
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var meta: [String: String] = [:]
    @State private var leagues = LeagueList()

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.settings.title"))
                .overlay(alignment: .leading) {
                    NavIconButton(systemName: "chevron.left", label: store.t("ios.nav.back")) { store.settingsShown = false }
                }
            ScrollView {
                VStack(spacing: 0) {
                    group(store.t("ios.settings.section.general")) {
                        row(store.t("ios.settings.displayLang")) {
                            PotSegment(options: [(Lang.cn, "简中"), (Lang.tw, "繁中"), (Lang.en, "English")],
                                       selection: Binding(get: { store.lang }, set: { store.setLang($0) }))
                        }
                        Hairline(indent: 14)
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
                    group(store.t("ios.settings.section.market")) {
                        accountRow
                        Hairline(indent: 14)
                        defenseRow
                    }
                    group(store.t("ios.settings.section.dataShort")) {
                        if let gv = meta["game_version"], !gv.isEmpty {
                            infoRow(store.t("ios.settings.data.gameVersion"), gv)
                            Hairline(indent: 14)
                        }
                        if let rev = meta["data_rev"], !rev.isEmpty {
                            infoRow(store.t("ios.settings.data.rev"), rev)
                            Hairline(indent: 14)
                        }
                        infoRow(store.t("ios.settings.data.modifier"), version("modifier"))
                        Hairline(indent: 14)
                        infoRow(store.t("ios.settings.data.craft"), version("craft"))
                        Hairline(indent: 14)
                        infoRow(store.t("ios.settings.data.schema"), "v\(meta["user_version"] ?? "-")")
                        Hairline(indent: 14)
                        manifestUpdateRow
                    }
                    group(store.t("ios.settings.section.notes")) {
                        textRow(store.t("settings.system.sourcesTitle"), store.t("settings.system.sourcesDesc"))
                        Hairline(indent: 14)
                        textRow(store.t("settings.system.disclaimerTitle"), store.t("settings.system.disclaimerDesc"))
                    }
                    FootNote(lines: ["Pot \(appVersion)"])
                }
            }
        }
        .background(Palette.bg)
        .task {
            meta = (try? store.gameData?.meta()) ?? [:]
            #if DEBUG
            if UserDefaults.standard.string(forKey: "pot.sheet") == "league" { store.present { LeaguePicker(list: leagues) } }
            #endif
            await leagues.load(store)
        }
    }

    /// GitHub Manifest 手动热更新行：检查更新 → 有兼容新版本时点「立即更新」拉取并原子换库
    @ViewBuilder private var manifestUpdateRow: some View {
        let up = store.dataUpdater
        let canInstall = up.checkResult?.hasUpdate == true && up.checkResult?.schemaCompatible == true
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(store.t("ios.settings.data.updateTitle")).font(.system(size: 15)).foregroundStyle(Palette.fg)
                Text(manifestStatusText(up))
                    .font(.system(size: 12.5))
                    .foregroundStyle(up.error != nil || (up.checkResult?.hasUpdate == true && up.checkResult?.schemaCompatible == false) ? Palette.dangerText : Palette.muted)
                    .lineLimit(2)
            }
            Spacer(minLength: 8)
            if up.checking || up.updating {
                ProgressView().controlSize(.small).tint(Palette.gold)
            } else if canInstall {
                Button {
                    Task {
                        if await up.update() {
                            store.reloadGameData()
                            meta = (try? store.gameData?.meta()) ?? [:]
                        }
                    }
                } label: {
                    Text(store.t("ios.settings.data.updateNow"))
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Palette.bgDeep)
                        .padding(.horizontal, 12).frame(height: 32)
                        .background(Palette.gold, in: RoundedRectangle(cornerRadius: 6))
                }
                .buttonStyle(.plain)
            } else {
                Button { Task { await up.check(currentMeta: meta) } } label: {
                    Text(store.t("ios.settings.data.check"))
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(Palette.gold)
                        .padding(.horizontal, 12).frame(height: 32)
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.goldDim, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
    }

    private func manifestStatusText(_ up: DataUpdater) -> String {
        if up.updating {
            if let p = up.progress, p.contains("/") {
                return store.t("ios.settings.data.updatingAssets", ["progress": p])
            }
            return store.t("ios.settings.data.updating")
        }
        if up.checking { return store.t("ios.settings.data.checking") }
        if let err = up.error { return err }
        if let res = up.checkResult {
            if res.hasUpdate && !res.schemaCompatible {
                return store.t("ios.settings.data.incompatible", ["v": "\(res.remoteSchemaVersion)"])
            }
            if res.hasUpdate {
                let ver = res.remoteGameVersion.isEmpty ? res.remoteDataRev : "\(res.remoteGameVersion) · \(res.remoteDataRev)"
                return store.t("ios.settings.data.available", ["ver": ver])
            }
            return store.t("ios.settings.data.upToDate")
        }
        return store.t("ios.settings.data.updateHint")
    }

    /// 官网账号：未登录点了打开登录页；已登录显示账号名与退出
    @ViewBuilder private var accountRow: some View {
        let subtitle = { (key: String) in Text(store.t(key)).font(.system(size: 12.5)).foregroundStyle(Palette.faint).lineLimit(2) }
        if let name = store.trade.accountName {
            HStack(spacing: 10) {
                Circle().fill(Palette.success).frame(width: 8, height: 8)
                VStack(alignment: .leading, spacing: 2) {
                    Text(store.t("ios.settings.tradeAccount") + " · " + name).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
                    subtitle("ios.settings.tradeLoggedHint")
                }
                Spacer(minLength: 8)
                Button { Task { await store.trade.logout() } } label: {
                    Text(store.t("ios.settings.tradeLogout")).font(.system(size: 14)).foregroundStyle(Palette.dangerText)
                        .fixedSize().frame(height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14).padding(.vertical, 8)
        } else {
            Button { store.tradeLoginShown = true } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(store.t("ios.settings.tradeAccount")).font(.system(size: 15)).foregroundStyle(Palette.fg)
                        subtitle("ios.settings.tradeLoginHint")
                    }
                    Spacer(minLength: 8)
                    Text(store.t("ios.settings.tradeLogin")).font(.system(size: 14)).foregroundStyle(Palette.gold).fixedSize()
                    chevron
                }
                .padding(.horizontal, 14).padding(.vertical, 8).contentShape(Rectangle())
            }
            .buttonStyle(RowPressStyle())
        }
    }

    /// 防御偏好：护甲 / 闪避 / 能量护盾多选
    private var defenseRow: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(store.t("ios.settings.defensePref")).font(.system(size: 15)).foregroundStyle(Palette.fg)
            @Bindable var market = store.market
            DefensePicker(selection: $market.defensePref)
            Text(store.t("ios.settings.defensePrefHint")).font(.system(size: 12.5)).foregroundStyle(Palette.faint)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.system(size: 12, weight: .light)).foregroundStyle(Palette.faint)
    }

    private var appVersion: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "-") (\(info?["CFBundleVersion"] as? String ?? "-"))"
    }

    /// 设置分组：13 灰小标题 + 圆角 14 卡片，左右留 16。
    private func group<V: View>(_ title: String, @ViewBuilder _ content: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 13)).foregroundStyle(Palette.muted).padding(.horizontal, 16)
            VStack(spacing: 0) { content() }
                .background(Palette.surface, in: RoundedRectangle(cornerRadius: 14))
                .clipShape(RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.border, lineWidth: 0.5))
                .padding(.horizontal, 16)
        }
        .padding(.top, 16)
    }

    /// 设置行 48：左标题 15，右侧控件。
    private func row<V: View>(_ title: String, @ViewBuilder trailing: () -> V) -> some View {
        HStack(spacing: 12) {
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            trailing()
        }
        .padding(.horizontal, 14)
        .frame(height: 50)
    }

    /// 信息行 44：右侧 13 灰值。
    private func infoRow(_ title: String, _ value: String) -> some View {
        HStack(spacing: 12) {
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            Text(value).font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.muted).lineLimit(1)
        }
        .padding(.horizontal, 14)
        .frame(height: 48)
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
            .padding(.horizontal, 14)
            .frame(height: 48)
            .contentShape(Rectangle())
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
        // 先读本地磁盘缓存，避免在紧接着联网取 meta 之前多发一次 HTTP 请求
        let cached = store.pricesSync.cachedMeta()
        if let cached { items = normalizePriceLeagues(cached.leagues) }
        do {
            let fresh = try await store.pricesApi.meta(preferLeague: store.league).leagues
            items = fresh
            stale = false
            store.reconcileLeague(validLeagues: fresh.map(\.value))
        } catch {
            guard cached == nil else { return }
            items = normalizePriceLeagues(
                ((try? store.gameData?.leagues()) ?? []).map {
                    PriceLeague(value: $0.id, isCurrent: $0.id != "Standard" && $0.id != "Hardcore", divinePrice: 0)
                }
            )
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

// 原型：设置。分组行（组间 8 间隔带）：显示语言 / 联盟 / 物价同步 / 数据版本 / 说明；末尾一组原型演示开关，正式版不显示。
// author: wangjie
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var autoSync = true
    @State private var hours = 3
    @State private var meta: [String: String] = [:]

    var body: some View {
        @Bindable var store = store
        VStack(spacing: 0) {
            NavBar(title: store.t("view.settings.title"))
            ScrollView {
                VStack(spacing: 0) {
                    group {
                        row("显示语言") {
                            PotSegment(options: [(Lang.cn, "简中"), (Lang.tw, "繁中"), (Lang.en, "English")], selection: $store.lang)
                        }
                    }
                    group {
                        Button { showLeagues() } label: {
                            row(store.t("app.league")) {
                                Text(store.league).font(.system(size: 15).monospacedDigit()).foregroundStyle(Palette.fg2)
                                if store.leagues.first(where: { $0.value == store.league })?.current == true {
                                    Text("当前赛季").font(.system(size: 12)).foregroundStyle(Palette.muted)
                                }
                                chevron
                            }
                        }
                        .buttonStyle(RowPressStyle())
                    }
                    group {
                        row(store.t("settings.prices.autoSync")) { PotToggle(isOn: $autoSync, label: store.t("settings.prices.autoSync")) }
                        Hairline(indent: 16)
                        row("同步频率") {
                            PotStepper(value: $hours, range: 1...24, format: { "\($0) 小时" }, disabled: !autoSync)
                        }
                        Hairline(indent: 16)
                        row(store.t("settings.sync.lastLabel")) {
                            Text(store.t("settings.sync.never")).font(.system(size: 15)).foregroundStyle(Palette.muted)
                        }
                        Hairline(indent: 16)
                        Button { } label: {
                            Text(store.t("prices.sync.now"))
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(Palette.gold)
                                .frame(maxWidth: .infinity)
                                .frame(height: 48)
                                .background(Palette.surface)
                        }
                        .buttonStyle(RowPressStyle())
                    }
                    group {
                        infoRow("词缀数据", version("modifier"))
                        Hairline(indent: 16)
                        infoRow("做装数据", version("craft"))
                        Hairline(indent: 16)
                        infoRow("数据库结构", "v\(meta["user_version"] ?? "-")")
                    }
                    group {
                        textRow(store.t("settings.system.sourcesTitle"), store.t("settings.system.sourcesDesc"))
                        Hairline(indent: 16)
                        textRow(store.t("settings.system.disclaimerTitle"), store.t("settings.system.disclaimerDesc"))
                    }
                    group {
                        row("物价状态演示") {
                            PotSegment(options: [("normal", "正常"), ("loading", "加载"), ("error", "失败"), ("offline", "离线")],
                                       selection: $store.priceDemo)
                        }
                    }
                    Text("以上一组为原型评审用，正式版不显示")
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 16)
                        .padding(.top, 8)
                    FootNote(lines: ["Pot 0.1 (1)"])
                }
            }
        }
        .background(Palette.bgDeep)
        .task { meta = store.meta() }
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.system(size: 12, weight: .light)).foregroundStyle(Palette.faint)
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

    /// 联盟选择弹层：48 高单选行，当前项金色勾。
    private func showLeagues() {
        store.present { LeaguePicker() }
    }

    private func version(_ domain: String) -> String {
        let v = meta["\(domain)_version"] ?? "-"
        let built = (meta["\(domain)_built_at"] ?? "").prefix(10)
        return built.isEmpty ? v : "\(v) · \(built) 构建"
    }
}

private struct LeaguePicker: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        VStack(spacing: 0) {
            Text(store.t("app.league")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                .frame(height: 32)
            Text("更换联盟后会重新同步物价").font(.system(size: 12)).foregroundStyle(Palette.muted).padding(.bottom, 8)
            VStack(spacing: 0) {
                ForEach(Array(store.leagues.enumerated()), id: \.offset) { i, l in
                    if i > 0 { Hairline(indent: 16) }
                    Button {
                        store.league = l.value
                        store.sheet = nil
                    } label: {
                        HStack(spacing: 8) {
                            Text(l.value).font(.system(size: 15)).foregroundStyle(l.value == store.league ? Palette.gold : Palette.fg)
                            if l.current { Text("当前赛季").font(.system(size: 12)).foregroundStyle(Palette.muted) }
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

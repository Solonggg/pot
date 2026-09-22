// 原型：设置（精简版）。显示语言 / 联盟 / 物价同步 / 数据版本 / 关于。
// author: wangjie
import SwiftUI

struct SettingsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var autoSync = true
    @State private var hours = 3
    @State private var meta: [String: String] = [:]

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            Form {
                Section("显示") {
                    Picker(store.t("settings.lang.uiLang"), selection: $store.lang) {
                        Text("简中").tag(Lang.cn)
                        Text("繁中").tag(Lang.tw)
                        Text("English").tag(Lang.en)
                    }
                    .pickerStyle(.segmented)
                }
                .listRowBackground(Palette.surface)

                Section {
                    Picker(store.t("app.league"), selection: $store.league) {
                        ForEach(store.leagues, id: \.value) { l in
                            Text(l.current ? "\(l.value) · 当前赛季" : l.value).tag(l.value)
                        }
                    }
                    .pickerStyle(.navigationLink)
                } header: { Text("联盟") } footer: { Text("更换联盟后会重新同步物价。") }
                .listRowBackground(Palette.surface)

                Section("物价同步") {
                    Toggle(store.t("settings.prices.autoSync"), isOn: $autoSync)
                    Stepper("\(store.t("settings.app.syncHours"))：\(hours)", value: $hours, in: 1...24)
                        .disabled(!autoSync)
                    LabeledContent(store.t("settings.sync.lastLabel"), value: store.t("settings.sync.never"))
                    Button(store.t("prices.sync.now")) { }
                        .foregroundStyle(Palette.goldBright)
                }
                .listRowBackground(Palette.surface)

                Section("数据版本") {
                    LabeledContent("词缀数据", value: version("modifier"))
                    LabeledContent("做装数据", value: version("craft"))
                    LabeledContent("数据库结构", value: "v\(meta["user_version"] ?? "-")")
                    LabeledContent(store.t("settings.system.version"), value: "0.1 (1) · 原型")
                }
                .listRowBackground(Palette.surface)

                Section("关于") {
                    Text(store.t("settings.system.sourcesDesc")).font(.system(size: 13)).foregroundStyle(Palette.muted)
                    Text(store.t("settings.system.disclaimerDesc")).font(.system(size: 13)).foregroundStyle(Palette.muted)
                }
                .listRowBackground(Palette.surface)

                Section("原型选项（评审用，正式版不显示）") {
                    Picker("词缀布局", selection: $store.modsLayout) {
                        Text("A 分段切换").tag("segment")
                        Text("B 连续滚动").tag("sections")
                    }
                    Picker("物品布局", selection: $store.itemsLayout) {
                        Text("A 单列").tag("list")
                        Text("B 网格").tag("grid")
                    }
                }
                .listRowBackground(Palette.surface)

                Section("原型信息（正式版不显示）") {
                    ForEach(AppFonts.report, id: \.self) { Text($0).font(.system(size: 12)).foregroundStyle(Palette.faint) }
                }
                .listRowBackground(Palette.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Palette.bg)
            .navigationTitle(store.t("view.settings.title"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .task { meta = store.meta() }
    }

    private func version(_ domain: String) -> String {
        let v = meta["\(domain)_version"] ?? "-"
        let built = (meta["\(domain)_built_at"] ?? "").prefix(10)
        return built.isEmpty ? v : "\(v)（\(built) 构建）"
    }
}

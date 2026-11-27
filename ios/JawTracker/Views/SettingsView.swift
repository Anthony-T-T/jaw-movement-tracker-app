import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @EnvironmentObject var store: ProgressStore
    @State private var rulerMm = ""
    @State private var importing = false
    @State private var confirmErase = false
    @State private var message: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Stepper("Hold time: \(Int(store.settings.holdSec)) s", value: binding(\.holdSec), in: 1...30)
                    Stepper("Reps per set: \(store.settings.reps)", value: binding(\.reps), in: 1...50)
                    Stepper("Sets per day: \(store.settings.setsPerDay)", value: binding(\.setsPerDay), in: 1...10)
                    VStack(alignment: .leading) {
                        Text("Detection sensitivity")
                        // Slider right = more sensitive = lower thresholds.
                        Slider(value: Binding(get: { 2 - store.settings.sensitivity },
                                              set: { store.settings.sensitivity = ((2 - $0) * 100).rounded() / 100 }),
                               in: 0.6...1.4) {
                            Text("Detection sensitivity")
                        } minimumValueLabel: {
                            Image(systemName: "tortoise")
                        } maximumValueLabel: {
                            Image(systemName: "hare")
                        }
                    }
                    Toggle("Sounds", isOn: binding(\.sound))
                } header: {
                    Text("Routine")
                } footer: {
                    Text("Slide sensitivity right if holds don't start easily, left if they start too easily.")
                }

                Section {
                    LabeledContent("Last jaw-open hold", value: RulerCheck.lastOpenHold.map { String(format: "%.1f mm", $0) } ?? "none yet")
                    HStack {
                        TextField("Ruler measurement (mm)", text: $rulerMm)
                            .keyboardType(.decimalPad)
                        Button("Apply") { applyRuler() }
                            .disabled(Double(rulerMm) == nil || RulerCheck.lastOpenHold == nil)
                    }
                    LabeledContent("Opening correction", value: String(format: "%.2f×", store.settings.openFactor))
                    if store.settings.openFactor != 1 {
                        Button("Reset correction") { store.settings.openFactor = 1 }
                    }
                } header: {
                    Text("Ruler check (optional)")
                } footer: {
                    Text("The app measures how far your chin moves, which can read a little more than the gap between your front teeth. Do a jaw-open hold, open the same amount and measure between your top and bottom front teeth with a ruler, then enter it here. Readings from then on are scaled to match.")
                }

                Section {
                    ShareLink(item: BackupFile(data: store.exportJSON()),
                              preview: SharePreview("Jaw Tracker backup")) {
                        Label("Export backup", systemImage: "square.and.arrow.up")
                    }
                    Button {
                        importing = true
                    } label: {
                        Label("Import backup", systemImage: "square.and.arrow.down")
                    }
                    Button("Erase all data", role: .destructive) { confirmErase = true }
                } header: {
                    Text("Your data")
                } footer: {
                    Text("Everything stays on this iPhone. No video or measurements are sent anywhere. Backups from the web version can be imported too.")
                }

                Section {
                    Toggle("Show detection numbers", isOn: binding(\.showDebug))
                } footer: {
                    Text("Jaw Tracker is not a medical device. Follow your surgeon's instructions.")
                }
            }
            .navigationTitle("Settings")
            .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
                do {
                    let url = try result.get()
                    let ok = url.startAccessingSecurityScopedResource()
                    defer { if ok { url.stopAccessingSecurityScopedResource() } }
                    try store.importJSON(Data(contentsOf: url))
                    message = "Backup restored."
                } catch {
                    message = "Couldn't import that file: \(error.localizedDescription)"
                }
            }
            .confirmationDialog("Erase all progress and settings on this iPhone? This can't be undone.",
                                isPresented: $confirmErase, titleVisibility: .visible) {
                Button("Erase everything", role: .destructive) { store.reset() }
            }
            .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    private func binding<T>(_ kp: WritableKeyPath<AppSettings, T>) -> Binding<T> {
        Binding(get: { store.settings[keyPath: kp] }, set: { store.settings[keyPath: kp] = $0 })
    }

    private func applyRuler() {
        guard let ruler = Double(rulerMm), ruler > 0, let shown = RulerCheck.lastOpenHold, shown > 0 else { return }
        // The reading already includes the current factor, so scale relative to it.
        store.settings.openFactor = ((store.settings.openFactor * ruler / shown) * 1000).rounded() / 1000
        RulerCheck.lastOpenHold = ruler
        rulerMm = ""
    }
}

struct BackupFile: Transferable {
    let data: Data

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .json) { $0.data }
            .suggestedFileName("jaw-tracker-backup.json")
    }
}

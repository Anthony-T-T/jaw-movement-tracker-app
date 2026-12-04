import SwiftUI

@main
struct JawTrackerApp: App {
    @StateObject private var store: ProgressStore

    init() {
        #if DEBUG
        // Screenshot mode for CI: fake history in memory, nothing saved.
        if CommandLine.arguments.contains("-demo") {
            _store = StateObject(wrappedValue: .demo())
            return
        }
        #endif
        _store = StateObject(wrappedValue: ProgressStore())
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .tint(Theme.accent)
        }
    }
}

struct RootView: View {
    @State private var tab = RootView.initialTab

    var body: some View {
        TabView(selection: $tab) {
            HomeView()
                .tabItem { Label("Today", systemImage: "checklist") }
                .tag(0)
            HistoryView()
                .tabItem { Label("Progress", systemImage: "calendar") }
                .tag(1)
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(2)
        }
    }

    private static var initialTab: Int {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "-tab"), i + 1 < args.count { return Int(args[i + 1]) ?? 0 }
        return 0
    }
}

#if DEBUG
extension ProgressStore {
    static func demo() -> ProgressStore {
        let s = ProgressStore(fileURL: nil)
        let cal = Calendar.current
        for i in stride(from: 40, through: 0, by: -1) where i % 7 != 3 {
            let key = DayKey.of(cal.date(byAdding: .day, value: -i, to: Date())!)
            let sets = i == 0 ? 2 : i % 5 == 0 ? 2 : i % 6 == 0 ? 1 : 3
            for _ in 0..<(sets * 10) { for id in Exercise.ids { s.addRep(id, day: key) } }
            s.addRom(.open, 22 + Double(40 - i) * 0.4, day: key)
            s.addRom(.left, 4 + Double(40 - i) * 0.08, day: key)
            s.addRom(.right, 3.5 + Double(40 - i) * 0.07, day: key)
        }
        return s
    }
}
#endif

enum Theme {
    static let accent = Color(red: 0.06, green: 0.46, blue: 0.43)
    static let good = Color(red: 0.047, green: 0.639, blue: 0.047) // all sets done
    static let warn = Color(red: 0.98, green: 0.698, blue: 0.098) // some sets done
    static let empty = Color(.systemGray5)
    static let series1 = Color(red: 0.165, green: 0.471, blue: 0.839)
    static let series2 = Color(red: 0.922, green: 0.408, blue: 0.204)
}

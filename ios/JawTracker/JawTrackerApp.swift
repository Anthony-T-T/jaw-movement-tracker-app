import SwiftUI

@main
struct JawTrackerApp: App {
    @StateObject private var store = ProgressStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .tint(Theme.accent)
        }
    }
}

struct RootView: View {
    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("Today", systemImage: "checklist") }
            HistoryView()
                .tabItem { Label("Progress", systemImage: "calendar") }
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
    }
}

enum Theme {
    static let accent = Color(red: 0.06, green: 0.46, blue: 0.43)
    static let good = Color(red: 0.047, green: 0.639, blue: 0.047) // all sets done
    static let warn = Color(red: 0.98, green: 0.698, blue: 0.098) // some sets done
    static let empty = Color(.systemGray5)
    static let series1 = Color(red: 0.165, green: 0.471, blue: 0.839)
    static let series2 = Color(red: 0.922, green: 0.408, blue: 0.204)
}

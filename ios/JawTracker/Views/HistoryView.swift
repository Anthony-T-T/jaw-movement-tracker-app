import Charts
import SwiftUI

struct HistoryView: View {
    @EnvironmentObject var store: ProgressStore
    @State private var selected = DayKey.of()

    var body: some View {
        NavigationStack {
            List {
                Section {
                    let streak = store.streak()
                    Text(streak > 0 ? "\(streak)-day streak of all sets done" : "Tap a day to see its details.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    Heatmap(selected: $selected)
                    HStack(spacing: 14) {
                        LegendSwatch(color: Theme.empty, label: "None")
                        LegendSwatch(color: Theme.warn, label: "Some sets")
                        LegendSwatch(color: Theme.good, label: "All sets")
                    }
                    .font(.caption)
                } header: {
                    Text("Daily sets")
                }

                DayDetail(key: selected)

                Section("Jaw opening, best hold each day") {
                    RomChart(series: [RomSeries(name: "Opening", color: Theme.series1, points: points(\.bestOpen))])
                }
                Section("Side-to-side shift, best hold each day") {
                    RomChart(series: [RomSeries(name: "Left", color: Theme.series1, points: points(\.bestLeft)),
                                      RomSeries(name: "Right", color: Theme.series2, points: points(\.bestRight))])
                }
            }
            .navigationTitle("Progress")
        }
    }

    private func points(_ kp: KeyPath<DaySummary, Double?>) -> [RomPoint] {
        store.dayKeys.compactMap { k in
            guard let v = store.summary(k)[keyPath: kp], let d = DayKey.date(k) else { return nil }
            return RomPoint(date: d, mm: v)
        }
    }
}

struct LegendSwatch: View {
    let color: Color
    let label: String

    var body: some View {
        HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 12, height: 12)
            Text(label).foregroundStyle(.secondary)
        }
    }
}

/// GitHub-style calendar: one column per week (Sunday at top), last 26 weeks.
struct Heatmap: View {
    @EnvironmentObject var store: ProgressStore
    @Binding var selected: String
    var weeks = 26

    private let cell: CGFloat = 14
    private let gap: CGFloat = 3

    var body: some View {
        let cal = Calendar.current
        let today = cal.startOfDay(for: Date())
        let weekday = cal.component(.weekday, from: today) - 1 // 0 = Sunday
        let start = cal.date(byAdding: .day, value: -weekday - (weeks - 1) * 7, to: today)!

        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: gap) {
                    ForEach(0..<weeks, id: \.self) { w in
                        let weekStart = cal.date(byAdding: .day, value: w * 7, to: start)!
                        VStack(spacing: gap) {
                            Text(monthLabel(weekStart, first: w == 0))
                                .font(.system(size: 9))
                                .foregroundStyle(.secondary)
                                .fixedSize()
                                .frame(width: cell, height: 12, alignment: .leading)
                            ForEach(0..<7, id: \.self) { d in
                                let date = cal.date(byAdding: .day, value: d, to: weekStart)!
                                dayCell(date, future: date > today)
                            }
                        }
                        .id(w)
                    }
                }
                .padding(.vertical, 4)
            }
            .onAppear { proxy.scrollTo(weeks - 1, anchor: .trailing) }
        }
    }

    private func monthLabel(_ weekStart: Date, first: Bool) -> String {
        // Label the first week that starts in each month.
        guard Calendar.current.component(.day, from: weekStart) <= 7 else { return "" }
        let f = DateFormatter()
        f.dateFormat = "MMM"
        return f.string(from: weekStart)
    }

    @ViewBuilder
    private func dayCell(_ date: Date, future: Bool) -> some View {
        let key = DayKey.of(date)
        if future {
            Color.clear.frame(width: cell, height: cell)
        } else {
            let s = store.summary(key)
            let color: Color = s.level == .full ? Theme.good : s.level == .partial ? Theme.warn : Theme.empty
            RoundedRectangle(cornerRadius: 3)
                .fill(color)
                .frame(width: cell, height: cell)
                .overlay(
                    RoundedRectangle(cornerRadius: 3)
                        .stroke(Color.primary, lineWidth: key == selected ? 2 : 0)
                )
                .onTapGesture { selected = key }
                .accessibilityLabel(Text(date, style: .date) + Text(s.level == .none ? ": no exercises" : ": \(s.fullSets) of \(s.target) sets"))
                .accessibilityAddTraits(.isButton)
        }
    }
}

struct DayDetail: View {
    @EnvironmentObject var store: ProgressStore
    let key: String

    var body: some View {
        let s = store.summary(key)
        Section {
            ForEach(s.perExercise) { e in
                LabeledContent(Exercise.byId(e.id)?.name ?? e.id, value: "\(e.sets) sets · \(e.reps) reps")
            }
            LabeledContent("Best jaw opening", value: mm(s.bestOpen))
            LabeledContent("Best shift left / right", value: "\(mm(s.bestLeft)) / \(mm(s.bestRight))")
        } header: {
            if let d = DayKey.date(key) {
                Text(d, format: .dateTime.weekday(.abbreviated).month(.abbreviated).day())
                    + Text(" · \(s.fullSets) of \(s.target) full sets")
            }
        }
    }

    private func mm(_ v: Double?) -> String { v.map { String(format: "%.1f mm", $0) } ?? "–" }
}

struct RomPoint: Identifiable {
    var id: Date { date }
    let date: Date
    let mm: Double
}

struct RomSeries {
    let name: String
    let color: Color
    let points: [RomPoint]
}

struct RomChart: View {
    let series: [RomSeries]
    @State private var selectedDate: Date?

    var body: some View {
        if series.allSatisfy({ $0.points.isEmpty }) {
            Text("No measurements yet. They are recorded from each completed hold.")
                .font(.subheadline).foregroundStyle(.secondary)
        } else {
            Chart {
                ForEach(series, id: \.name) { s in
                    ForEach(s.points) { p in
                        LineMark(x: .value("Day", p.date, unit: .day), y: .value("mm", p.mm))
                            .foregroundStyle(by: .value("Series", s.name))
                            .interpolationMethod(.monotone)
                    }
                    if let last = s.points.last {
                        PointMark(x: .value("Day", last.date, unit: .day), y: .value("mm", last.mm))
                            .foregroundStyle(by: .value("Series", s.name))
                            .annotation(position: .trailing) {
                                Text(String(format: "%.1f", last.mm)).font(.caption2).foregroundStyle(.secondary)
                            }
                    }
                }
                if let selectedDate {
                    RuleMark(x: .value("Day", selectedDate, unit: .day))
                        .foregroundStyle(.gray.opacity(0.4))
                        .annotation(position: .top, overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                            tooltip(for: selectedDate)
                        }
                }
            }
            .chartForegroundStyleScale(domain: series.map(\.name), range: series.map(\.color))
            .chartLegend(series.count > 1 ? .visible : .hidden)
            .chartYAxisLabel("mm")
            .chartXSelection(value: $selectedDate)
            .frame(height: 200)
            .padding(.vertical, 8)
        }
    }

    private func tooltip(for date: Date) -> some View {
        let cal = Calendar.current
        return VStack(alignment: .leading, spacing: 2) {
            Text(date, format: .dateTime.month(.abbreviated).day()).font(.caption.bold())
            ForEach(series, id: \.name) { s in
                if let p = s.points.first(where: { cal.isDate($0.date, inSameDayAs: date) }) {
                    Text("\(s.name): \(String(format: "%.1f", p.mm)) mm").font(.caption)
                }
            }
        }
        .padding(6)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 6))
    }
}

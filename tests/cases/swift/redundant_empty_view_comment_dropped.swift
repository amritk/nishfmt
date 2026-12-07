struct ContentView: View {
    var body: some View {
        if condition {
            Text("Hello")
        } else {
            SwiftUI./* c */EmptyView()
        }
    }
}

struct OtherView: View {
    var body: some View {
        if condition {
            Text("Hello")
        } // otherwise nothing
        else {
            EmptyView()
        }
    }
}

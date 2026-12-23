import XCTest
@testable import UpdateBanner

final class UpdateBannerTests: XCTestCase {
    func testVersionCompare() {
        XCTAssertTrue(AppVersion("1.10")! > AppVersion("1.9")!)
        XCTAssertTrue(AppVersion("2.0")! > AppVersion("1.99.9")!)
        XCTAssertEqual(AppVersion("1.0"), AppVersion("1.0.0"))
        XCTAssertNil(AppVersion("1.a"))
        XCTAssertNil(AppVersion(""))
    }

    func testParseLookup() {
        let json = #"{"resultCount":1,"results":[{"version":"1.2.0","trackId":123456789}]}"#
        let release = UpdateChecker.parse(Data(json.utf8))
        XCTAssertEqual(release?.version, AppVersion("1.2.0"))
        XCTAssertEqual(release?.storeURL.absoluteString, "itms-apps://apps.apple.com/app/id123456789")
        XCTAssertNil(UpdateChecker.parse(Data(#"{"resultCount":0,"results":[]}"#.utf8)))
    }

    func testAvailableUpdate() async {
        let json = #"{"resultCount":1,"results":[{"version":"1.1","trackId":1}]}"#
        let checker = UpdateChecker(bundleID: "app.example", fetch: { _ in Data(json.utf8) })
        let newer = await checker.availableUpdate(installed: "1.0.5")
        XCTAssertEqual(newer?.version, AppVersion("1.1"))
        let same = await checker.availableUpdate(installed: "1.1")
        XCTAssertNil(same)
        let failing = UpdateChecker(bundleID: "app.example", fetch: { _ in throw URLError(.notConnectedToInternet) })
        let none = await failing.availableUpdate(installed: "1.0")
        XCTAssertNil(none)
    }
}

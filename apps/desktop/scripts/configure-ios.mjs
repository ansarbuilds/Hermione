#!/usr/bin/env node
/**
 * Deterministically configures the generated Tauri XcodeGen project
 * (`src-tauri/gen/apple/project.yml`) with Hermione's committed Swift targets:
 *   - Main app Swift bridges (`ios/Shared`, `ios/App`: AppIntents, StoreKit 2, FoundationModels)
 *   - `HermioneShareExtension` (F5: Safari/System Share Sheet -> Triage)
 *   - `HermioneWidgets` (F6: Due Today & Sprint Progress WidgetKit bundle)
 *   - `PrivacyInfo.xcprivacy` (F11: App Store required-reason API manifest)
 *   - Strips desktop-only macOS dylibs/Node scripts from `gen/apple/assets`
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appleDir = path.join(desktopDir, "src-tauri", "gen", "apple");
const iosSrcDir = path.join(desktopDir, "ios");

if (!fs.existsSync(path.join(appleDir, "project.yml"))) {
  console.error("configure-ios: run `tauri ios init` first.");
  process.exit(1);
}

// 1. Strip desktop-only resources (macOS dylibs & Node MCP scripts) so App Store validation never rejects the IPA.
for (const unwanted of ["llama", "mcp"]) {
  fs.rmSync(path.join(appleDir, "assets", unwanted), { recursive: true, force: true });
}
fs.mkdirSync(path.join(appleDir, "assets"), { recursive: true });

// 2. Write App Group entitlements for main app + extensions (used for signed device/TestFlight builds;
//    Simulator ad-hoc builds automatically fall back to HermioneAppGroup's local container).
const entitlementsXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.application-groups</key>
  <array>
    <string>group.com.ansarbuilds.hermione</string>
  </array>
</dict>
</plist>
`;

const shareDir = path.join(appleDir, "HermioneShareExtension");
const widgetsDir = path.join(appleDir, "HermioneWidgets");
fs.mkdirSync(shareDir, { recursive: true });
fs.mkdirSync(widgetsDir, { recursive: true });

fs.writeFileSync(path.join(appleDir, "hermione-desktop_iOS", "hermione-desktop_iOS.entitlements"), entitlementsXml);
fs.writeFileSync(path.join(shareDir, "HermioneShareExtension.entitlements"), entitlementsXml);
fs.writeFileSync(path.join(widgetsDir, "HermioneWidgets.entitlements"), entitlementsXml);

// Copy PrivacyInfo.xcprivacy into main app and extension folders.
const privacySrc = path.join(iosSrcDir, "PrivacyInfo.xcprivacy");
fs.copyFileSync(privacySrc, path.join(appleDir, "hermione-desktop_iOS", "PrivacyInfo.xcprivacy"));
fs.copyFileSync(privacySrc, path.join(shareDir, "PrivacyInfo.xcprivacy"));
fs.copyFileSync(privacySrc, path.join(widgetsDir, "PrivacyInfo.xcprivacy"));
fs.copyFileSync(path.join(iosSrcDir, "Hermione.storekit"), path.join(appleDir, "Hermione.storekit"));

const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, "src-tauri", "tauri.conf.json"), "utf8"));
const version = pkg.version || "0.4.3";

const shareInfoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key>
  <string>Save to Hermione</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleVersion</key>
  <string>${version}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionAttributes</key>
    <dict>
      <key>NSExtensionActivationRule</key>
      <dict>
        <key>NSExtensionActivationSupportsText</key>
        <true/>
        <key>NSExtensionActivationSupportsWebURLWithMaxCount</key>
        <integer>5</integer>
      </dict>
    </dict>
    <key>NSExtensionPrincipalClass</key>
    <string>ShareViewController</string>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.share-services</string>
  </dict>
</dict>
</plist>
`;

const widgetsInfoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key>
  <string>Hermione Widgets</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundleVersion</key>
  <string>${version}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`;

fs.writeFileSync(path.join(shareDir, "Info.plist"), shareInfoPlist);
fs.writeFileSync(path.join(widgetsDir, "Info.plist"), widgetsInfoPlist);

// 3. Write complete XcodeGen project.yml with main app + Share Extension + WidgetKit Extension.
const projectYml = `name: hermione-desktop
options:
  bundleIdPrefix: com.ansarbuilds.hermione
  deploymentTarget:
    iOS: "17.0"
fileGroups: [../../src]
configs:
  debug: debug
  release: release
settingGroups:
  app:
    base:
      PRODUCT_NAME: Hermione
      PRODUCT_BUNDLE_IDENTIFIER: com.ansarbuilds.hermione
targets:
  hermione-desktop_iOS:
    type: application
    platform: iOS
    deploymentTarget: "17.0"
    sources:
      - path: Sources
      - path: ../../../ios/Shared
      - path: ../../../ios/App
      - path: Assets.xcassets
      - path: Externals
        excludes: ["**/*.a"]
      - path: hermione-desktop_iOS
      - path: assets
        buildPhase: resources
        type: folder
      - path: LaunchScreen.storyboard
    info:
      path: hermione-desktop_iOS/Info.plist
      properties:
        LSRequiresIPhoneOS: true
        UILaunchStoryboardName: LaunchScreen
        UIRequiredDeviceCapabilities: [arm64, metal]
        UIRequiresFullScreen: false
        NSLocalNetworkUsageDescription: Hermione syncs directly with your other devices on the same Wi-Fi network without sending your data over the internet.
        NSCameraUsageDescription: Hermione uses the camera only to scan a pairing QR code when connecting another device.
        CFBundleURLTypes:
          - CFBundleURLName: com.ansarbuilds.hermione
            CFBundleURLSchemes: [hermione]
        UISupportedInterfaceOrientations:
          - UIInterfaceOrientationPortrait
          - UIInterfaceOrientationLandscapeLeft
          - UIInterfaceOrientationLandscapeRight
        UISupportedInterfaceOrientations~ipad:
          - UIInterfaceOrientationPortrait
          - UIInterfaceOrientationPortraitUpsideDown
          - UIInterfaceOrientationLandscapeLeft
          - UIInterfaceOrientationLandscapeRight
        CFBundleShortVersionString: "${version}"
        CFBundleVersion: "${version}"
    entitlements:
      path: hermione-desktop_iOS/hermione-desktop_iOS.entitlements
    scheme:
      storeKitConfiguration: Hermione.storekit
      environmentVariables:
        RUST_BACKTRACE: full
        RUST_LOG: info
    settings:
      base:
        ENABLE_BITCODE: false
        SWIFT_VERSION: "5.10"
        DEVELOPMENT_TEAM: 472MDQQZJS
        CODE_SIGN_STYLE: Automatic
        ARCHS: [arm64]
        VALID_ARCHS: arm64
        LIBRARY_SEARCH_PATHS[arch=x86_64]: $(inherited) $(PROJECT_DIR)/Externals/x86_64/$(CONFIGURATION) $(SDKROOT)/usr/lib/swift $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/$(PLATFORM_NAME) $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift-5.0/$(PLATFORM_NAME)
        LIBRARY_SEARCH_PATHS[arch=arm64]: $(inherited) $(PROJECT_DIR)/Externals/arm64/$(CONFIGURATION) $(SDKROOT)/usr/lib/swift $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/$(PLATFORM_NAME) $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift-5.0/$(PLATFORM_NAME)
        ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES: true
        EXCLUDED_ARCHS[sdk=iphoneos*]: x86_64
      groups: [app]
    dependencies:
      - framework: libapp.a
        embed: false
      - sdk: AppIntents.framework
      - sdk: CoreGraphics.framework
      - sdk: Metal.framework
      - sdk: MetalKit.framework
      - sdk: QuartzCore.framework
      - sdk: Security.framework
      - sdk: StoreKit.framework
      - sdk: UIKit.framework
      - sdk: WebKit.framework
      - sdk: WidgetKit.framework
      - target: HermioneShareExtension
        embed: true
      - target: HermioneWidgets
        embed: true
    preBuildScripts:
      - script: |
          if [ -f "\${SRCROOT}/.tauri/cli-options-server.json" ]; then
            pnpm tauri ios xcode-script -v --platform "\${PLATFORM_DISPLAY_NAME:?}" --sdk-root "\${SDKROOT:?}" --framework-search-paths "\${FRAMEWORK_SEARCH_PATHS:?}" --header-search-paths "\${HEADER_SEARCH_PATHS:?}" --gcc-preprocessor-definitions "\${GCC_PREPROCESSOR_DEFINITIONS:-}" --configuration "\${CONFIGURATION:?}" \${FORCE_COLOR} \${ARCHS:?}
          elif [ -f "\${SRCROOT}/Externals/arm64/\${CONFIGURATION}/libapp.a" ]; then
            echo "Using prebuilt Externals/arm64/\${CONFIGURATION}/libapp.a"
          else
            echo "error: Run pnpm --filter @hermione/desktop run ios:build once first to build libapp.a" >&2
            exit 1
          fi
        name: Build Rust Code
        basedOnDependencyAnalysis: false
        outputFiles:
          - $(SRCROOT)/Externals/x86_64/\${CONFIGURATION}/libapp.a
          - $(SRCROOT)/Externals/arm64/\${CONFIGURATION}/libapp.a

  HermioneShareExtension:
    type: app-extension
    platform: iOS
    deploymentTarget: "17.0"
    sources:
      - path: ../../../ios/Shared
      - path: ../../../ios/ShareExtension
      - path: HermioneShareExtension/PrivacyInfo.xcprivacy
        buildPhase: resources
    info:
      path: HermioneShareExtension/Info.plist
      properties:
        CFBundleDisplayName: Save to Hermione
        CFBundleShortVersionString: "${version}"
        CFBundleVersion: "${version}"
        NSExtension:
          NSExtensionPointIdentifier: com.apple.share-services
          NSExtensionPrincipalClass: ShareViewController
          NSExtensionAttributes:
            NSExtensionActivationRule:
              NSExtensionActivationSupportsText: true
              NSExtensionActivationSupportsWebURLWithMaxCount: 5
    entitlements:
      path: HermioneShareExtension/HermioneShareExtension.entitlements
    settings:
      base:
        PRODUCT_NAME: HermioneShareExtension
        PRODUCT_BUNDLE_IDENTIFIER: com.ansarbuilds.hermione.ShareExtension
        SWIFT_VERSION: "5.10"
        DEVELOPMENT_TEAM: 472MDQQZJS
        CODE_SIGN_STYLE: Automatic
        ARCHS: [arm64]
        EXCLUDED_ARCHS[sdk=iphoneos*]: x86_64
        SKIP_INSTALL: true
    dependencies:
      - sdk: SwiftUI.framework
      - sdk: UIKit.framework
      - sdk: UniformTypeIdentifiers.framework
      - sdk: WidgetKit.framework

  HermioneWidgets:
    type: app-extension
    platform: iOS
    deploymentTarget: "17.0"
    sources:
      - path: ../../../ios/Shared
      - path: ../../../ios/Widgets
      - path: HermioneWidgets/PrivacyInfo.xcprivacy
        buildPhase: resources
    info:
      path: HermioneWidgets/Info.plist
      properties:
        CFBundleDisplayName: Hermione Widgets
        CFBundleShortVersionString: "${version}"
        CFBundleVersion: "${version}"
        NSExtension:
          NSExtensionPointIdentifier: com.apple.widgetkit-extension
    entitlements:
      path: HermioneWidgets/HermioneWidgets.entitlements
    settings:
      base:
        PRODUCT_NAME: HermioneWidgets
        PRODUCT_BUNDLE_IDENTIFIER: com.ansarbuilds.hermione.Widgets
        SWIFT_VERSION: "5.10"
        DEVELOPMENT_TEAM: 472MDQQZJS
        CODE_SIGN_STYLE: Automatic
        ARCHS: [arm64]
        EXCLUDED_ARCHS[sdk=iphoneos*]: x86_64
        SKIP_INSTALL: true
    dependencies:
      - sdk: SwiftUI.framework
      - sdk: WidgetKit.framework
`;

fs.writeFileSync(path.join(appleDir, "project.yml"), projectYml);
execFileSync("xcodegen", ["generate"], { cwd: appleDir, stdio: "inherit" });
console.log("configure-ios: Xcode project updated with Share Extension, Widgets, AppIntents, StoreKit 2, and PrivacyInfo.");

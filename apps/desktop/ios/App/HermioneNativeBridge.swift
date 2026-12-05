import Foundation
import StoreKit
import WidgetKit
#if canImport(FoundationModels)
import FoundationModels
#endif

private func makeCString(_ string: String) -> UnsafeMutablePointer<CChar>? {
    strdup(string)
}

private func jsonCString<T: Encodable>(_ value: T) -> UnsafeMutablePointer<CChar>? {
    guard let data = try? JSONEncoder().encode(value),
          let text = String(data: data, encoding: .utf8) else {
        return makeCString("{\"ok\":false,\"error\":\"Failed to encode JSON.\"}")
    }
    return makeCString(text)
}

@_cdecl("hermione_ios_free_string")
public func hermioneIosFreeString(_ ptr: UnsafeMutablePointer<CChar>?) {
    if let ptr {
        free(ptr)
    }
}

@_cdecl("hermione_ios_drain_inbox")
public func hermioneIosDrainInbox() -> UnsafeMutablePointer<CChar>? {
    let items = HermioneAppGroup.drainInboxItems()
    return jsonCString(items)
}

@_cdecl("hermione_ios_write_widget_snapshot")
public func hermioneIosWriteWidgetSnapshot(_ jsonPtr: UnsafePointer<CChar>?) -> Bool {
    guard let jsonPtr else { return false }
    let text = String(cString: jsonPtr)
    guard let data = text.data(using: .utf8) else { return false }
    do {
        try HermioneAppGroup.writeWidgetSnapshot(jsonData: data)
        WidgetCenter.shared.reloadAllTimelines()
        return true
    } catch {
        return false
    }
}

// MARK: - F9: On-Device Apple Foundation Models Bridge

private struct FoundationAIResponse: Codable {
    let ok: Bool
    let available: Bool
    let reply: String?
    let error: String?
}

@_cdecl("hermione_ios_foundation_status")
public func hermioneIosFoundationStatus() -> UnsafeMutablePointer<CChar>? {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
        let model = SystemLanguageModel.default
        switch model.availability {
        case .available:
            return jsonCString(FoundationAIResponse(ok: true, available: true, reply: "available", error: nil))
        default:
            return jsonCString(FoundationAIResponse(ok: true, available: false, reply: nil, error: "Apple Intelligence is turned off or still downloading on this device."))
        }
    }
    #endif
    return jsonCString(FoundationAIResponse(ok: true, available: false, reply: nil, error: "Requires iOS 26 or newer with Apple Intelligence."))
}

@_cdecl("hermione_ios_foundation_complete")
public func hermioneIosFoundationComplete(_ systemPtr: UnsafePointer<CChar>?, _ promptPtr: UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>? {
    guard let promptPtr else {
        return jsonCString(FoundationAIResponse(ok: false, available: false, reply: nil, error: "Missing prompt."))
    }
    let instructions = systemPtr.map { String(cString: $0) } ?? ""
    let prompt = String(cString: promptPtr)

    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
        let semaphore = DispatchSemaphore(value: 0)
        var result = FoundationAIResponse(ok: false, available: false, reply: nil, error: "Timed out.")
        Task {
            do {
                let model = SystemLanguageModel.default
                guard case .available = model.availability else {
                    result = FoundationAIResponse(ok: false, available: false, reply: nil, error: "Apple Intelligence on-device model is not available on this device.")
                    semaphore.signal()
                    return
                }
                let session = instructions.isEmpty ? LanguageModelSession() : LanguageModelSession(instructions: instructions)
                let response = try await session.respond(to: prompt)
                result = FoundationAIResponse(ok: true, available: true, reply: response.content, error: nil)
            } catch {
                result = FoundationAIResponse(ok: false, available: true, reply: nil, error: error.localizedDescription)
            }
            semaphore.signal()
        }
        _ = semaphore.wait(timeout: .now() + 60)
        return jsonCString(result)
    }
    #endif
    return jsonCString(FoundationAIResponse(ok: false, available: false, reply: nil, error: "On-device Apple Foundation Models require iOS 26 or newer."))
}

// MARK: - F10: StoreKit 2 In-App Purchase Bridge

private struct IapProductView: Codable {
    let id: String
    let displayName: String
    let displayPrice: String
    let period: String
}

private struct IapStatusView: Codable {
    let ok: Bool
    let active: Bool
    let activeProductId: String?
    let expiresAt: String?
    let storefrontCountry: String?
    let allowExternalLink: Bool
    let products: [IapProductView]
    let error: String?
}

private enum HermioneProducts {
    static let monthly = "com.ansarbuilds.hermione.pro.monthly"
    static let yearly = "com.ansarbuilds.hermione.pro.yearly"
    static let all = [monthly, yearly]
}

private func collectIapStatus() async -> IapStatusView {
    let storefront = await Storefront.current?.countryCode
    let allowExternal = storefront == "USA"
    var active = false
    var activeId: String? = nil
    var expiresAt: String? = nil

    for await verification in Transaction.currentEntitlements {
        if case .verified(let tx) = verification, HermioneProducts.all.contains(tx.productID) {
            if tx.revocationDate == nil {
                active = true
                activeId = tx.productID
                if let exp = tx.expirationDate {
                    expiresAt = ISO8601DateFormatter().string(from: exp)
                }
            }
        }
    }

    do {
        let fetched = try await Product.products(for: HermioneProducts.all)
        let views = fetched
            .sorted { $0.price < $1.price }
            .map { product in
                IapProductView(
                    id: product.id,
                    displayName: product.displayName,
                    displayPrice: product.displayPrice,
                    period: product.id == HermioneProducts.yearly ? "yearly" : "monthly"
                )
            }
        return IapStatusView(
            ok: true,
            active: active,
            activeProductId: activeId,
            expiresAt: expiresAt,
            storefrontCountry: storefront,
            allowExternalLink: allowExternal,
            products: views,
            error: nil
        )
    } catch {
        return IapStatusView(
            ok: false,
            active: active,
            activeProductId: activeId,
            expiresAt: expiresAt,
            storefrontCountry: storefront,
            allowExternalLink: allowExternal,
            products: [],
            error: error.localizedDescription
        )
    }
}

@_cdecl("hermione_ios_iap_status")
public func hermioneIosIapStatus() -> UnsafeMutablePointer<CChar>? {
    let semaphore = DispatchSemaphore(value: 0)
    var status = IapStatusView(ok: false, active: false, activeProductId: nil, expiresAt: nil, storefrontCountry: nil, allowExternalLink: false, products: [], error: "Timed out.")
    Task {
        status = await collectIapStatus()
        semaphore.signal()
    }
    _ = semaphore.wait(timeout: .now() + 20)
    return jsonCString(status)
}

@_cdecl("hermione_ios_iap_purchase")
public func hermioneIosIapPurchase(_ productIdPtr: UnsafePointer<CChar>?) -> UnsafeMutablePointer<CChar>? {
    guard let productIdPtr else {
        return jsonCString(IapStatusView(ok: false, active: false, activeProductId: nil, expiresAt: nil, storefrontCountry: nil, allowExternalLink: false, products: [], error: "Missing product identifier."))
    }
    let productId = String(cString: productIdPtr)
    let semaphore = DispatchSemaphore(value: 0)
    var status = IapStatusView(ok: false, active: false, activeProductId: nil, expiresAt: nil, storefrontCountry: nil, allowExternalLink: false, products: [], error: "Purchase cancelled.")

    Task { @MainActor in
        do {
            let products = try await Product.products(for: [productId])
            guard let product = products.first else {
                status = await collectIapStatus()
                status = IapStatusView(ok: false, active: status.active, activeProductId: status.activeProductId, expiresAt: status.expiresAt, storefrontCountry: status.storefrontCountry, allowExternalLink: status.allowExternalLink, products: status.products, error: "Subscription option isn't available in the App Store yet.")
                semaphore.signal()
                return
            }
            let result = try await product.purchase()
            switch result {
            case .success(let verification):
                if case .verified(let tx) = verification {
                    await tx.finish()
                }
                status = await collectIapStatus()
            case .pending:
                let current = await collectIapStatus()
                status = IapStatusView(ok: false, active: current.active, activeProductId: current.activeProductId, expiresAt: current.expiresAt, storefrontCountry: current.storefrontCountry, allowExternalLink: current.allowExternalLink, products: current.products, error: "Purchase is pending approval.")
            case .userCancelled:
                let current = await collectIapStatus()
                status = IapStatusView(ok: false, active: current.active, activeProductId: current.activeProductId, expiresAt: current.expiresAt, storefrontCountry: current.storefrontCountry, allowExternalLink: current.allowExternalLink, products: current.products, error: "Purchase cancelled.")
            @unknown default:
                status = await collectIapStatus()
            }
        } catch {
            let current = await collectIapStatus()
            status = IapStatusView(ok: false, active: current.active, activeProductId: current.activeProductId, expiresAt: current.expiresAt, storefrontCountry: current.storefrontCountry, allowExternalLink: current.allowExternalLink, products: current.products, error: error.localizedDescription)
        }
        semaphore.signal()
    }
    _ = semaphore.wait(timeout: .now() + 120)
    return jsonCString(status)
}

@_cdecl("hermione_ios_iap_restore")
public func hermioneIosIapRestore() -> UnsafeMutablePointer<CChar>? {
    let semaphore = DispatchSemaphore(value: 0)
    var status = IapStatusView(ok: false, active: false, activeProductId: nil, expiresAt: nil, storefrontCountry: nil, allowExternalLink: false, products: [], error: "Restore timed out.")
    Task {
        try? await AppStore.sync()
        status = await collectIapStatus()
        semaphore.signal()
    }
    _ = semaphore.wait(timeout: .now() + 30)
    return jsonCString(status)
}

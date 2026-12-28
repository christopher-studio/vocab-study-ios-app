import UIKit
import Capacitor

/// Scene lifecycle delegate.
///
/// iOS 27 / Xcode 27 requirement (Apple TN3187): apps built with the latest
/// SDK must adopt the scene-based life cycle or they fail to launch
/// (EXC_BREAKPOINT in UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption).
///
/// The window and the Capacitor bridge view controller are created in code,
/// so the scene configuration in Info.plist deliberately has no
/// UISceneStoryboardFile: with one, iOS would instantiate a second, unused
/// bridge view controller from Main.storyboard on every launch
/// (Capacitor "Updating to 8.5" guide, step 2 note).
///
/// Capacitor 7.6 has no SceneDelegateProxy (that arrived in 8.5), so URL
/// opens and universal links are forwarded to ApplicationDelegateProxy —
/// the same object the AppDelegate methods used to call. It posts the
/// .capacitorOpenURL / .capacitorOpenUniversalLink notifications (and the
/// Cordova CDVPluginHandleOpenURL notification) and keeps
/// ApplicationDelegateProxy.lastURL populated for App.getLaunchUrl().
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        // Cold-launch deliveries: when the system launches the app for a
        // URL or a universal link, they arrive in the connection options
        // rather than via the scene(_:openURLContexts:) / scene(_:continue:)
        // callbacks below.
        for urlContext in connectionOptions.urlContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: urlContext.url, options: [:])
        }
        for userActivity in connectionOptions.userActivities {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for urlContext in URLContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: urlContext.url, options: [:])
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}

import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    // MARK: The app switcher (docs/IOS.md)

    /// The app switcher shows the splash screen, not the wallet: the cover goes
    /// up as the app stops being active (the app switcher, Control Center, a
    /// call, Face ID's sheet) and comes down when it's active again. Android's
    /// FLAG_SECURE (BLOCK_SCREEN_CAPTURE in MainActivity.java) also stops
    /// screenshots, so it waits for the production release; iPhones can't stop
    /// screenshots, so this gets in no tester's way and is on from 1.13.0.
    private static let coverInAppSwitcher = true
    private var cover: UIView?

    func sceneWillResignActive(_ scene: UIScene) {
        guard Self.coverInAppSwitcher, cover == nil, let window = window else { return }
        // What LaunchScreen.storyboard shows.
        let splash = UIImageView(image: UIImage(named: "Splash"))
        splash.contentMode = .scaleAspectFill
        splash.backgroundColor = .systemBackground
        splash.frame = window.bounds
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        splash.accessibilityElementsHidden = true
        window.addSubview(splash)
        cover = splash
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        guard let shown = cover else { return }
        cover = nil
        // A short fade, which also gives the web view a moment to draw the
        // lock screen when the app locked while it was away.
        UIView.animate(withDuration: 0.2, delay: 0.1, options: [.curveEaseOut], animations: {
            shown.alpha = 0
        }, completion: { _ in
            shown.removeFromSuperview()
        })
    }
}

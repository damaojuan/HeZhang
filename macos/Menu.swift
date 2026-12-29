import AppKit
import WebKit

extension LedgerApplication {
    func makeMenu() {
        let bar = NSMenu()
        func section(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            bar.addItem(item)
            let menu = NSMenu(title:title)
            item.submenu = menu
            return menu
        }
        func native(_ menu: NSMenu, _ title: String, _ action: String, _ key: String = "", shift: Bool = false) {
            let item = menu.addItem(withTitle:title,action:NSSelectorFromString(action),keyEquivalent:key)
            if shift { item.keyEquivalentModifierMask = [.command,.shift] }
        }
        func route(_ menu: NSMenu, _ name: String, _ key: String, _ command: String, shift: Bool = false) {
            let item = menu.addItem(withTitle:name,action:#selector(routeToUI(_:)),keyEquivalent:key)
            item.representedObject = command
            item.target = self
            if shift { item.keyEquivalentModifierMask = [.command,.shift] }
        }
        let app = section("合账本")
        native(app,"关于合账本","orderFrontStandardAboutPanel:")
        app.addItem(.separator())
        route(app,"数据与备份…",",","data")
        app.addItem(.separator())
        native(app,"隐藏合账本","hide:","h")
        native(app,"显示全部","unhideAllApplications:")
        app.addItem(.separator())
        native(app,"退出合账本","terminate:","q")
        let ledger = section("账本")
        route(ledger,"记一笔…","n","new")
        route(ledger,"导入账单…","o","import")
        route(ledger,"在访达中打开账单收件夹","o","inboxFolder",shift:true)
        ledger.addItem(.separator())
        for (index,pair) in [("月度总览","home"),("收支明细","list"),("对账中心","review"),
                             ("支付方式","accounts")].enumerated() {
            route(ledger,pair.0,String(index+1),pair.1)
        }
        let edit = section("编辑")
        native(edit,"撤销","undo:","z")
        native(edit,"重做","redo:","z",shift:true)
        edit.addItem(.separator())
        native(edit,"剪切","cut:","x")
        native(edit,"复制","copy:","c")
        native(edit,"粘贴","paste:","v")
        native(edit,"全选","selectAll:","a")
        edit.addItem(.separator())
        route(edit,"搜索收支明细","f","find")
        let windowMenu = section("窗口")
        route(windowMenu,"隐藏或显示金额","h","privacy",shift:true)
        windowMenu.addItem(.separator())
        native(windowMenu,"最小化","performMiniaturize:","m")
        native(windowMenu,"缩放","performZoom:")
        native(windowMenu,"关闭窗口","performClose:","w")
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = bar
    }
    @objc func routeToUI(_ sender: NSMenuItem) {
        guard let command = sender.representedObject as? String, let web, let bridge, bridge.local(web.url) else { return }
        window?.makeKeyAndOrderFront(nil)
        web.callAsyncJavaScript("return window.hezhangMenu?.(command) === true",
          arguments:["command":command],in:nil,in:.page) { result in
            if (try? result.get() as? Bool) != true { NSSound.beep() }
        }
    }
}

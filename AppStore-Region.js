// App Store 直接跳转美区（Loon 通用脚本）
// 由 iCloud 快捷指令「App Store地区切换」（作者 theGreatYzh）改写
// 原理：打开苹果的 resetAndRedirect 链接，让 App Store 切换到美区店面
// 注意：只切换店面浏览，下载仍需美区 Apple ID；用完请切回（原快捷指令注释）
//
// 用法（Loon 3.5.1+）：把本文件导入 Loon，在配置 [Script] 里加一条 generic 脚本，
// 不用传 argument，运行就直接去美区：
//   generic then script("AppStore地区切换.js")
// 也可以装 AppStore-Region.plugin，里面已经配好了。
//
// 实话：Loon 脚本没有直接打开其他 App 的接口，只能发通知带链接，
// 所以运行后要点一下通知才跳 App Store，这一步省不掉。
// 想要一点就切、不用经过通知，用 iOS 快捷指令的「打开 URL」直接打开下面这个链接就行。

var US_URL = "https://itunes.apple.com/WebObjects/MZStore.woa/wa/resetAndRedirect?dsf=143441&mt=8&url=/WebObjects/MZStore.woa/wa/viewSoftware?mt=8&id=1108187390&cc=us&urlDesc=";

$notification.post("App Store 地区切换", "🇺🇸 美国", "点一下打开 App Store 完成切换", { openUrl: US_URL });
$done();
